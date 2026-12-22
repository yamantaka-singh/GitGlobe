import { describe, expect, it } from 'vitest';

import { createSearch, scoreQuery, type SearchSources } from './search';

/** No indexed terms; `stars` and `flags` are the two halves of docs.bin. */
function sourcesFor(
  names: (string | undefined)[],
  stars = names.map(() => 0),
  flags = names.map(() => 0),
): SearchSources {
  return {
    loadShard: async () => ({}),
    loadDocs: async () => Uint8Array.from([...stars, ...flags]),
    names: () => names,
  };
}

const NAMES = ['o/preact', 'o/react-native', 'o/react', 'Facebook/React'];
const run = (query: string, sources = sourcesFor(NAMES), limit = 10) =>
  createSearch(sources)(query, { limit });

describe('name bonus', () => {
  it('ranks exact repository names above prefixes, ties by ordinal', async () => {
    const hits = await scoreQuery(sourcesFor(NAMES), '  React ');
    expect(hits.map((h) => [h.ordinal, h.score])).toEqual([[2, 0.5], [3, 0.5], [1, 0.3]]);
  });

  it('matches the full name exactly', async () => {
    const hits = await scoreQuery(sourcesFor(NAMES), 'facebook/react');
    expect(hits.map((h) => [h.ordinal, h.score])).toEqual([[3, 0.5]]);
  });

  it('gives a prefix bonus only to 2+ characters without whitespace', async () => {
    expect(await run('re')).toEqual([1, 2, 3]);
    expect(await run('r')).toEqual([]);
    expect(await run('react na')).toEqual([]);
  });

  it('fails while any name is missing, instead of hiding repositories', async () => {
    const hole = new Array<string | undefined>(3);
    hole[2] = 'o/react';
    for (const names of [hole, ['o/react'], []]) {
      const sources = { ...sourcesFor(['a/a', 'b/b', 'o/react']), names: () => names };
      await expect(run('react', sources)).rejects.toThrow('names did not finish loading');
    }
  });
});

describe('createSearch', () => {
  it('orders equal matches by stars', async () => {
    expect(await run('react', sourcesFor(['a/react', 'b/react'], [10, 200]))).toEqual([1, 0]);
  });

  it('ignores a posting beyond the last repository', async () => {
    const sources: SearchSources = {
      ...sourcesFor(['o/one', 'o/two']),
      loadShard: async () => ({ cach: [100, 1, 100, 1, 255] }), // ordinals 1 and 2
    };
    expect(await run('cache', sources)).toEqual([1]);
  });

  it('reads only the first 200 characters of a query', async () => {
    const loaded = new Set<number>();
    const sources: SearchSources = {
      ...sourcesFor(['o/one']),
      loadShard: async (n) => {
        loaded.add(n);
        return {};
      },
    };
    await run(Array.from({ length: 1_000 }, (_, i) => `w${1_000 + i}`).join(' '), sources);
    // "w1000 " is six characters: 33 whole words and a fragment fit in 200.
    expect(loaded.size).toBeGreaterThan(20);
    expect(loaded.size).toBeLessThanOrEqual(34);
  });

  it('filters to approachable before applying the limit', async () => {
    const search = createSearch(sourcesFor(NAMES, [0, 0, 0, 0], [0, 1, 0, 0]));
    expect(await search('react', { limit: 1 })).toEqual([2]);
    expect(await search('react', { limit: 1, approachable: true })).toEqual([1]);
  });

  it.each(['', '   '])('returns nothing for %j without loading', async (query) => {
    const fail = async () => {
      throw new Error('should not load');
    };
    const search = createSearch({ loadShard: fail, loadDocs: fail, names: () => NAMES });
    expect(await search(query, { limit: 10 })).toEqual([]);
  });

  it('finds nothing for `constructor` in an index without it', async () => {
    expect(await run('constructor __proto__')).toEqual([]);
  });

  it.each(['loadShard', 'loadDocs'] as const)('rejects when %s rejects', async (loader) => {
    const sources = {
      ...sourcesFor(NAMES),
      [loader]: async () => {
        throw new Error('offline');
      },
    };
    await expect(run('react', sources)).rejects.toThrow('offline');
  });
});
