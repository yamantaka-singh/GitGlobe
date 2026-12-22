import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { allNames, clearNames } from '../repo/names';
import { clearScores, scoresArrived, scoresFor } from '../repo/scores';
import { encodeTile } from './format';
import { fetchBand, fetchManifest, fetchNames, fetchScores, type TileManifest } from './loader';
import { expectBytes } from './progress';

const band = (n: number, count: number) => ({
  band: n,
  count,
  bytes: 0,
  file: `band-${n}.bin`,
  names: `names-${n}.json`,
});

const MANIFEST: TileManifest = {
  layoutVersion: 2,
  generatedAt: '',
  seed: 0,
  total: 4,
  synthetic: false,
  bands: [band(0, 1), band(1, 2), band(2, 1)],
  domains: [],
  clusters: [],
};

const FILES: Record<string, string[]> = {
  'names-0.json': ['a/zero'],
  'names-1.json': ['b/one', 'b/two'],
  'names-2.json': ['c/three'],
};

describe('fetchBand', () => {
  beforeEach(clearNames);
  afterEach(() => vi.unstubAllGlobals());

  it('loads the dots of the band, numbered after every lower band', async () => {
    const point = { theta: 1, phi: 1, size: 0, domain: 0 };
    const tile = encodeTile([{ ...point, repoId: 2 }, { ...point, repoId: 3 }], {
      layoutVersion: 2,
      lodBand: 1,
    });
    vi.stubGlobal('fetch', async () => new Response(tile));

    const loaded = await fetchBand(MANIFEST, 1);

    expect(loaded.idOffset).toBe(1);
    expect(loaded.tile.count).toBe(2);
  });

  it('puts projects in the same place in steps as in one go', async () => {
    const clusters = [{ id: 0, label: '', domain: 0, theta: 1, phi: 1, kappa: 1 }, { id: 1, label: '', domain: 0, theta: 2, phi: 4, kappa: 1 }];
    const points = Array.from({ length: 9000 }, (_, i) => ({ theta: 0.5 + (i % 211) / 100, phi: (i % 613) / 100, size: 0, domain: 0, repoId: i + 1 }));
    const tile = encodeTile(points, { layoutVersion: 2, lodBand: 0 });
    vi.stubGlobal('fetch', async () => new Response(tile.slice(0)));
    const world = { ...MANIFEST, clusters };

    const [atOnce, inSteps] = [await fetchBand(world, 0, { isOpening: true }), await fetchBand(world, 0)];

    expect(inSteps.cluster).toEqual(atOnce.cluster);
    expect(inSteps.tile.thetaQ).toEqual(atOnce.tile.thetaQ);
    expect(inSteps.tile.phiQ).toEqual(atOnce.tile.phiQ);
  });
});

describe('fetchNames', () => {
  beforeEach(() => {
    clearNames();
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(FILES[url.slice(url.lastIndexOf('/') + 1)])));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('puts the names of a band after those of every lower band', async () => {
    const world = { ...MANIFEST };
    await fetchNames(world, 2);
    await fetchNames(world, 1);
    expect([...allNames()]).toEqual([undefined, 'b/one', 'b/two', 'c/three']);
  });

  it('leaves a band unnamed when its file fails, without rejecting', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    const done = fetchNames({ ...MANIFEST }, 2);
    await vi.advanceTimersByTimeAsync(10_000);
    await done;
    expect(allNames()[3]).toBeUndefined();
  });
});

describe('the files of a load', () => {
  /** A new one for each test: what has been loaded is kept for each manifest. */
  let world: TileManifest;
  const tile = encodeTile([{ theta: 1, phi: 1, size: 0, domain: 0, repoId: 1 }], { layoutVersion: 2, lodBand: 0 });
  let urls: string[];

  /** A host with every file, except for what `other` answers instead. */
  const serve = (other: (file: string) => Response | null = () => null) => {
    urls = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const file = url.slice(url.lastIndexOf('/') + 1);
      urls.push(file);
      if (other(file)) return other(file);
      if (file.startsWith('band-0.bin')) return new Response(tile);
      if (file === 'names-0.json') return new Response('["a/zero"]');
      if (file === 'meta-0.json') return new Response('{"score":[0.5]}');
      if (file === 'manifest.json') return new Response(JSON.stringify(world));
      return new Response('', { status: 404 });
    });
  };

  beforeEach(() => {
    world = { ...MANIFEST, bands: [{ ...band(0, 1), bytes: 28, names: 'names-0.json', meta: 'meta-0.json' }] };
    clearNames();
    clearScores();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('are plain tiles on the dev server and packed ones in production', async () => {
    serve();
    await fetchBand(world, 0);
    expect(urls).toEqual(['band-0.bin']);
    vi.stubEnv('PROD', true);
    serve();
    expect((await fetchBand(world, 0)).tile.count).toBe(1);
    expect(urls).toEqual(['band-0.bin.gz']);
  });

  it('count toward the progress only if the opening waits for them', async () => {
    serve();
    const seen: number[] = [];
    // 28 bytes of tile, and an estimate of 26 for the name.
    expectBytes(world, 0, true, (share) => seen.push(share));
    await fetchBand(world, 0);
    await fetchNames(world, 0);
    await fetchScores(world, 0);
    expect(seen).toEqual([]);
    await fetchBand(world, 0, { isOpening: true });
    expect(seen.at(-1)).toBeCloseTo(28 / 54, 6);
    await fetchNames({ ...world }, 0, { isOpening: true });
    expect(seen.at(-1)).toBeCloseTo(38 / 54, 6);
  });

  it('leave the projects without a score when that file fails, and nobody says that they have none', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    serve((file) => (file === 'meta-0.json' ? new Response('', { status: 404 }) : null));
    await fetchScores(world, 0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(scoresArrived(0)).toBe(false);
    serve();
    await fetchScores(world, 0);
    expect(scoresArrived(0)).toBe(true);
    expect(scoresFor(0).score).toBe(0.5);
  });

  it('fail the band when the tile itself is missing', async () => {
    serve((file) => (file === 'band-0.bin' ? new Response('', { status: 404 }) : null));
    await expect(fetchBand(world, 0)).rejects.toThrow('Could not load band-0.bin: HTTP 404.');
  });

  it('start with the manifest, and say what to run when there is none', async () => {
    serve();
    expect((await fetchManifest()).bands).toHaveLength(1);
    serve(() => new Response('', { status: 404 }));
    await expect(fetchManifest()).rejects.toThrow('No tile manifest (HTTP 404). Run `npm run gen:world`');
  });

  it('end without a warning when the page moves on', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const ac = new AbortController();
    const loading = fetchBand(world, 0, { signal: ac.signal });
    const names = fetchNames(world, 0, { signal: ac.signal });
    ac.abort();
    await expect(loading).rejects.toMatchObject({ name: 'AbortError' });
    await names;
    expect(warn).not.toHaveBeenCalled();
  });
});
