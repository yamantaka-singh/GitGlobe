import { describe, expect, it } from 'vitest';

import { between, type Bit, BITS, boxOf, crackLine, CRACKS, HEAVY, SQUEEZED, wayFromBang, wayOf } from './burst';

const numbers = (transform: unknown): number[] => String(transform).match(/-?\d+(\.\d+)?/g)!.map(Number);
const shell = BITS.filter((bit) => bit.isThere);
const rest = BITS.filter((bit) => !bit.isThere);
const isHeavy = (bit: Bit) => between(bit.towards, HEAVY) < 60;
const isFar = (bit: Bit) => between(bit.towards, HEAVY) > 120;
const mean = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0) / list.length;
/** How long a part of the ring is, in degrees. */
const widths = CRACKS.map((from, i) => (CRACKS[i + 1] ?? CRACKS[0] + 360) - from);

describe('the burst of the O', () => {
  it('breaks the whole ring, into parts that lie inside the O before they fly', () => {
    expect(shell).toHaveLength(CRACKS.length);
    expect(widths.reduce((sum, n) => sum + n)).toBe(360);
    for (const { shapes } of shell) {
      for (const [x, y] of shapes[0]!.points) {
        expect(Math.hypot(x, y)).toBeGreaterThan(0.32);
        expect(Math.hypot(x, y)).toBeLessThan(0.501);
      }
    }
  });

  it('has a line of fire on both broken ends of every part, on the part and not beside it', () => {
    for (const { shapes, pivot } of shell) {
      const lines = shapes.slice(1);
      expect(lines).toHaveLength(2);
      const far = Math.hypot(...pivot);
      const shifts = lines.map(({ points }) => {
        // First the crack itself, then, backwards, the same line moved onto the part.
        const [from, to] = [points[0]!, points.at(-1)!];
        return ((to[1] - from[1]) * pivot[0] - (to[0] - from[0]) * pivot[1]) / far;
      });
      // Round the ring the way the hands of a clock go: on from where the part begins, and back from where it ends.
      expect(shifts[0]).toBeGreaterThan(0.01);
      expect(shifts[1]).toBeLessThan(-0.01);
    }
  });

  it('shows every crack before that as a line of the same width, inside the ring', () => {
    CRACKS.forEach((_, i) => {
      const points = crackLine(i);
      const area = Math.abs(points.reduce((sum, [x, y], k) => {
        const [nextX, nextY] = points[(k + 1) % points.length]!;
        return sum + x * nextY - nextX * y;
      }, 0)) / 2;
      expect(area / 0.17).toBeGreaterThan(0.014); // the ring is 0.17 wide
      expect(area / 0.17).toBeLessThan(0.03);
      for (const [x, y] of points) expect(Math.hypot(x, y)).toBeLessThan(0.502);
    });
  });

  it('is not even: splinters on the heavy side, and one great piece across from it', () => {
    expect(Math.max(...widths)).toBeGreaterThan(6 * Math.min(...widths));
    expect(shell.filter(isHeavy).length).toBeGreaterThan(2 * shell.filter(isFar).length);
    const great = shell[widths.indexOf(Math.max(...widths))]!;
    expect(isFar(great)).toBe(true);
    expect(great.flies).toBeLessThan(mean(shell.filter(isHeavy).map(({ flies }) => flies)) / 1.4);
  });

  it('leans: most of the dust goes off on the heavy side, and with gaps between', () => {
    const size = (bit: Bit) => boxOf(bit).width * boxOf(bit).height;
    const sum = (bits: readonly Bit[]) => bits.reduce((all, bit) => all + size(bit), 0);
    expect(sum(rest.filter(isHeavy))).toBeGreaterThan(2 * sum(rest.filter(isFar)));
    const ways = [...new Set(rest.map(({ towards }) => towards))].sort((a, b) => a - b);
    const gaps = ways.map((at, i) => (ways[i + 1] ?? ways[0]! + 360) - at);
    expect(Math.max(...gaps)).toBeGreaterThan(45);
  });

  it('does not go off all at once, and not all of it lasts equally long', () => {
    expect(new Set(BITS.map(({ delay }) => Math.round(delay))).size).toBeGreaterThan(12);
    expect(Math.max(...BITS.map(({ delay }) => delay))).toBeLessThan(200);
    const lasts = BITS.map((bit) => bit.lasts);
    expect(Math.max(...lasts)).toBeGreaterThan(8 * Math.min(...lasts));
  });

  it('is over before the letters are gone, which is when it is cleared away', () => {
    for (const { delay, lasts } of BITS) expect(delay + lasts).toBeLessThan(2000);
  });
});

describe('the way of a bit', () => {
  it('only moves, turns, changes size and fades, and is gone in the end', () => {
    for (const bit of BITS) {
      const frames = wayOf(bit, 200);
      for (const frame of frames) expect(Object.keys(frame).sort()).toEqual(['offset', 'opacity', 'transform']);
      expect(frames[0]!.opacity).toBe(1);
      expect(frames.at(-1)!.opacity).toBe(0);
    }
  });

  it('starts the parts of the O where the squeezed O has them', () => {
    for (const bit of shell) {
      const [x, y, turn, along, across] = numbers(wayOf(bit, 200)[0]!.transform);
      expect([turn, along, across]).toEqual([0, SQUEEZED, SQUEEZED]);
      expect(x).toBeCloseTo(bit.pivot[0] * (SQUEEZED - 1) * 200, 1);
      expect(y).toBeCloseTo(bit.pivot[1] * (SQUEEZED - 1) * 200, 1);
    }
  });

  it('is fast at first and slower and slower, as things are that the air brakes', () => {
    for (const bit of BITS) {
      const spots = wayOf(bit, 200).map(({ transform }) => numbers(transform));
      const far = spots.map(([x, y]) => Math.hypot(x! - spots[0]![0]!, y! - spots[0]![1]!));
      const steps = far.slice(1).map((at, i) => at - far[i]!);
      steps.slice(1).forEach((step, i) => expect(step).toBeLessThan(steps[i]! + 0.01));
    }
  });
});

describe('the way of a bit from the bang on', () => {
  it('has the parts of the O wait in their place, squeezed together, and hides everything else until its turn', () => {
    for (const bit of BITS) {
      const [waits, starts] = wayFromBang(bit, 200);
      expect(waits!.opacity).toBe(bit.isThere ? 1 : 0);
      expect(waits!.transform).toBe(starts!.transform);
      expect(Number(starts!.offset) * (bit.delay + bit.lasts)).toBeCloseTo(bit.delay, 6);
    }
  });

  it('has its steps in order, from the bang to the end', () => {
    for (const bit of BITS) {
      const at = wayFromBang(bit, 200).map(({ offset }) => Number(offset));
      expect([at[0], at.at(-1)]).toEqual([0, 1]);
      at.slice(1).forEach((time, i) => expect(time).toBeGreaterThanOrEqual(at[i]!));
    }
  });
});

describe('what the burst costs a phone', () => {
  it('paints little: each drawing is no larger than what is on it', () => {
    const area = BITS.reduce((sum, bit) => {
      const { width, height } = boxOf(bit);
      const { grows, thins = grows } = bit;
      return sum + width * height * Math.max(1, ...grows) * Math.max(1, ...thins);
    }, 0);
    // In squares as high as the letter. On a phone, 14 of them are less than the screen.
    expect(area).toBeLessThan(14);
  });

  it('has few layers', () => {
    expect(BITS.length).toBeLessThanOrEqual(26);
  });
});
