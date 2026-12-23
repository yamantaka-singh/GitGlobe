import { readFileSync } from 'node:fs';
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

describe('the borders of the real map', () => {
  const { clusters } = JSON.parse(readFileSync(new URL('../../public/tiles/manifest.json', import.meta.url), 'utf8')) as {
    clusters: { domain: number; theta: number; phi: number }[];
  };

  /** The nearest centre of every region for one cell, with every centre tried. */
  function tryAll(x: number, y: number): { owner: number; border: number } {
    const theta = ((y + 0.5) / PLATE_H) * Math.PI;
    const phi = ((x + 0.5) / PLATE_W) * TURN;
    const nearest = new Map<number, number>();
    for (const c of clusters) {
      const dot = Math.sin(theta) * Math.sin(c.theta) * Math.cos(phi - c.phi) + Math.cos(theta) * Math.cos(c.theta);
      const angle = Math.acos(Math.min(1, Math.max(-1, dot)));
      nearest.set(c.domain, Math.min(nearest.get(c.domain) ?? Infinity, angle));
    }
    const [[owner, first], [, second]] = [...nearest].sort((a, b) => a[1] - b[1]) as [[number, number], [number, number]];
    return { owner, border: (second - first) / 2 };
  }

  it('are the same as with every centre tried for every spot', () => {
    const plates = bakePlates(clusters);
    let checked = 0;
    for (let y = 0; y < PLATE_H; y += 3) {
      for (let x = y % 5; x < PLATE_W; x += 5) {
        const { owner, border } = tryAll(x, y);
        const at = y * PLATE_W + x;
        const t = Math.min(1, border / 0.036);
        // On the border itself, rounding may give the spot to either side.
        if (border > 1e-5) expect(plates.owner[at]).toBe(owner);
        expect(Math.abs(plates.inside[at]! - t * t * (3 - 2 * t) * 255)).toBeLessThan(1.5);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(4500);
  });
});
