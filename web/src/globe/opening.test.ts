import { describe, expect, it } from 'vitest';

import { ARRIVAL_SECONDS, arrivalEase, arrivalView, inTheWord, openingEase, viewBetween } from './opening';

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
  const waiting = inTheWord(1440, 900);
  const first = { cx: 0.83, cy: 0.58, size: 0.6 };
  const at = (share: number) => arrivalView(waiting, first, share, 1440 / 900);
  const sizes = steps.map((t) => at(t).size);

  it('goes from the loading screen to the first screen, and stays in bounds when a frame comes late', () => {
    expect(arrivalEase(0)).toBe(0);
    expect(arrivalEase(1)).toBe(1);
    expect(arrivalEase(1.4)).toBe(1);
    expect(arrivalEase(-1)).toBe(0);
  });

  it('shoots out of the O at the start, past its size', () => {
    expect(at(0).size).toBeLessThan(0.6 * waiting.size);
    expect(at(0.25 / ARRIVAL_SECONDS).size).toBeGreaterThan(1.3 * waiting.size);
  });

  it('then gets bigger slowly and softly, and hardly falls back in between', () => {
    const later = sizes.slice(12);
    const by = later.slice(1).map((size, i) => size / later[i]!);
    for (const step of by) {
      expect(step).toBeGreaterThan(0.99);
      expect(step).toBeLessThan(1.025);
    }
    expect(by.at(-1)).toBeCloseTo(1, 2);
  });

  it('ends just where the first screen has it', () => {
    for (const key of ['cx', 'cy', 'size'] as const) expect(at(1)[key]).toBeCloseTo(first[key], 3);
  });
});

describe('the planet as the O of the word', () => {
  it.each([[1440, 900], [844, 390], [390, 844], [320, 568], [1000, 1000]])('leaves room for the other letters at %d by %d', (w, h) => {
    const { cx, cy, size } = inTheWord(w, h);
    const cap = 2 * size * Math.min(w, h);
    // From the middle of the O: half of it, two letters and two gaps.
    if (w > h) expect(cx * w - 2.35 * cap).toBeGreaterThan(0);
    else expect(cy * h - 3.06 * cap).toBeGreaterThan(0.05 * h); // clear of a camera in the screen
    expect(cap).toBeGreaterThan(60);
  });
});
