import { describe, expect, it } from 'vitest';

import { BUILD_UP_MS, jolts, SHAKE_MS, shakeOf, shakeOfAll, strengthAt } from './buildUp';
import { SQUEEZED } from './burst';

const numbers = (transform: unknown): number[] => String(transform).match(/-?\d+(\.\d+)?/g)!.map(Number);
const all = jolts(7, 12, 15, 34);
const mean = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0) / list.length;
const during = (from: number, to: number) => mean(all.filter(({ at }) => at >= from && at < to).map(({ x, y }) => Math.hypot(x, y)));

describe('the shaking before the burst', () => {
  it('comes in fits, each stronger than the one before, with lulls between them', () => {
    const [tremor, lull, jolt, shortLull, end] = [strengthAt(125), strengthAt(190), strengthAt(350), strengthAt(400), strengthAt(SHAKE_MS)];
    expect(jolt).toBeGreaterThan(2 * tremor);
    expect(end).toBeGreaterThan(1.8 * jolt);
    expect(lull).toBeLessThan(tremor / 4);
    expect(shortLull).toBeLessThan(jolt / 4);
    expect(during(475, SHAKE_MS)).toBeGreaterThan(3 * during(0, 160));
  });

  it('is not even: neither the time between two jolts nor the way they go', () => {
    const gaps = all.slice(1).map(({ at }, i) => at - all[i]!.at);
    expect(Math.max(...gaps)).toBeGreaterThan(1.7 * Math.min(...gaps));
    const ways = all.map(({ x, y }) => Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 7.999));
    expect(new Set(ways).size).toBeGreaterThanOrEqual(7);
  });

  it('leaves the O in its place on the page, and does not throw it into its neighbours', () => {
    const height = 200;
    for (const { transform } of shakeOf(height)) {
      expect(String(transform)).toMatch(/^translate\(-50%, -50%\)/);
      const [, , x, y, , size] = numbers(transform);
      // The gap to the L and the B is 0.13 of the height: `.word__side` in `index.html`.
      expect(Math.hypot(x!, y!) + (height * (size! - 1)) / 2).toBeLessThan(0.13 * height);
    }
  });

  it.each([['the O', shakeOf(200)], ['the word', shakeOfAll(200)]])('has the steps of %s in order, and moves nothing but the drawing', (_, frames) => {
    const at = frames.map(({ offset }) => Number(offset));
    expect(at[0]).toBe(0);
    expect(at.at(-1)).toBe(1);
    at.slice(1).forEach((time, i) => expect(time).toBeGreaterThanOrEqual(at[i]!));
    for (const frame of frames) expect(Object.keys(frame).filter((key) => key !== 'offset' && key !== 'easing')).toEqual(['transform']);
  });

  it('ends with the O fallen in on itself, just as the burst takes it over', () => {
    expect(numbers(shakeOf(200).at(-1)!.transform).at(-1)).toBe(SQUEEZED);
    expect(BUILD_UP_MS).toBeLessThan(1000);
  });
});
