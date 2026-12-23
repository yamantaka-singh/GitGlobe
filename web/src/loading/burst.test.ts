import { describe, expect, it } from 'vitest';

import { pathOf, PIECES, wayOf } from './burst';

const numbers = (transform: unknown): number[] => String(transform).match(/-?\d+(\.\d+)?/g)!.map(Number);

describe('the pieces of the O', () => {
  it('make up the whole ring, without a gap and without two over each other', () => {
    expect(PIECES[0]!.from).toBe(0);
    expect(PIECES.at(-1)!.to).toBe(360);
    PIECES.slice(1).forEach((piece, i) => expect(piece.from).toBe(PIECES[i]!.to));
  });

  it('are not alike', () => {
    const sizes = PIECES.map(({ from, to }) => to - from);
    expect(Math.max(...sizes)).toBeGreaterThan(1.8 * Math.min(...sizes));
    expect(new Set(PIECES.map(({ flies }) => flies)).size).toBeGreaterThan(4);
  });

  it('are drawn as parts of the O in the page: the same circle and the same middle', () => {
    for (const piece of PIECES) {
      const [x, y, r] = pathOf(piece).match(/-?\d+(\.\d+)?/g)!.map(Number);
      expect(r).toBe(41.5);
      expect(Math.hypot(x! - 50, y! - 50)).toBeCloseTo(41.5, 0);
    }
  });

  it('fly straight out from the middle, tumble, and are gone in the end', () => {
    for (const piece of PIECES) {
      const frames = wayOf(piece, 200);
      expect(numbers(frames[0]!.transform)).toEqual([0, 0, 0, 1]);
      expect(frames[0]!.opacity).toBe(1);
      expect(frames.at(-1)!.opacity).toBe(0);
      const [dx, dy, turn] = numbers(frames.at(-1)!.transform);
      const middle = (((piece.from + piece.to) / 2) * Math.PI) / 180;
      expect(Math.atan2(dy!, dx!)).toBeCloseTo(Math.atan2(Math.sin(middle), Math.cos(middle)), 1);
      expect(Math.hypot(dx!, dy!)).toBeGreaterThan(150);
      expect(Math.abs(turn!)).toBeGreaterThan(20);
      for (const frame of frames) expect(Object.keys(frame).filter((key) => key !== 'offset').sort()).toEqual(['opacity', 'transform']);
    }
  });
});
