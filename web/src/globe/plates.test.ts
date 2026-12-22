import { describe, expect, it } from 'vitest';

import { bakePlates, PLATE_H, PLATE_W } from './plates';

const EQUATOR = Math.PI / 2;
const TURN = 2 * Math.PI;
const cell = (lon: number) => (PLATE_H / 2) * PLATE_W + Math.floor(lon * PLATE_W);

describe('bakePlates', () => {
  // Region 0 has two clusters side by side, region 1 has one opposite them.
  const plates = bakePlates([
    { domain: 0, theta: EQUATOR, phi: 0.2 * TURN },
    { domain: 0, theta: EQUATOR, phi: 0.3 * TURN },
    { domain: 1, theta: EQUATOR, phi: 0.75 * TURN },
  ]);

  it('gives each spot to the region of the nearest cluster', () => {
    expect([0.05, 0.25, 0.5].map((lon) => plates.owner[cell(lon)])).toEqual([0, 0, 0]);
    expect([0.55, 0.75, 0.95].map((lon) => plates.owner[cell(lon)])).toEqual([1, 1, 1]);
  });

  it('is inland between two clusters of one region, and not on a border', () => {
    expect(plates.inside[cell(0.25)]).toBe(255);
    expect(plates.inside[cell(0.525)]).toBeLessThan(40);
  });

  it('puts a border where longitude wraps round', () => {
    expect(plates.owner[cell(0)]).not.toBe(plates.owner[cell(0.96)]);
    expect(plates.inside[cell(0.975)]).toBeLessThan(40);
  });

  it('has no borders when there is one region', () => {
    const { inside } = bakePlates([{ domain: 0, theta: 1, phi: 1 }]);
    expect(inside.every((v) => v === 255)).toBe(true);
  });
});
