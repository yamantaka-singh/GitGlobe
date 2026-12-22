import { describe, expect, it } from 'vitest';

import { LATTICE_NOISE, LATTICE_SIZE, makeLattice } from './lattice';

const N = LATTICE_SIZE;
const { data } = makeLattice().image as unknown as { data: Uint8Array };
/** The four numbers stored at one place, wrapped at the edges as the shader does. */
const at = (x: number, y: number, z: number) => {
  const i = 4 * ((x % N) + N * ((y % N) + N * (z % N)));
  return data.subarray(i, i + 4);
};

describe('the table of random numbers for the rock', () => {
  it('holds four numbers for each place', () => {
    expect(data).toHaveLength(4 * N ** 3);
  });

  it('keeps the neighbours of a place beside it, also across the edges, so that no seam shows', () => {
    for (const [x, y, z] of [[0, 0, 0], [5, 9, 30], [N - 1, N - 1, N - 1], [3, N - 1, 7]]) {
      expect([...at(x, y, z)]).toEqual([at(x, y, z)[0], at(x, y + 1, z)[0], at(x, y, z + 1)[0], at(x, y + 1, z + 1)[0]]);
    }
  });

  it('uses the whole range evenly, as the numbers it replaces did', () => {
    const values = Array.from({ length: N ** 3 }, (_, i) => data[4 * i] / 255);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const spread = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
    expect(mean).toBeCloseTo(1 / 2, 2);
    expect(spread).toBeCloseTo(1 / 12, 2);
  });

  it('is the same on every visit', () => {
    expect((makeLattice().image as unknown as { data: Uint8Array }).data).toEqual(data);
  });

  it('wraps in the shader at the size it has, which has to be a power of two', () => {
    expect(Math.log2(N) % 1).toBe(0);
    expect(LATTICE_NOISE).toContain(`& ${N - 1}`);
  });
});
