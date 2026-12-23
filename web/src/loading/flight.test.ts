import { describe, expect, it } from 'vitest';

import { type Box, flight, lettersUp, STARS } from './flight';

const WIDE = { width: 1440, height: 900 };
const TALL = { width: 390, height: 844 };
const E_WIDE: Box = { x: 1200, y: 260, width: 160, height: 270 };
const E_TALL: Box = { x: 150, y: 620, width: 90, height: 130 };

/** The numbers in `translate(1px, 2px) rotate(3deg) scale(4)`. */
const numbers = (transform: unknown): number[] => String(transform).match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);

describe('lettersUp', () => {
  it('raises them one after the other as the map loads, and the last when it can be shown', () => {
    expect(lettersUp(0, false)).toBe(1);
    expect(lettersUp(0.5, false)).toBe(2);
    expect(lettersUp(1, false)).toBe(3);
    expect(lettersUp(1, true)).toBe(4);
  });

  it('never takes one back while the count goes up', () => {
    const counts = Array.from({ length: 101 }, (_, i) => lettersUp(i / 100, false));
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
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
