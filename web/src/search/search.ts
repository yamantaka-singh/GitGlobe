// Query-time ranking. Loaders are injected so the browser (fetch) and the eval
// script (disk) rank with exactly the same code.

import { decodePostings, type Shard } from './postings';
import { shardOf, tokenize } from './tokenize';

export type { Shard };

export interface SearchSources {
  loadShard(n: number): Promise<Shard>;
  loadDocs(): Promise<Uint8Array>;
  /** By ordinal. May still have holes; a search then fails rather than hide repositories. */
  names(): readonly (string | undefined)[];
}

export interface SearchOptions {
  limit: number;
  approachable?: boolean;
}

export type Search = (query: string, options: SearchOptions) => Promise<number[]>;

export interface Scored {
  ordinal: number;
  score: number;
  approachable: boolean;
}

const STAR_WEIGHT = 0.2;
const EXACT_BONUS = 0.5;
const PREFIX_BONUS = 0.3;
const MIN_PREFIX_LENGTH = 2;
// A pasted page of text would otherwise fetch hundreds of shards.
const MAX_QUERY_LENGTH = 200;

async function loadShards(
  sources: SearchSources,
  terms: readonly string[],
): Promise<Map<number, Shard>> {
  const numbers = [...new Set(terms.map(shardOf))];
  const loaded = await Promise.all(
    numbers.map(async (n) => [n, await sources.loadShard(n)] as const),
  );
  return new Map(loaded);
}

/**
 * Most names arrive in the last file. Ranking without it would quietly drop
 * four repositories in five and look like a poor search.
 */
function requireAllNames(
  names: readonly (string | undefined)[],
  count: number,
): readonly string[] {
  if (names.length !== count || names.includes(undefined)) {
    throw new Error('Repository names did not finish loading. Try reloading the page.');
  }
  return names as readonly string[];
}

/** IDF-weighted share of the query each document matches. */
function textScores(
  terms: readonly string[],
  shards: ReadonlyMap<number, Shard>,
  count: number,
): Map<number, number> {
  const sums = new Map<number, number>();
  let total = 0;
  for (const term of terms) {
    const found = decodePostings(shards.get(shardOf(term)) as Shard, term);
    // An unmatched word still counts against every document.
    const idf = found ? found.idf : Math.log(1 + (count + 0.5) / 0.5);
    total += idf;
    for (const [ordinal, impact] of found?.hits ?? []) {
      if (ordinal < count) sums.set(ordinal, (sums.get(ordinal) ?? 0) + (idf * impact) / 255);
    }
  }
  // A term in nearly every document stores an IDF of 0.
  return new Map([...sums].map(([ordinal, sum]) => [ordinal, total > 0 ? sum / total : 0]));
}

function nameBonuses(query: string, names: readonly string[]): Map<number, number> {
  const prefixable = !/\s/.test(query) && query.length >= MIN_PREFIX_LENGTH;
  const bonuses = new Map<number, number>();
  names.forEach((name, ordinal) => {
    const full = name.toLowerCase();
    const repo = full.slice(full.indexOf('/') + 1);
    if (full === query || repo === query) bonuses.set(ordinal, EXACT_BONUS);
    else if (prefixable && repo.startsWith(query)) bonuses.set(ordinal, PREFIX_BONUS);
  });
  return bonuses;
}

/** Every candidate, best first. Ties go to the lower ordinal. */
export async function scoreQuery(sources: SearchSources, query: string): Promise<Scored[]> {
  const q = query.slice(0, MAX_QUERY_LENGTH).trim().toLowerCase();
  if (!q) return [];
  const terms = [...new Set(tokenize(q))];
  const [docs, shards] = await Promise.all([sources.loadDocs(), loadShards(sources, terms)]);
  const count = docs.length / 2;
  const bonus = nameBonuses(q, requireAllNames(sources.names(), count));
  const text = textScores(terms, shards, count);
  return [...new Set([...text.keys(), ...bonus.keys()])]
    .map((ordinal) => ({
      ordinal,
      score:
        (text.get(ordinal) ?? 0) +
        STAR_WEIGHT * (docs[ordinal] / 255) * 6 +
        (bonus.get(ordinal) ?? 0),
      approachable: (docs[count + ordinal] & 1) === 1,
    }))
    .sort((a, b) => b.score - a.score || a.ordinal - b.ordinal);
}

export function createSearch(sources: SearchSources): Search {
  return async (query, { limit, approachable = false }) =>
    (await scoreQuery(sources, query))
      .filter((hit) => !approachable || hit.approachable)
      .slice(0, Math.max(0, limit))
      .map((hit) => hit.ordinal);
}
