import { describe, expect, it } from 'vitest';

import { pack } from './atlas';
import { breakGlass } from './glass';

/** The boxes of the pieces of a phone's pane, in canvas pixels. */
const boxes = breakGlass(393, 786).shards.map(({ corners }) => {
  const [xs, ys] = [corners.map((p) => p.x), corners.map((p) => p.y)];
  return {
    width: Math.ceil(1.5 * (Math.max(...xs) - Math.min(...xs))) + 8,
    height: Math.ceil(1.5 * (Math.max(...ys) - Math.min(...ys))) + 8,
  };
});

describe('the pieces of glass on one sheet', () => {
  const { places, height } = pack(boxes, 1024);

  it('all lie on it, in the order they were given', () => {
    expect(places).toHaveLength(boxes.length);
    places.forEach(({ x, y }, i) => {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + boxes[i]!.width).toBeLessThanOrEqual(1024);
      expect(y + boxes[i]!.height).toBeLessThanOrEqual(height);
    });
  });

  it('do not overlap, or one would show a bit of another', () => {
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b, p, q] = [boxes[i]!, boxes[j]!, places[i]!, places[j]!];
        const isApart = p.x + a.width <= q.x || q.x + b.width <= p.x || p.y + a.height <= q.y || q.y + b.height <= p.y;
        expect(isApart).toBe(true);
      }
    }
  });

  it('waste little of it', () => {
    const used = boxes.reduce((sum, b) => sum + b.width * b.height, 0);
    expect(used / (1024 * height)).toBeGreaterThan(0.7);
  });

  it('get a wider sheet when one of them is wider than asked for', () => {
    expect(pack([{ width: 300, height: 10 }], 200)).toMatchObject({ width: 300, height: 10 });
  });
});
