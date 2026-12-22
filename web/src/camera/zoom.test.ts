import { describe, expect, it } from 'vitest';

import { NEAREST, WHEEL_SPEED, zoomScale } from './zoom';

/** One notch of a mouse wheel, 120 units, as camera-controls applies it. */
const notch = (distance: number) => distance * 0.95 ** (12 * WHEEL_SPEED * zoomScale(distance));

describe('zoomScale', () => {
  it('takes an even share off the height with every notch, near and far', () => {
    const shares = [3.15, 2, 1.5, 1.2, 1.1].map((d) => (notch(d) - 1) / (d - 1));
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThan(0.06);
  });

  it('takes about seven notches from the whole globe to the ground, not three', () => {
    let distance = 3.15;
    let steps = 0;
    while (distance > NEAREST && steps < 100) {
      distance = notch(distance);
      steps++;
    }
    expect(steps).toBeGreaterThanOrEqual(6);
    expect(steps).toBeLessThanOrEqual(9);
  });
});
