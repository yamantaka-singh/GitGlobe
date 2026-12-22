/**
 * Turns `data/snapshot.jsonl.gz` into the static files the site reads instead of
 * an API: `public/data/repo/<n>.json` and `public/data/search/`.
 *
 *     npm run build:data -- [--snapshot path] [--tiles dir] [--out dir]
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';

import { ROWS_PER_FILE, type RepoDetails } from '../src/data/repos';
import { isRepoDetails } from '../src/data/row';
import { buildIndex } from '../src/search/build';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The static host's per-deployment and per-file ceilings. */
export const LIMITS = { maxFiles: 20_000, maxBytes: 25 * 1024 * 1024 };

/** All the builder ever writes; anything else means `--out` is not ours to delete. */
const OWN_ENTRIES = new Set(['repo', 'search', '.DS_Store']);

export interface BuildOptions {
  snapshot: string;
  tiles: string;
  out: string;
  limits?: typeof LIMITS;
}

interface OutputFile {
  path: string;
  body: string | Uint8Array;
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${what} is not valid JSON.`);
  }
}

const readJson = (path: string): unknown => parseJson(readFileSync(path, 'utf8'), path);

/** Globe names by ordinal: the bands' name files, concatenated in manifest order. */
export function readNames(tiles: string): string[] {
  const manifest = readJson(join(tiles, 'manifest.json')) as { bands: { names: string }[] };
  return manifest.bands.flatMap((band) => readJson(join(tiles, band.names)) as string[]);
}

/** Splits on bytes so the whole snapshot never has to fit in one string. */
function* lines(data: Buffer): Generator<string> {
  for (let start = 0; start < data.length; ) {
    const newline = data.indexOf(10, start);
    const end = newline < 0 ? data.length : newline;
    yield data.toString('utf8', start, end);
    start = end + 1;
  }
}

function headerCount(line: string | undefined): number {
  const header = parseJson(line ?? '', 'Snapshot header') as { format?: unknown; count?: unknown };
  if (header?.format !== 1) throw new Error('Snapshot header format must be 1.');
  if (!Number.isInteger(header.count)) throw new Error('Snapshot header has no row count.');
  return header.count as number;
}

function readSnapshot(path: string): Map<string, RepoDetails> {
  let data: Buffer;
  try {
    data = gunzipSync(readFileSync(path));
  } catch {
    throw new Error(`Cannot read snapshot ${path}: missing or not gzip.`);
  }
  const iterator = lines(data);
  const count = headerCount(iterator.next().value as string | undefined);
  const rows = new Map<string, RepoDetails>();
  let line = 1;
  for (const text of iterator) {
    const row = parseJson(text, `Snapshot line ${++line}`);
    if (!isRepoDetails(row)) throw new Error(`Snapshot line ${line} is not a repository row.`);
    if (rows.has(row.name)) throw new Error(`Snapshot line ${line} repeats ${row.name}.`);
    rows.set(row.name, row);
  }
  if (rows.size !== count) {
    throw new Error(`Snapshot header says ${count} rows but ${rows.size} were read.`);
  }
  return rows;
}

const sample = (names: readonly string[]): string =>
  `${names.length} (e.g. ${names.slice(0, 3).join(', ')})`;

function orderRows(names: readonly string[], rows: Map<string, RepoDetails>): RepoDetails[] {
  const globe = new Set(names);
  if (globe.size !== names.length) throw new Error('The globe tiles list a name twice.');
  const absent = names.filter((name) => !rows.has(name));
  if (absent.length > 0) throw new Error(`Globe names with no snapshot row: ${sample(absent)}.`);
  const extra = [...rows.keys()].filter((name) => !globe.has(name));
  if (extra.length > 0) throw new Error(`Snapshot rows not on the globe: ${sample(extra)}.`);
  return names.map((name) => rows.get(name) as RepoDetails);
}

function renderFiles(rows: readonly RepoDetails[]): OutputFile[] {
  const repos = Array.from({ length: Math.ceil(rows.length / ROWS_PER_FILE) }, (_, n) => ({
    path: `repo/${n}.json`,
    body: JSON.stringify(rows.slice(n * ROWS_PER_FILE, (n + 1) * ROWS_PER_FILE)),
  }));
  const { shards, docs } = buildIndex(rows);
  const search = shards.map((shard, n) => ({
    path: `search/${n}.json`,
    body: JSON.stringify(shard),
  }));
  return [...repos, ...search, { path: 'search/docs.bin', body: docs }];
}

function checkLimits(files: readonly OutputFile[], { maxFiles, maxBytes }: typeof LIMITS): void {
  if (files.length > maxFiles) {
    throw new Error(`Output would be ${files.length} files; the limit is ${maxFiles}.`);
  }
  const large = files.find((file) => Buffer.byteLength(file.body) > maxBytes);
  if (large) {
    const bytes = Buffer.byteLength(large.body);
    throw new Error(`${large.path} would be ${bytes} bytes; the limit is ${maxBytes}.`);
  }
}

/** Renders and checks everything in memory, so a failure leaves old output alone. */
export function buildData({ snapshot, tiles, out, limits = LIMITS }: BuildOptions): number {
  const files = renderFiles(orderRows(readNames(tiles), readSnapshot(snapshot)));
  checkLimits(files, limits);
  if (existsSync(out) && !readdirSync(out).every((entry) => OWN_ENTRIES.has(entry))) {
    throw new Error(`Refusing to clear ${out}: it holds files this builder did not write.`);
  }
  rmSync(out, { recursive: true, force: true });
  for (const dir of ['repo', 'search']) mkdirSync(join(out, dir), { recursive: true });
  for (const file of files) writeFileSync(join(out, file.path), file.body);
  return files.length;
}

function main(): void {
  try {
    const { values } = parseArgs({
      options: {
        snapshot: { type: 'string', default: resolve(HERE, '../data/snapshot.jsonl.gz') },
        tiles: { type: 'string', default: resolve(HERE, '../public/tiles') },
        out: { type: 'string', default: resolve(HERE, '../public/data') },
      },
    });
    const count = buildData(values as BuildOptions);
    console.log(`Wrote ${count} files to ${values.out}`);
  } catch (error) {
    console.error(`build-data: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
