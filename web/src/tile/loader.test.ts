import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { allNames, clearNames } from '../repo/names';
import { encodeTile } from './format';
import { fetchBand, fetchUndrawnNames, type TileManifest } from './loader';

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
  afterEach(() => vi.unstubAllGlobals());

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
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    await fetchUndrawnNames(MANIFEST, 1);
    expect(allNames()[3]).toBeUndefined();
  });
});
