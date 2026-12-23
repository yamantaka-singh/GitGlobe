import { describe, expect, it } from 'vitest';

import { arrivalEase, openingEase, viewBetween } from './opening';

const steps = Array.from({ length: 101 }, (_, i) => i / 100);

describe('opening the map', () => {
  const first = { cx: 0.83, cy: 0.58, size: 0.6 };
  const map = { cx: 0.5, cy: 0.5, size: 0.44 };

  it('starts at the first screen and ends on the map', () => {
    expect(viewBetween(first, map, openingEase(0))).toEqual(first);
    const end = viewBetween(first, map, openingEase(1));
    for (const key of ['cx', 'cy', 'size'] as const) expect(end[key]).toBeCloseTo(map[key], 12);
  });

  it('only ever makes the globe smaller, without a jump', () => {
    const sizes = steps.map((t) => viewBetween(first, map, openingEase(t)).size);
    sizes.slice(1).forEach((size, i) => {
      expect(size).toBeLessThanOrEqual(sizes[i]!);
      expect(sizes[i]! - size).toBeLessThan(0.01);
    });
  });

  it('stays in bounds when a frame comes late', () => {
    expect(openingEase(1.4)).toBe(1);
    expect(openingEase(-1)).toBe(0);
  });
});

describe('the arrival of the planet', () => {
  const waiting = { cx: 0.5, cy: 0.44, size: 0.19 };
  const first = { cx: 0.83, cy: 0.58, size: 0.6 };
  const sizes = steps.map((t) => viewBetween(waiting, first, arrivalEase(t)).size);

  it('goes from the loading screen to the first screen, and stays in bounds when a frame comes late', () => {
    expect(arrivalEase(0)).toBe(0);
    expect(arrivalEase(1)).toBe(1);
    expect(arrivalEase(1.4)).toBe(1);
    expect(arrivalEase(-1)).toBe(0);
  });

  it('only ever makes it bigger, with a soft start and a soft end', () => {
    const grows = sizes.slice(1).map((size, i) => size / sizes[i]!);
    for (const by of grows) {
      expect(by).toBeGreaterThanOrEqual(1);
      expect(by).toBeLessThan(1.02);
    }
    expect(grows[0]).toBeLessThan(1.001);
    expect(grows.at(-1)).toBeLessThan(1.001);
  });
});
