import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { type Box, flight, lettersUp, STARS } from './flight';
import { LETTERS } from './letters';

const WIDE = { width: 1440, height: 900 };
const TALL = { width: 390, height: 844 };
const E_WIDE: Box = { x: 1200, y: 260, width: 160, height: 270 };
const E_TALL: Box = { x: 150, y: 620, width: 90, height: 130 };

/** The numbers in `translate(1px, 2px) rotate(3deg) scale(4)`. */
const numbers = (transform: unknown): number[] => String(transform).match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);

describe('lettersUp', () => {
  it('raises them at even steps: the page, its first script, the second file, the whole map', () => {
    expect(lettersUp({ files: 0, progress: 0, isReady: false })).toBe(2);
    expect(lettersUp({ files: 1, progress: 0, isReady: false })).toBe(2);
    expect(lettersUp({ files: 2, progress: 0, isReady: false })).toBe(3);
    expect(lettersUp({ files: 4, progress: 1, isReady: false })).toBe(3);
    expect(lettersUp({ files: 4, progress: 1, isReady: true })).toBe(4);
  });

  it('goes by the count of bytes where the browser does not tell of files', () => {
    expect(lettersUp({ files: 0, progress: 0.4, isReady: false })).toBe(2);
    expect(lettersUp({ files: 0, progress: 0.6, isReady: false })).toBe(3);
  });
});

describe.each([['wide', E_WIDE, WIDE], ['tall', E_TALL, TALL]] as const)('a letter on a %s screen', (_, from, screen) => {
  const frames = flight(from, 3, screen);
  const ways = frames.map((frame) => numbers(frame.transform));

  it('sets off from where it stands and ends as a star in the sky', () => {
    expect(ways[0]).toEqual([0, 0, 0, 1]);
    const [dx, dy, , scale] = ways.at(-1)!;
    const [x, y] = STARS[screen.width > screen.height ? 'wide' : 'tall'][3]!;
    expect((from.x + from.width / 2 + dx!) / screen.width).toBeCloseTo(x, 2);
    expect((from.y + from.height / 2 + dy!) / screen.height).toBeCloseTo(y, 2);
    expect(scale! * from.height).toBeLessThan(5);
  });

  it('only gets smaller, sets off softly, and is gone in the end', () => {
    const scales = ways.map((way) => way[3]!);
    for (let i = 1; i < scales.length; i++) expect(scales[i]).toBeLessThanOrEqual(scales[i - 1]!);
    expect(scales[1]).toBeGreaterThan(0.9);
    expect(frames[0]!.opacity).toBe(1);
    expect(frames.at(-1)!.opacity).toBe(0);
  });

  it('stays on the screen', () => {
    for (const [dx, dy] of ways) {
      const x = from.x + from.width / 2 + dx!;
      const y = from.y + from.height / 2 + dy!;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(screen.width);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(screen.height);
    }
  });

  it('changes only what the graphics chip can move by itself', () => {
    for (const frame of frames) expect(Object.keys(frame).sort()).toEqual(['opacity', 'transform']);
  });
});

describe('the first letter', () => {
  it('is drawn in the page as it is drawn in the script', () => {
    const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(page).toContain(`viewBox="0 0 ${LETTERS[0]!.width} 100"`);
    expect(page).toContain(`d="${LETTERS[0]!.path}"`);
  });
});
