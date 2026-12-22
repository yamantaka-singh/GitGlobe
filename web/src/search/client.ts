// Browser search: `createSearch` over the static files.

import { cached, fetchData, fetchJson } from '../data/fetch';
import { createSearch, type Search, type SearchSources, type Shard } from './search';

async function fetchShard(n: number): Promise<Shard> {
  const shard = await fetchJson(`search/${n}.json`);
  if (typeof shard !== 'object' || shard === null || Array.isArray(shard)) {
    throw new Error(`data/search/${n}.json is not a search shard.`);
  }
  return shard as Shard;
}

async function fetchDocs(): Promise<Uint8Array> {
  const bytes = new Uint8Array(await (await fetchData('search/docs.bin')).arrayBuffer());
  if (bytes.length % 2 !== 0) throw new Error('data/search/docs.bin is truncated.');
  return bytes;
}

/** Returns `searchRepos`. Each client keeps its own cache. */
export function createSearchClient(names: SearchSources['names']): Search {
  const shards = new Map<number, Promise<Shard>>();
  const docs = new Map<'docs', Promise<Uint8Array>>();
  return createSearch({
    loadShard: (n) => cached(shards, n, () => fetchShard(n)),
    loadDocs: () => cached(docs, 'docs', fetchDocs),
    names,
  });
}
