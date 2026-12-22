import { beforeEach, describe, expect, it } from 'vitest';

import { useGlobeStore } from '../store/useGlobeStore';
import type { TileManifest } from './loader';
import { byteCounter, expectBytes } from './progress';

const manifest = (bands: object[]) => ({ bands }) as unknown as TileManifest;

let seen: number[];
beforeEach(() => {
  seen = [];
});
const note = (share: number) => void seen.push(share);

describe('the share that has arrived', () => {
  it('goes up with the bytes, and down when an attempt is dropped', () => {
    expectBytes(manifest([{ band: 0, bytes: 6, count: 0 }, { band: 1, bytes: 2, count: 0 }]), 2, false, note);
    const count = byteCounter();
    count(4);
    count(2);
    count(-4);
    expect(seen).toEqual([0.5, 0.75, 0.25]);
  });

  it('never reports finished, because part of the total is an estimate', () => {
    expectBytes(manifest([{ band: 0, bytes: 2, count: 0 }]), 2, false, note);
    byteCounter()(50);
    expect(seen).toEqual([0.99]);
  });

  it('expects only the tiles that the map opens with', () => {
    const bands = [{ band: 0, bytes: 10, count: 0 }, { band: 1, bytes: 90, count: 0 }];
    expectBytes(manifest(bands), 0, false, note);
    byteCounter()(5);
    expectBytes(manifest(bands), 1, false, note);
    byteCounter()(5);
    expect(seen).toEqual([0.5, 0.05]);
  });

  it('expects names only when the opening waits for them', () => {
    const band = (n: number) => ({ band: n, bytes: 10_000, count: 1000, names: 'n', meta: 'm' });
    const share = (withNames: boolean) => {
      expectBytes(manifest([band(0), band(1)]), 1, withNames, note);
      byteCounter()(10_000);
      return seen.at(-1)!;
    };
    expect(share(false)).toBeCloseTo(1 / 2, 6);
    // 26 bytes for a name.
    expect(share(true)).toBeCloseTo(10 / 72, 6);
  });

  it('ignores a download left over from an earlier load', () => {
    const load = () => expectBytes(manifest([{ band: 0, bytes: 10, count: 0 }]), 2, false, note);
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
