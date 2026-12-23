import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { allNames, clearNames } from '../repo/names';
import { clearScores } from '../repo/scores';
import { useGlobeStore } from '../store/useGlobeStore';
import { encodeGraph } from '../graph/format';
import { encodeTile } from './format';
import type { LoadedBand, TileManifest } from './loader';
import { type Load, loadOpening, loadRest } from './order';

const band = (n: number) => ({ band: n, count: 1, bytes: 20, file: `band-${n}.bin`, names: `names-${n}.json`, meta: `meta-${n}.json` });
const MANIFEST = {
  layoutVersion: 2,
  bands: [band(0), band(1), band(2)],
  graph: { file: 'graph.bin' },
  domains: [],
  clusters: [],
} as unknown as TileManifest;

let asked: string[];
let placed: number[];

const serve = (failing: string[] = []) => {
  asked = [];
  placed = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const file = url.slice(url.lastIndexOf('/') + 1);
    asked.push(file);
    if (failing.includes(file)) return new Response('', { status: 404 });
    const n = Number(file.match(/\d/)?.[0]);
    if (file.startsWith('band')) return new Response(encodeTile([{ theta: 1, phi: 1, size: 0, domain: 0, repoId: n + 1 }], { layoutVersion: 2, lodBand: n }));
    if (file.startsWith('names')) return new Response(`["owner/project-${n}"]`);
    if (file === 'graph.bin') return new Response(encodeGraph({ rank: new Float32Array(3), offsets: new Uint32Array(4), targets: new Uint32Array(0), weights: new Uint16Array(0), ambient: new Uint32Array(0), layoutVersion: 2 }));
    return new Response('{"score":[1]}');
  });
};
const load = (over: Partial<Load> = {}): Load => ({
  manifest: { ...MANIFEST }, // what has been loaded is kept for each manifest
  maxBand: 2,
  known: [],
  signal: new AbortController().signal,
  onBand: (b) => void placed.push(b.band),
  onGraph: () => {},
  ...over,
});

beforeEach(() => {
  clearNames();
  clearScores();
  useGlobeStore.setState({ namesSettled: false, arrivals: 0, graphFailed: false, settled: true });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  serve();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the opening', () => {
  it('waits for the first two bands and nothing else', async () => {
    expect(await loadOpening(load(), '')).toBe(1);
    expect(asked.sort()).toEqual(['band-0.bin', 'band-1.bin']);
    expect(placed).toEqual([0, 1]);
  });

  it('asks for no more than the device draws, and not again for what is here', async () => {
    expect(await loadOpening(load({ maxBand: 0 }), '')).toBe(0);
    expect(asked).toEqual(['band-0.bin']);
    serve();
    await loadOpening(load({ known: [{ band: 0 } as LoadedBand] }), '');
    expect(asked).toEqual(['band-1.bin']);
    expect(placed).toEqual([0, 1]);
  });

  it('waits for the names as well when the address asks for a project', async () => {
    expect(await loadOpening(load(), '?project=Owner/Project-1')).toBe(1);
    expect(asked.sort()).toEqual(['band-0.bin', 'band-1.bin', 'names-0.json', 'names-1.json']);
  });

  it('waits for the smaller projects only if the address asks for one of them', async () => {
    expect(await loadOpening(load(), '?project=owner/project-2')).toBe(2);
    expect(placed).toEqual([0, 1, 2]);
    expect(allNames()[2]).toBe('owner/project-2');
  });

  it('opens all the same when nobody knows the project, also on a device that draws less', async () => {
    expect(await loadOpening(load({ maxBand: 0 }), '?project=no/such')).toBe(0);
    expect(placed).toEqual([0]);
    expect([...allNames()]).toHaveLength(3);
  });

  it('opens without the smaller projects when they do not come', async () => {
    serve(['band-2.bin']);
    expect(await loadOpening(load(), '?project=no/such')).toBe(1);
    expect(placed).toEqual([0, 1]);
  });

  it('never tells a visitor that there is less of it than before', async () => {
    const seen: number[] = [];
    const stop = useGlobeStore.subscribe((s) => seen.push(s.loadProgress));
    useGlobeStore.setState({ loadProgress: 0 });
    await loadOpening(load(), '?project=owner/project-2');
    stop();
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });

  it('fails without its tiles', async () => {
    serve(['band-1.bin']);
    await expect(loadOpening(load(), '')).rejects.toThrow('band-1.bin');
  });
});

describe('the rest', () => {
  it('brings the names first and the scores last', async () => {
    const onGraph = vi.fn();
    await loadRest(load({ onGraph }), 1);
    expect(onGraph).toHaveBeenCalledTimes(1);
    expect(asked.slice(0, 2).sort()).toEqual(['names-0.json', 'names-1.json']);
    expect(asked.slice(2, 4).sort()).toEqual(['band-2.bin', 'names-2.json']);
    expect(asked[4]).toBe('graph.bin');
    expect(asked.slice(5)).toEqual(['meta-0.json', 'meta-1.json', 'meta-2.json']);
    expect(placed).toEqual([2]);
    expect(useGlobeStore.getState()).toMatchObject({ namesSettled: true, arrivals: 6 });
  });

  it('holds the smaller dots back until the first screen has come in', async () => {
    useGlobeStore.setState({ settled: false });
    const resting = loadRest(load(), 1);
    await vi.waitFor(() => expect(asked).toContain('band-2.bin'));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(placed).toEqual([]);
    useGlobeStore.getState().setSettled();
    await resting;
    expect(placed).toEqual([2]);
  });

  it('asks for nothing again when the scene starts anew', async () => {
    const same = load({ onGraph: vi.fn() });
    await loadRest(same, 1);
    serve();
    await loadRest({ ...same, known: [{ band: 2 } as LoadedBand] }, 1);
    expect(asked).toEqual([]);
    expect(placed).toEqual([2]);
    expect(same.onGraph).toHaveBeenCalledTimes(2);
  });

  it('goes on without a part that fails, and says so', async () => {
    serve(['band-2.bin', 'names-2.json', 'graph.bin']);
    await loadRest(load(), 1);
    expect(placed).toEqual([]);
    expect(asked).toContain('meta-2.json');
    expect(useGlobeStore.getState()).toMatchObject({ namesSettled: true, graphFailed: true, loadError: null });
  });

  it('changes nothing after the page has moved on', async () => {
    const stop = new AbortController();
    const resting = loadRest(load({ signal: stop.signal }), 1);
    stop.abort();
    await resting;
    expect(placed).toEqual([]);
    expect(useGlobeStore.getState()).toMatchObject({ namesSettled: false, arrivals: 0, graphFailed: false });
  });
});
