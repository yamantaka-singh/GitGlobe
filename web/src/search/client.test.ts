import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSearchClient } from './client';
import { shardOf } from './tokenize';

const SHARD_URL = `/data/search/${shardOf('cach')}.json`;
const DOCS_URL = '/data/search/docs.bin';
const names = () => ['a/one', 'b/two'];

const shardResponse = () => Response.json({ cach: [98, 1, 200] });
const docsResponse = () => new Response(Uint8Array.from([0, 0, 0, 0]));

/** Serves each URL from a queue of responses; the last one repeats. */
function serve(routes: Record<string, (() => Response)[]>) {
  const fetch = vi.fn(async (url: string) => {
    const queue = routes[url];
    return (queue.length > 1 ? queue.shift()! : queue[0])();
  });
  vi.stubGlobal('fetch', fetch);
  return () => fetch.mock.calls.map(([url]) => url).sort();
}

afterEach(() => vi.unstubAllGlobals());

describe('createSearchClient', () => {
  it('fetches only the typed words\' shards, once', async () => {
    const urls = serve({ [SHARD_URL]: [shardResponse], [DOCS_URL]: [docsResponse] });
    const search = createSearchClient(names);
    expect(await search('cache', { limit: 5 })).toEqual([1]);
    expect(await search('caches', { limit: 5 })).toEqual([1]);
    expect(urls()).toEqual([SHARD_URL, DOCS_URL].sort());
  });

  it.each([
    ['shard', SHARD_URL, () => new Response('', { status: 404 }), /HTTP 404/],
    ['shard body', SHARD_URL, () => new Response('<!doctype html>'), /not JSON/],
    ['shard shape', SHARD_URL, () => Response.json([]), /not a search shard/],
    ['docs', DOCS_URL, () => new Response(Uint8Array.from([0, 0, 0])), /truncated/],
  ])('rejects a bad %s, then retries it', async (_, url, bad, message) => {
    const routes = { [SHARD_URL]: [shardResponse], [DOCS_URL]: [docsResponse] };
    serve({ ...routes, [url]: [bad, ...routes[url]] });
    const search = createSearchClient(names);
    await expect(search('cache', { limit: 5 })).rejects.toThrow(message);
    expect(await search('cache', { limit: 5 })).toEqual([1]);
  });
});
