import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { packTiles } from '../../scripts/pack-tiles';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pack-tiles-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('writes a .gz beside each .bin and nothing else', () => {
  for (const name of ['band-0.bin', 'graph.bin', 'manifest.json']) writeFileSync(join(dir, name), 'x');
  expect(packTiles(dir)).toBe(2);
  expect(readdirSync(dir).sort()).toEqual([
    'band-0.bin', 'band-0.bin.gz', 'graph.bin', 'graph.bin.gz', 'manifest.json',
  ]);
});

it('packs so that unpacking gives the same bytes, in fewer of them', () => {
  const bytes = Buffer.from(Array.from({ length: 40_000 }, (_, i) => (i * i) % 251));
  writeFileSync(join(dir, 'band-0.bin'), bytes);
  packTiles(dir);
  const packed = readFileSync(join(dir, 'band-0.bin.gz'));
  expect(gunzipSync(packed).equals(bytes)).toBe(true);
  expect(packed.length).toBeLessThan(40_000);
});

it('replaces a .gz left by an earlier build', () => {
  writeFileSync(join(dir, 'band-0.bin'), 'new');
  writeFileSync(join(dir, 'band-0.bin.gz'), 'old');
  expect(packTiles(dir)).toBe(1);
  expect(gunzipSync(readFileSync(join(dir, 'band-0.bin.gz'))).toString()).toBe('new');
});

it('stops when there is nothing to pack', () => {
  expect(() => packTiles(dir)).toThrow(/no \.bin files/);
});
