// Build-time half of keyword search: rows in ordinal order become 1024 term
// shards plus `docs.bin`.

import type { RepoDetails, RepoRow } from '../data/repos';
import { encodePostings, type Hit, type Shard } from './postings';
import { SHARD_COUNT, shardOf, tokenize } from './tokenize';

/** A zero weight drops the field: it adds no terms and counts toward nothing. */
export const FIELD_WEIGHTS = { name: 2, description: 2, topics: 2, language: 0 };

type Field = keyof typeof FIELD_WEIGHTS;
type Doc = Record<Field, string[]>;

const K = 1.2;
const B = 0.6;
const MIN_EASE = 50;
const MAX_AGE_YEARS = 2;

/** Port of `APPROACHABLE_PREDICATE`, judged as of when the row was checked. */
export function isApproachable(row: RepoDetails): boolean {
  if (row.missing || row.archived || row.license === null || row.pushedAt === null) return false;
  if (row.onboardingEase === null || row.onboardingEase < MIN_EASE) return false;
  // `YYYY-MM-DD` compares correctly as text, 29 February included.
  const year = Number(row.checkedAt.slice(0, 4)) - MAX_AGE_YEARS;
  return row.pushedAt > `${year}${row.checkedAt.slice(4)}`;
}

function docTokens(row: RepoDetails): Doc {
  // A repository GitHub no longer has keeps only its name.
  const extra: Partial<RepoRow> = row.missing ? {} : row;
  return {
    name: tokenize(row.name.replaceAll('/', ' ')),
    description: tokenize(extra.description ?? ''),
    topics: tokenize((extra.topics ?? []).join(' ')),
    language: tokenize(extra.language ?? ''),
  };
}

/** Field-weighted, length-normalised term frequencies of one document. */
function termFrequencies(doc: Doc, avg: ReadonlyMap<Field, number>): Map<string, number> {
  const tf = new Map<string, number>();
  for (const [field, mean] of avg) {
    const each = FIELD_WEIGHTS[field] / (1 - B + (B * doc[field].length) / mean);
    for (const term of doc[field]) tf.set(term, (tf.get(term) ?? 0) + each);
  }
  return tf;
}

function collectHits(docs: readonly Doc[]): Map<string, Hit[]> {
  const fields = (Object.keys(FIELD_WEIGHTS) as Field[]).filter((f) => FIELD_WEIGHTS[f] > 0);
  const avg = new Map(
    fields.map((f) => {
      const total = docs.reduce((sum, doc) => sum + doc[f].length, 0);
      return [f, Math.max(1, total / docs.length)] as const;
    }),
  );
  const postings = new Map<string, Hit[]>();
  docs.forEach((doc, ordinal) => {
    for (const [term, tf] of termFrequencies(doc, avg)) {
      const impact = Math.max(1, Math.round((255 * tf) / (K + tf)));
      const hits = postings.get(term);
      if (hits) hits.push([ordinal, impact]);
      else postings.set(term, [[ordinal, impact]]);
    }
  });
  return postings;
}

/** N bytes of quantised log-stars, then N bytes of flags (bit 0: approachable). */
function docBytes(rows: readonly RepoDetails[]): Uint8Array {
  const bytes = new Uint8Array(rows.length * 2);
  rows.forEach((row, ordinal) => {
    const stars = row.missing ? 0 : row.stars;
    bytes[ordinal] = Math.round(255 * Math.min(1, Math.log10(1 + stars) / 6));
    bytes[rows.length + ordinal] = isApproachable(row) ? 1 : 0;
  });
  return bytes;
}

export function buildIndex(rows: readonly RepoDetails[]): { shards: Shard[]; docs: Uint8Array } {
  const n = rows.length;
  const terms: [string, number[]][][] = Array.from({ length: SHARD_COUNT }, () => []);
  for (const [term, hits] of collectHits(rows.map(docTokens))) {
    const idf = Math.log(1 + (n - hits.length + 0.5) / (hits.length + 0.5));
    terms[shardOf(term)].push([term, encodePostings(idf, hits)]);
  }
  return { shards: terms.map((entries) => Object.fromEntries(entries)), docs: docBytes(rows) };
}
