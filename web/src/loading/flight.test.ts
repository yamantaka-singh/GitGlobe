import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { type Box, flight, STARS } from './flight';

const WIDE = { width: 1440, height: 900 };
const TALL = { width: 390, height: 844 };
const E_WIDE: Box = { x: 1200, y: 260, width: 160, height: 270 };
const E_TALL: Box = { x: 150, y: 620, width: 90, height: 130 };

/** The numbers in `translate(1px, 2px) rotate(3deg) scale(4)`. */
const numbers = (transform: unknown): number[] => String(transform).match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);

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

  it('is knocked away from the planet at once, before it drifts off', () => {
    const middle = { x: screen.width / 2, y: 0.44 * screen.height };
    const awayAt = ([dx, dy]: number[]) => Math.hypot(from.x + from.width / 2 + dx! - middle.x, from.y + from.height / 2 + dy! - middle.y);
    const soon = Math.ceil(frames.length * 0.08);
    expect(awayAt(ways[soon]!) - awayAt(ways[0]!)).toBeGreaterThan(0.1 * from.height);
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

it('does not throw the inner letters into the outer ones', () => {
  const boxes = [{ x: 110, y: 270, width: 262, height: 259 }, { x: 405, y: 270, width: 150, height: 259 }];
  const [g, l] = boxes.map((box, i) => flight(box, i, WIDE).map((frame) => numbers(frame.transform)));
  for (let i = 0; i < 8; i++) {
    const gap = boxes[1]!.x + l![i]![0]! - (boxes[0]!.x + boxes[0]!.width + g![i]![0]!);
    expect(gap).toBeGreaterThan(15);
  }
});

describe('the word in the page', () => {
  it('has five letters, and a star for all but the O', () => {
    const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    const names = [...page.matchAll(/class="word__letter[^"]*" data-letter="(\w)"/g)].map(([, name]) => name);
    expect(names).toEqual(['G', 'L', 'O', 'B', 'E']);
    // The O becomes the planet, and the others become stars.
    expect(STARS.wide).toHaveLength(names.length - 1);
    expect(STARS.tall).toHaveLength(names.length - 1);
  });
});
