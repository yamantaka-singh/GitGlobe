import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { allNames, clearNames } from '../repo/names';
import { fetchUndrawnNames, type TileManifest } from './loader';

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
