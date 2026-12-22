import { describe, expect, it } from 'vitest';

import type { Tile } from '../tile/format';
import { bakePlates, PLATE_H, PLATE_W } from './plates';

/** Region 0 fills the half of the globe before longitude 180, region 1 the rest. */
function twoHalves(): Tile {
  const theta: number[] = [];
  const phi: number[] = [];
  const domain: number[] = [];
  for (let y = 0; y < 120; y++) {
    for (let x = 0; x < 240; x++) {
      theta.push(Math.floor(((y + 0.5) / 120) * 32767));
      phi.push(Math.floor(((x + 0.5) / 240) * 65535));
      domain.push(x < 120 ? 0 : 1);
    }
  }
  return {
    count: theta.length,
    thetaQ: Uint16Array.from(theta),
    phiQ: Uint16Array.from(phi),
    domain: Uint8Array.from(domain),
  } as unknown as Tile;
}

const cell = (lon: number) => (PLATE_H / 2) * PLATE_W + Math.floor(lon * PLATE_W);

describe('bakePlates', () => {
  const plates = bakePlates([twoHalves()], 2);
  const inside = (lon: number) => plates.inside[cell(lon)];

  it('gives each cell to the region whose projects are there', () => {
    expect(plates.owner[cell(0.25)]).toBe(0);
    expect(plates.owner[cell(0.75)]).toBe(1);
  });

  it('falls to nothing on the border between two regions', () => {
    expect(inside(0.25)).toBe(255);
    expect(inside(0.5)).toBeLessThan(60);
  });

  it('joins up where longitude wraps round', () => {
    expect(inside(0)).toBeLessThan(60);
    expect(Math.abs(inside(0) - inside(0.999))).toBeLessThan(40);
  });
});
