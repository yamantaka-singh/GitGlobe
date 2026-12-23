import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { ARRIVAL_SECONDS, firstScreen, inTheWord } from '../globe/opening';
import { BANG_MS, planetWay, SHOW_MS } from './show';

const numbers = (transform: unknown): number[] => String(transform).match(/-?\d+(\.\d+)?/g)!.map(Number);
const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const SCREENS = [[1440, 900], [2560, 1300], [844, 390], [390, 844], [360, 560], [820, 1180]] as const;

describe('the way of the planet in the show', () => {
  it.each(SCREENS)('starts in the O and ends just where the picture lies, at %d by %d', (w, h) => {
    const way = planetWay(w, h);
    const to = firstScreen(w, h);
    const [x, y, size] = numbers(way[0]!.transform);
    const o = inTheWord(w, h);
    expect(to.cx * w + x!).toBeCloseTo(o.cx * w, 0);
    expect(to.cy * h + y!).toBeCloseTo(o.cy * h, 0);
    expect(size! * to.size).toBeLessThan(o.size);
    expect(numbers(way.at(-1)!.transform)).toEqual([0, 0, 1]);
  });

  it('only moves and changes size, in steps in order, so that the browser can run it alone', () => {
    const way = planetWay(1440, 900);
    const at = way.map(({ offset }) => Number(offset));
    expect([at[0], at.at(-1)]).toEqual([0, 1]);
    at.slice(1).forEach((time, i) => expect(time).toBeGreaterThan(at[i]!));
    for (const frame of way) {
      expect(Object.keys(frame).sort()).toEqual(['offset', 'opacity', 'transform']);
      expect(frame.opacity).toBe(1);
    }
  });

  it('has enough steps in the first moment, when the planet is fastest', () => {
    const early = planetWay(1440, 900).filter(({ offset }) => Number(offset) * ARRIVAL_SECONDS < 0.24);
    expect(early.length).toBeGreaterThan(12);
  });
});

describe('the length of the show', () => {
  it('keeps nobody waiting: the burst comes within two seconds of the lit word', () => {
    expect(BANG_MS).toBeLessThan(2000);
    expect(SHOW_MS).toBe(BANG_MS + ARRIVAL_SECONDS * 1000);
  });
});

describe('the picture of the planet in the page', () => {
  /** The rule for `.poster__planet`, wide or upright, as numbers. */
  const css = (from: string): string => page.slice(page.indexOf(from), page.indexOf('}', page.indexOf(from)));
  const wide = css('.poster__planet {\n      --r');
  const tall = css('.poster__planet {\n        --r');

  it('lies where the map puts the real planet: both have the same numbers', () => {
    expect(wide).toContain('--r: min(60cqh, 42cqw)');
    expect(wide).toContain('top: calc(58cqh - 1.2 * var(--r))');
    expect(wide).toContain('left: calc(50cqw + min(33cqw, 528px) - 1.2 * var(--r))');
    expect(tall).toContain('--r: min(72cqw, 37cqh)');
    expect(tall).toContain('top: calc(max(40cqh, 290px) - 0.2 * var(--r))');
    for (const [w, h] of SCREENS) {
      const { cx, cy, size } = firstScreen(w, h);
      const r = w >= h ? Math.min(0.6 * h, 0.42 * w) : Math.min(0.72 * w, 0.37 * h);
      expect(size * Math.min(w, h)).toBeCloseTo(r, 6);
      expect(cx * w).toBeCloseTo(w >= h ? 0.5 * w + Math.min(0.33 * w, 528) : 0.5 * w, 6);
      expect(cy * h).toBeCloseTo(w >= h ? 0.58 * h : Math.max(0.4 * h, 290) + r, 6);
    }
  });
});
