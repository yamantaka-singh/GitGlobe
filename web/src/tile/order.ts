import { quietMoment } from '../data/steps';
import type { RepoGraph } from '../graph/format';
import { fetchGraph } from '../graph/loader';
import { allNames, expectNames, namesSettled } from '../repo/names';
import { projectAsked, projectCalled } from '../share/address';
import { useGlobeStore } from '../store/useGlobeStore';
import { fetchBand, fetchNames, fetchScores, type LoadedBand, type TileManifest } from './loader';
import { expectBytes } from './progress';

/**
 * What is downloaded, and when.
 *
 * The map opens with the bands up to this one: the 40,000 projects that rank highest,
 * which is all that can be told apart from far off. Everything else is 5 of the 6 MB, and
 * follows once the map is open.
 */
const OPENING_BAND = 1;

const upTo = (last: number, from = 0) => Array.from({ length: Math.max(0, last - from + 1) }, (_, i) => from + i);

export interface Load {
  manifest: TileManifest;
  /** The last band that this device draws. */
  maxBand: number;
  /** Bands left over from an earlier start of the same load. */
  known: readonly LoadedBand[];
  signal: AbortSignal;
  /** Takes the bands in order, because a project's number says in which band it is. */
  onBand: (band: LoadedBand) => void;
  onGraph: (graph: RepoGraph) => void;
}

/** Waits until the last piece of the glass has fallen. A great many dots at once would make it stutter. */
const glassGone = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (useGlobeStore.getState().glassGone || signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      unsubscribe();
      signal.removeEventListener('abort', done);
      resolve();
    };
    const unsubscribe = useGlobeStore.subscribe((s) => s.glassGone && done());
    signal.addEventListener('abort', done);
  });

/** Loads what the map needs to open, and returns the last band in it. Rejects if a tile does not come. */
export async function loadOpening({ manifest, maxBand, known, signal, onBand }: Load, search: string): Promise<number> {
  if (manifest.bands.some((b) => b.names)) expectNames();
  const wanted = projectAsked(search);
  // The count starts over when it turns out that more is needed. What a visitor hears of it does not go back.
  let most = 0;
  const report = (share: number) => {
    most = Math.max(most, share);
    useGlobeStore.getState().setLoadProgress(most);
  };
  const last = Math.min(maxBand, OPENING_BAND);

  const put = async (from: number, to: number) => {
    const names = wanted ? upTo(to, from).map((b) => fetchNames(manifest, b, { signal, isOpening: true })) : [];
    // All at once. One after another, each would wait a full round trip.
    const bands = upTo(to, from).map(
      async (b) => known.find((k) => k.band === b) ?? (await fetchBand(manifest, b, { signal, isOpening: true })),
    );
    for (const band of bands) band.catch(() => {}); // reported below, when its turn comes
    for (const band of bands) onBand(await band);
    await Promise.all(names);
  };

  expectBytes(manifest, last, wanted !== null, report);
  await put(0, last);
  if (!wanted || projectCalled(wanted, allNames()) >= 0) return last;

  // The address names a smaller project, or none at all. Only the full list can tell.
  const all = manifest.bands.length - 1;
  expectBytes(manifest, all, true, report);
  const undrawn = upTo(all, maxBand + 1).map((b) => fetchNames(manifest, b, { signal, isOpening: true }));
  try {
    await put(last + 1, maxBand);
    await Promise.all(undrawn);
    return maxBand;
  } catch (error) {
    if (signal.aborted) throw error;
    // The map is worth opening without that one project.
    warn(error);
    return last;
  }
}

const warn = (error: unknown) => console.warn('A part of the map did not load.', error);

/** Kept for a scene that starts anew after the browser has dropped its graphics. */
const graphs = new WeakMap<TileManifest, RepoGraph>();

/**
 * Loads everything else, the most missed first. The map works without any of it, so a
 * failure here is said where it matters and does not take the map away.
 */
export async function loadRest({ manifest, maxBand, known, signal, onBand, onGraph }: Load, opened: number): Promise<void> {
  const { addArrival, setNamesSettled, setGraphFailed } = useGlobeStore.getState();
  const all = upTo(manifest.bands.length - 1);
  const name = async (band: number) => {
    await fetchNames(manifest, band, { signal });
    if (!signal.aborted) addArrival();
  };
  const settle = () => {
    if (signal.aborted) return;
    namesSettled();
    setNamesSettled();
  };
  const smallerDots = async () => {
    for (const b of upTo(maxBand, opened + 1)) {
      const band = known.find((k) => k.band === b) ?? (await fetchBand(manifest, b, { signal }));
      await glassGone(signal);
      await quietMoment();
      if (!signal.aborted) onBand(band);
    }
  };
  const lines = async () => {
    if (!manifest.graph) return;
    const graph = graphs.get(manifest) ?? (await fetchGraph(manifest.graph.file, manifest.layoutVersion, signal));
    graphs.set(manifest, graph);
    if (!signal.aborted) onGraph(graph);
  };
  const orWarn = (error: unknown) => {
    if (!signal.aborted) warn(error);
  };

  await Promise.all(all.filter((b) => b <= opened).map(name));
  await Promise.all([
    Promise.all(all.filter((b) => b > opened).map(name)).then(settle),
    smallerDots().catch(orWarn),
  ]);
  await lines().catch((error: unknown) => {
    orWarn(error);
    if (!signal.aborted) setGraphFailed();
  });
  for (const b of upTo(maxBand)) {
    await quietMoment();
    await fetchScores(manifest, b, { signal });
    if (!signal.aborted) addArrival();
  }
}
