import { download, downloadJson, HttpError } from '../data/download';
import { registerNames } from '../repo/names';
import { registerScores } from '../repo/scores';
import { decodeTile, type Tile } from './format';
import { gather, prepareCentres, type Centres } from './gather';
import { byteCounter } from './progress';

export interface GraphManifest {
  file: string;
  bytes: number;
  directedEdges: number;
  csrEntries: number;
  ambientArcs: number;
  pagerank: { damping: number; iterations: number; converged: boolean; delta: number };
  degree: { mean: number; max: number; p50: number; p99: number };
}

export interface TileManifest {
  layoutVersion: number;
  generatedAt: string;
  seed: number;
  total: number;
  synthetic: boolean;
  /** `names` is present on pipeline-built worlds and absent on synthetic ones. */
  bands: Array<{
    band: number; count: number; bytes: number; file: string;
    names?: string;
    /** Score columns; absent on worlds built before `calibrate`/`learn` ran. */
    meta?: string;
  }>;
  domains: string[];
  /** Absent on pre-v2 worlds generated before the graph existed. */
  graph?: GraphManifest;
  clusters: Array<{ id: number; label: string; domain: number; theta: number; phi: number; kappa: number; size?: number }>;
}

export interface LoadedBand {
  band: number;
  tile: Tile;
  /** Index of this band's first point in the global picking id space. */
  idOffset: number;
  bytes: number;
  loadMs: number;
  /** Index into the manifest's clusters, for each project. */
  cluster: Uint16Array;
}

const TILE_ROOT = `${import.meta.env.BASE_URL}tiles/`;

export async function fetchManifest(signal?: AbortSignal): Promise<TileManifest> {
  try {
    return await downloadJson<TileManifest>(`${TILE_ROOT}manifest.json`, { signal });
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    throw new Error(
      `No tile manifest (HTTP ${err.status}). Run \`npm run gen:tiles\` before starting the dev server.`,
      { cause: err },
    );
  }
}

/** Prepared once: all three bands use it. */
let prepared: { manifest: TileManifest; centres: Centres } | null = null;
function centresOf(manifest: TileManifest): Centres {
  if (prepared?.manifest !== manifest) prepared = { manifest, centres: prepareCentres(manifest.clusters) };
  return prepared.centres;
}

/**
 * Picking ids must be globally unique across bands, so each band is offset by
 * the total count of every lower band.
 */
function idOffsetOf(manifest: TileManifest, band: number): number {
  return manifest.bands
    .filter((b) => b.band < band)
    .reduce((sum, b) => sum + b.count, 0);
}

/**
 * A band whose names fail
 * to load still renders — it falls back to procedural labels, which is strictly
 * better than an empty globe.
 */
async function loadNames(
  entry: TileManifest['bands'][number],
  idOffset: number,
  signal?: AbortSignal,
): Promise<void> {
  if (!entry.names) return;
  try {
    const names = await downloadJson<string[]>(`${TILE_ROOT}${entry.names}`, { signal, onBytes: byteCounter() });
    if (names.length !== entry.count) {
      console.warn(
        `${entry.names} has ${names.length} names for ${entry.count} points — ` +
          `names and tiles are out of sync. Rebuild.`,
      );
    }
    registerNames(idOffset, names);
  } catch (err) {
    if ((err as Error)?.name !== 'AbortError') {
      console.warn(`Could not load ${entry.names}; falling back to generated names.`, err);
    }
  }
}

/**
 * Names of the bands a weaker device does not draw. Search and the dependency
 * lists reach the whole corpus, and an unnamed repository there would be shown
 * under a made-up name.
 */
export async function fetchUndrawnNames(
  manifest: TileManifest,
  maxBand: number,
  signal?: AbortSignal,
): Promise<void> {
  const undrawn = manifest.bands.filter((b) => b.band > maxBand);
  await Promise.all(undrawn.map((b) => loadNames(b, idOffsetOf(manifest, b.band), signal)));
}

export async function fetchBand(
  manifest: TileManifest,
  band: number,
  signal?: AbortSignal,
): Promise<LoadedBand> {
  const entry = manifest.bands.find((b) => b.band === band);
  if (!entry) throw new Error(`Manifest has no band ${band}`);

  const t0 = performance.now();
  const idOffset = idOffsetOf(manifest, band);
  // All three files at once. One after another, each waited a full round trip.
  const names = loadNames(entry, idOffset, signal);
  const meta = entry.meta
    ? downloadJson<Parameters<typeof registerScores>[2]>(`${TILE_ROOT}${entry.meta}`, {
        signal,
        onBytes: byteCounter(),
      })
    : null;
  // Handled below, once the tile is in. This only stops an early failure from
  // being reported as unhandled.
  meta?.catch(() => {});
  const buf = await download(`${TILE_ROOT}${entry.file}`, {
    signal,
    onBytes: byteCounter(),
    // The build writes the packed copies, so the dev server has none.
    packed: import.meta.env.PROD,
  });
  const tile = decodeTile(buf);

  if (tile.layoutVersion !== manifest.layoutVersion) {
    throw new Error(
      `Tile ${entry.file} is layout v${tile.layoutVersion} but the manifest is v${manifest.layoutVersion}. ` +
        `Regenerate tiles.`,
    );
  }

  const cluster = gather(tile, centresOf(manifest));
  await names;

  // Same contract as names: a failure degrades to "not scored" rather than to an empty globe.
  if (meta) {
    try {
      const columns = await meta;
      const length = columns.score?.length ?? columns.starRank?.length ?? 0;
      if (length && length !== tile.count) {
        console.warn(
          `${entry.meta} has ${length} rows for ${tile.count} points — ` +
            `scores and tiles are out of sync. Rebuild.`,
        );
      } else {
        registerScores(idOffset, tile.count, columns);
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        console.warn(`Could not load ${entry.meta}; scores will show as unranked.`, err);
      }
    }
  }

  return { band, tile, idOffset, bytes: buf.byteLength, loadMs: performance.now() - t0, cluster };
}
