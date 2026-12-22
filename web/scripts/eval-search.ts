/**
 * Measures the static keyword search against the committed eval set; a port of
 * `api/tests/eval_search.py`. Run `npm run build:data` first.
 *
 *     npm run eval:search
 */

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSearch, type Search } from '../src/search/search';
import { readNames } from './build-data';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(HERE, '../public/data/search');
const K = 10;
/** What the prototype scored. Search may improve on it, never ship below it. */
const MIN_RECALL = 0.35;

/**
 * Checked at rank 1, not rank 10: searching a repository by its exact name has
 * one right answer, and recall@10 would score finding it ninth as a pass.
 */
const NAME_LOOKUPS = [
  ['ohmyzsh', 'ohmyzsh/ohmyzsh'],
  ['react', 'react/react'],
  ['vue', 'vuejs/vue'],
  ['linux', 'torvalds/linux'],
  ['kubernetes', 'kubernetes/kubernetes'],
  ['tensorflow', 'tensorflow/tensorflow'],
];

interface Case {
  query: string;
  expected: string[];
}

/** Fraction of the expected repositories in the top k; the lists are not exhaustive. */
function recall(got: readonly string[], expected: readonly string[]): number {
  if (expected.length === 0) return 0;
  const found = new Set(got.map((name) => name.toLowerCase()));
  return expected.filter((name) => found.has(name.toLowerCase())).length / expected.length;
}

async function main(): Promise<void> {
  const names = readNames(resolve(HERE, '../public/tiles'));
  const search: Search = createSearch({
    loadShard: async (n) => JSON.parse(await readFile(resolve(DATA, `${n}.json`), 'utf8')),
    loadDocs: async () => readFile(resolve(DATA, 'docs.bin')),
    names: () => names,
  });
  const top = async (query: string) =>
    (await search(query, { limit: K })).map((ordinal) => names[ordinal]);

  const evalSet = resolve(HERE, '../../api/tests/eval_set.json');
  const cases = JSON.parse(await readFile(evalSet, 'utf8')) as Case[];
  let total = 0;
  for (const { query, expected } of cases) {
    const score = recall(await top(query), expected);
    total += score;
    console.log(`${score.toFixed(2).padStart(7)}  ${query}`);
  }
  const mean = total / cases.length;
  console.log(`recall@${K} = ${mean.toFixed(3)} over ${cases.length} queries\n`);

  let first = 0;
  for (const [query, expected] of NAME_LOOKUPS) {
    const [got] = await top(query);
    const ok = got?.toLowerCase() === expected.toLowerCase();
    if (ok) first += 1;
    console.log(`${(ok ? 'yes' : 'NO').padStart(7)}  ${query} -> ${got ?? '(nothing)'}`);
  }
  console.log(`exact name at rank 1: ${first}/${NAME_LOOKUPS.length}`);
  if (mean < MIN_RECALL || first < NAME_LOOKUPS.length) {
    throw new Error(`search got worse: needs recall ${MIN_RECALL} and every exact name first.`);
  }
}

main().catch((error: unknown) => {
  console.error(`eval-search: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
