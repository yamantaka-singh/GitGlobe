import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildData, LIMITS } from '../../scripts/build-data';
import { createSearch } from '../search/search';

// 101 rows: one more than a detail file holds.
const NAMES = Array.from({ length: 101 }, (_, i) => `org/repo${i}`);

const row = (name: string) => ({
  name,
  description: name === 'org/repo100' ? 'quaternion maths' : null,
  language: 'Rust',
  topics: ['demo'],
  license: null,
  stars: 1,
  pushedAt: null,
  archived: false,
  summary: null,
  onboardingEase: null,
  checkedAt: '2026-09-03',
});

// Snapshot order is arbitrary; reversed here so ordinal order must come from the tiles.
const rows = () => [...NAMES].reverse().map((name) => (name === 'org/repo1' ? { name, missing: true } : row(name)));

const header = (count: number, format = 1) => ({ format, exportedAt: '2026-12-22T10:00:00Z', count });

let dir: string;
let tiles: string;
let snapshot: string;
let out: string;

function writeSnapshot(lines: unknown[]): void {
  const text = lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n');
  writeFileSync(snapshot, gzipSync(`${text}\n`));
}

const json = (path: string) => JSON.parse(readFileSync(join(out, path), 'utf8'));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'build-data-'));
  tiles = join(dir, 'tiles');
  snapshot = join(dir, 'snapshot.jsonl.gz');
  out = join(dir, 'data');
  mkdirSync(tiles);
  writeFileSync(join(tiles, 'manifest.json'), JSON.stringify({ bands: [{ names: 'n0.json' }, { names: 'n1.json' }] }));
  writeFileSync(join(tiles, 'n0.json'), JSON.stringify(NAMES.slice(0, 3)));
  writeFileSync(join(tiles, 'n1.json'), JSON.stringify(NAMES.slice(3)));
  writeSnapshot([header(101), ...rows()]);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('buildData', () => {
  it('writes searchable static files in ordinal order, replacing old output', async () => {
    mkdirSync(join(out, 'repo'), { recursive: true });
    writeFileSync(join(out, 'repo', '99.json'), 'stale');

    expect(buildData({ snapshot, tiles, out })).toBe(2 + 1024 + 1);

    expect(readdirSync(join(out, 'repo')).sort()).toEqual(['0.json', '1.json']);
    expect(json('repo/0.json')).toHaveLength(100);
    expect(json('repo/0.json')[0]).toStrictEqual(row('org/repo0'));
    expect(json('repo/0.json')[1]).toStrictEqual({ name: 'org/repo1', missing: true });
    expect(json('repo/1.json')).toStrictEqual([row('org/repo100')]);

    const shards = Array.from({ length: 1024 }, (_, n) => json(`search/${n}.json`));
    expect(shards.some((shard) => Object.keys(shard).length === 0)).toBe(true);
    expect(readFileSync(join(out, 'search', 'docs.bin'))).toHaveLength(202);

    const search = createSearch({
      loadShard: async (n) => shards[n],
      loadDocs: async () => readFileSync(join(out, 'search', 'docs.bin')),
      names: () => NAMES,
    });
    expect(await search('quaternion', { limit: 3 })).toEqual([100]);
  });

  const failures: [string, () => unknown[], RegExp][] = [
    ['wrong format', () => [header(101, 2), ...rows()], /format must be 1/],
    ['unparseable header', () => ['{', ...rows()], /header is not valid JSON/],
    ['count mismatch', () => [header(102), ...rows()], /says 102 rows but 101/],
    ['globe name without a row', () => [header(100), ...rows().slice(1)], /no snapshot row: 1 .*org\/repo100/],
    ['row not on the globe', () => [header(102), ...rows(), row('org/stray')], /not on the globe: 1 .*org\/stray/],
    ['duplicate name', () => [header(102), ...rows(), row('org/repo0')], /line 103 repeats org\/repo0/],
    ['line that is not JSON', () => [header(101), '{oops', ...rows()], /line 2 is not valid JSON/],
    ['blank line', () => [header(101), '', ...rows()], /line 2 is not valid JSON/],
    ['row with a bad field', () => [header(101), { ...row('org/repo0'), stars: -1 }], /line 2 is not a repository row/],
    ['row with negative goodFirstIssues', () => [header(101), { ...row('org/repo0'), goodFirstIssues: -1 }], /line 2 is not a repository row/],
    ['row with float goodFirstIssues', () => [header(101), { ...row('org/repo0'), goodFirstIssues: 1.5 }], /line 2 is not a repository row/],
    ['row with bool goodFirstIssues', () => [header(101), { ...row('org/repo0'), goodFirstIssues: true }], /line 2 is not a repository row/],
    ['row with string hasContributing', () => [header(101), { ...row('org/repo0'), hasContributing: 'yes' }], /line 2 is not a repository row/],
    ['row with a bad date', () => [header(101), { ...row('org/repo0'), checkedAt: 'today' }], /line 2 is not a repository row/],
  ];

  const keepsOldOutput = (run: () => void, message: RegExp) => {
    mkdirSync(join(out, 'repo'), { recursive: true });
    writeFileSync(join(out, 'repo', '0.json'), 'old');
    expect(run).toThrow(message);
    expect(readFileSync(join(out, 'repo', '0.json'), 'utf8')).toBe('old');
  };

  it.each(failures)('rejects a %s and keeps old output', (_, lines, message) => {
    writeSnapshot(lines());
    keepsOldOutput(() => buildData({ snapshot, tiles, out }), message);
  });

  it('rejects a name listed twice by the tiles', () => {
    writeFileSync(join(tiles, 'n1.json'), JSON.stringify([...NAMES.slice(3), 'org/repo0']));
    keepsOldOutput(() => buildData({ snapshot, tiles, out }), /list a name twice/);
  });

  it('rejects a snapshot that is not gzip', () => {
    writeFileSync(snapshot, 'plain text');
    keepsOldOutput(() => buildData({ snapshot, tiles, out }), /missing or not gzip/);
  });

  it('rejects more than the allowed number of files', () => {
    expect(LIMITS.maxFiles).toBe(20_000);
    const limits = { ...LIMITS, maxFiles: 1026 };
    keepsOldOutput(() => buildData({ snapshot, tiles, out, limits }), /1027 files; the limit is 1026/);
  });

  it('rejects a file over 25 MiB', () => {
    const huge = { ...row('org/repo0'), summary: 'x'.repeat(25 * 1024 * 1024) };
    writeSnapshot([header(101), huge, ...rows().filter((r) => r.name !== 'org/repo0')]);
    keepsOldOutput(() => buildData({ snapshot, tiles, out }), /repo\/0\.json would be \d+ bytes/);
  });

  it('refuses to clear a directory holding other files', () => {
    mkdirSync(out);
    writeFileSync(join(out, 'precious.txt'), 'keep');
    expect(() => buildData({ snapshot, tiles, out })).toThrow(/Refusing to clear/);
    expect(existsSync(join(out, 'precious.txt'))).toBe(true);
  });

  it('exits non-zero with a message from the command line', () => {
    writeSnapshot([header(101, 2)]);
    const cli = () =>
      execFileSync(
        resolve('node_modules/.bin/tsx'),
        ['scripts/build-data.ts', '--snapshot', snapshot, '--tiles', tiles, '--out', out],
        { stdio: 'pipe' },
      );
    expect(cli).toThrow(/build-data: Snapshot header format must be 1\./);
    expect(existsSync(out)).toBe(false);
  });
});
