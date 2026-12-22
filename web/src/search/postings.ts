// The on-disk posting format, `[idf100, d1, i1, d2, i2, ...]`, kept in one file
// so the writer and the reader cannot drift apart.

/** Term -> encoded postings: one `search/<n>.json` file. */
export type Shard = Readonly<Record<string, readonly number[]>>;

export type Hit = readonly [ordinal: number, impact: number];

export interface Postings {
  idf: number;
  hits: Hit[];
}

/** `hits` must be sorted by ordinal; deltas keep the JSON small. */
export function encodePostings(idf: number, hits: readonly Hit[]): number[] {
  const deltas = hits.flatMap(([ordinal, impact], i) => [
    ordinal - (i === 0 ? 0 : hits[i - 1][0]),
    impact,
  ]);
  return [Math.round(idf * 100), ...deltas];
}

export function decodePostings(shard: Shard, term: string): Postings | undefined {
  // `constructor` is a real search term, and every object inherits one.
  if (!Object.hasOwn(shard, term)) return undefined;
  const raw = shard[term];
  if (!Array.isArray(raw) || raw.length % 2 !== 1 || !raw.every(Number.isFinite)) {
    throw new Error('Search index is corrupt: malformed postings.');
  }
  const hits: Hit[] = [];
  let ordinal = 0;
  for (let i = 1; i < raw.length; i += 2) {
    ordinal += raw[i];
    hits.push([ordinal, raw[i + 1]]);
  }
  return { idf: raw[0] / 100, hits };
}
