import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { allNames, clearNames } from '../repo/names';
import { encodeTile } from './format';
import { fetchBand, fetchManifest, fetchUndrawnNames, type TileManifest } from './loader';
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

  it('loads the band and registers its names after every lower band', async () => {
    const point = { theta: 1, phi: 1, size: 0, domain: 0 };
    const tile = encodeTile([{ ...point, repoId: 2 }, { ...point, repoId: 3 }], {
      layoutVersion: 2,
      lodBand: 1,
    });
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('.bin') ? new Response(tile) : new Response(JSON.stringify(['b/one', 'b/two'])),
    );

    const loaded = await fetchBand(MANIFEST, 1);

    expect(loaded.idOffset).toBe(1);
    expect(loaded.tile.count).toBe(2);
    expect(allNames()[1]).toBe('b/one');
    expect(allNames()[2]).toBe('b/two');
  });
});

describe('fetchUndrawnNames', () => {
  let requested: string[];

  beforeEach(() => {
    clearNames();
    requested = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const file = url.slice(url.lastIndexOf('/') + 1);
      requested.push(file);
      return new Response(JSON.stringify(FILES[file]));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('names every repository in the bands a weak device skips, at the right ordinals', async () => {
    await fetchUndrawnNames(MANIFEST, 0);
    expect(requested.sort()).toEqual(['names-1.json', 'names-2.json']);
    expect(allNames()[1]).toBe('b/one');
    expect(allNames()[2]).toBe('b/two');
    expect(allNames()[3]).toBe('c/three');
  });

  it('requests nothing when every band is drawn', async () => {
    await fetchUndrawnNames(MANIFEST, 2);
    expect(requested).toEqual([]);
  });

  it('leaves a band unnamed when its file fails, without rejecting', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    const done = fetchUndrawnNames(MANIFEST, 1);
    await vi.advanceTimersByTimeAsync(10_000);
    await done;
    expect(allNames()[3]).toBeUndefined();
  });
});

describe('the files of a load', () => {
  const world: TileManifest = {
    ...MANIFEST,
    bands: [{ ...band(0, 1), bytes: 28, names: 'names-0.json', meta: 'meta-0.json' }],
  };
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

  beforeEach(clearNames);
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('are plain tiles on the dev server and packed ones in production', async () => {
    serve();
    await fetchBand(world, 0);
    expect(urls.sort()).toEqual(['band-0.bin', 'meta-0.json', 'names-0.json']);
    vi.stubEnv('PROD', true);
    serve();
    expect((await fetchBand(world, 0)).tile.count).toBe(1);
    expect(urls.sort()).toEqual(['band-0.bin.gz', 'meta-0.json', 'names-0.json']);
  });

  it('all count toward the progress', async () => {
    serve();
    const seen: number[] = [];
    // 28 bytes of tile, and an estimate of 26 + 19 for the name and the score.
    expectBytes(world, 0, (share) => seen.push(share));
    await fetchBand(world, 0);
    // 28 + 10 + 15 bytes came.
    expect(seen.at(-1)).toBeCloseTo(53 / 73, 6);
  });

  it('still draw the band when its scores fail', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    serve((file) => (file === 'meta-0.json' ? new Response('', { status: 404 }) : null));
    expect((await fetchBand(world, 0)).tile.count).toBe(1);
    expect(allNames()[0]).toBe('a/zero');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('fail the band when the tile itself is missing', async () => {
    serve((file) => (file === 'band-0.bin' ? new Response('', { status: 404 }) : null));
    await expect(fetchBand(world, 0)).rejects.toThrow('Could not load band-0.bin: HTTP 404.');
  });

  it('start with the manifest, and say what to run when there is none', async () => {
    serve();
    expect((await fetchManifest()).bands).toHaveLength(1);
    serve(() => new Response('', { status: 404 }));
    await expect(fetchManifest()).rejects.toThrow('No tile manifest (HTTP 404). Run `npm run gen:tiles`');
  });

  it('end without a warning when the page moves on', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const ac = new AbortController();
    const loading = fetchBand(world, 0, ac.signal);
    ac.abort();
    await expect(loading).rejects.toMatchObject({ name: 'AbortError' });
    expect(warn).not.toHaveBeenCalled();
  });
});
