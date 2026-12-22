import { beforeEach, describe, expect, it } from 'vitest';

import { useGlobeStore } from '../store/useGlobeStore';
import type { TileManifest } from './loader';
import { byteCounter, expectBytes } from './progress';

const manifest = (bands: object[], graph?: object) => ({ bands, graph }) as unknown as TileManifest;

let seen: number[];
beforeEach(() => {
  seen = [];
});
const note = (share: number) => void seen.push(share);

describe('the share that has arrived', () => {
  it('goes up with the bytes, and down when an attempt is dropped', () => {
    expectBytes(manifest([{ band: 0, bytes: 6, count: 0 }], { bytes: 2 }), 2, note);
    const count = byteCounter();
    count(4);
    count(2);
    count(-4);
    expect(seen).toEqual([0.5, 0.75, 0.25]);
  });

  it('never reports finished, because part of the total is an estimate', () => {
    expectBytes(manifest([{ band: 0, bytes: 2, count: 0 }]), 2, note);
    byteCounter()(50);
    expect(seen).toEqual([0.99]);
  });

  it('expects only the tiles that the device draws', () => {
    const bands = [{ band: 0, bytes: 10, count: 0 }, { band: 1, bytes: 90, count: 0 }];
    expectBytes(manifest(bands), 0, note);
    byteCounter()(5);
    expectBytes(manifest(bands), 1, note);
    byteCounter()(5);
    expect(seen).toEqual([0.5, 0.05]);
  });

  it('expects the names of every band and the scores of the drawn ones', () => {
    const band = (n: number) => ({ band: n, bytes: 0, count: 1000, names: 'n', meta: 'm' });
    const share = (maxBand: number) => {
      expectBytes(manifest([band(0), band(1)]), maxBand, note);
      byteCounter()(10_000);
      return seen.at(-1)!;
    };
    // 26 bytes for a name, 19 for a score: 2 x 26,000 + 19,000, then 2 x 45,000.
    expect(share(0)).toBeCloseTo(10 / 71, 6);
    expect(share(1)).toBeCloseTo(10 / 90, 6);
  });

  it('ignores a download left over from an earlier load', () => {
    const load = () => expectBytes(manifest([{ band: 0, bytes: 10, count: 0 }]), 2, note);
    load();
    const old = byteCounter();
    old(4);
    load();
    const current = byteCounter();
    old(5);
    old(-9);
    current(1);
    expect(seen).toEqual([0.4, 0.1]);
  });
});

describe('retryLoad', () => {
  it('clears the error and the progress, and asks for another load', () => {
    const { loadAttempt } = useGlobeStore.getState();
    useGlobeStore.setState({ loadError: 'broken', loadProgress: 0.6 });
    useGlobeStore.getState().retryLoad();
    expect(useGlobeStore.getState()).toMatchObject({
      loadError: null,
      loadProgress: 0,
      loadAttempt: loadAttempt + 1,
    });
  });
});
