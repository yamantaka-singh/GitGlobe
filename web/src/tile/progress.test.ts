import { describe, expect, it } from 'vitest';

import type { TileManifest } from './loader';
import { expectBytes, readCounted, readCountedJson } from './progress';

const manifest = (bytes: number) => ({ bands: [{ bytes, count: 0 }] }) as unknown as TileManifest;

describe('readCounted', () => {
  it('returns the whole body and reports the share that has arrived', async () => {
    const seen: number[] = [];
    expectBytes(manifest(8), (s) => seen.push(s));
    const out = new Uint8Array(await readCounted(new Response(Uint8Array.from([1, 2, 3, 4]))));
    expect([...out]).toEqual([1, 2, 3, 4]);
    expect(seen.at(-1)).toBe(0.5);
  });

  it('never reports finished, because part of the total is an estimate', async () => {
    const seen: number[] = [];
    expectBytes(manifest(2), (s) => seen.push(s));
    await readCounted(new Response(new Uint8Array(50)));
    expect(seen.at(-1)).toBe(0.99);
  });

  it('parses JSON', async () => {
    expect(await readCountedJson(new Response('["é", 1]'))).toEqual(['é', 1]);
  });
});
