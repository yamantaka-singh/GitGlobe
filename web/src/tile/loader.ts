import { download, downloadJson, HttpError } from '../data/download';
import { inSteps, parseStrings } from '../data/steps';
import { registerNames } from '../repo/names';
import { registerScores } from '../repo/scores';
import { decodeTile, type Tile } from './format';
import { type Centres, gather, gatherPart, prepareCentres } from './gather';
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

/** Projects put in their place at a time: about 5 ms on a phone. */
const GATHER_STEP = 8000;

export interface FetchOptions {
  signal?: AbortSignal;
  /** The loading screen waits for this file, so its bytes count, and nobody sees the page stop for it. */
  isOpening?: boolean;
}

const countFor = (isOpening?: boolean) => (isOpening ? byteCounter() : undefined);

/** A band's dots, without names or scores. */
export async function fetchBand(manifest: TileManifest, band: number, { signal, isOpening }: FetchOptions = {}): Promise<LoadedBand> {
  const entry = manifest.bands.find((b) => b.band === band);
  if (!entry) throw new Error(`Manifest has no band ${band}`);

  const t0 = performance.now();
  const buf = await download(`${TILE_ROOT}${entry.file}`, {
    signal,
    onBytes: countFor(isOpening),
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

  const centres = centresOf(manifest);
  let cluster: Uint16Array;
  if (isOpening) cluster = gather(tile, centres);
  else {
    const slowly = new Uint16Array(tile.count);
    await inSteps(tile.count, GATHER_STEP, (from, to) => gatherPart(tile, centres, slowly, from, to));
    cluster = slowly;
  }
  return { band, tile, idOffset: idOffsetOf(manifest, band), bytes: buf.byteLength, loadMs: performance.now() - t0, cluster };
}

/** The names and scores that are here already, for a scene that starts anew after the browser has dropped its graphics. */
const kept = new WeakMap<TileManifest, Set<string>>();
const isKept = (manifest: TileManifest, file: string) => kept.get(manifest)?.has(file) ?? false;
const keep = (manifest: TileManifest, file: string) => kept.set(manifest, (kept.get(manifest) ?? new Set()).add(file));

/**
 * The names of a band. Search and the dependency lists reach every project, so a device
 * needs them for the bands that it does not draw as well. If they fail to load, the map
 * works without them and says so.
 */
export async function fetchNames(manifest: TileManifest, band: number, { signal, isOpening }: FetchOptions = {}): Promise<void> {
  const entry = manifest.bands.find((b) => b.band === band);
  if (!entry?.names || isKept(manifest, entry.names)) return;
  try {
    const bytes = await download(`${TILE_ROOT}${entry.names}`, { signal, onBytes: countFor(isOpening) });
    const names = await parseStrings(new TextDecoder().decode(bytes));
    if (names.length !== entry.count) {
      console.warn(
        `${entry.names} has ${names.length} names for ${entry.count} points — ` +
          `names and tiles are out of sync. Rebuild.`,
      );
    }
    registerNames(idOffsetOf(manifest, band), names);
    keep(manifest, entry.names);
  } catch (err) {
    if ((err as Error)?.name !== 'AbortError') console.warn(`Could not load ${entry.names}.`, err);
  }
}

/** The scores of a band. Without them nothing is said of how its projects rank. */
export async function fetchScores(manifest: TileManifest, band: number, { signal }: FetchOptions = {}): Promise<void> {
  const entry = manifest.bands.find((b) => b.band === band);
  if (!entry?.meta || isKept(manifest, entry.meta)) return;
  try {
    const columns = await downloadJson<Parameters<typeof registerScores>[2]>(`${TILE_ROOT}${entry.meta}`, { signal });
    const length = columns.score?.length ?? columns.starRank?.length ?? 0;
    if (length && length !== entry.count) {
      console.warn(
        `${entry.meta} has ${length} rows for ${entry.count} points — ` + `scores and tiles are out of sync. Rebuild.`,
      );
      return;
    }
    registerScores(idOffsetOf(manifest, band), entry.count, columns);
    keep(manifest, entry.meta);
  } catch (err) {
    if ((err as Error)?.name !== 'AbortError') console.warn(`Could not load ${entry.meta}.`, err);
  }
}
