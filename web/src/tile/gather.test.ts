import { describe, expect, it } from 'vitest';

import type { Tile } from './format';
import { seeded } from '../globe/seeded';
import { gather, prepareCentres } from './gather';

const tileOf = (points: Array<[number, number]>) =>
  ({
    count: points.length,
    thetaQ: Int16Array.from(points, ([theta]) => Math.round((theta / Math.PI) * 32767)),
    phiQ: Uint16Array.from(points, ([, phi]) => Math.round((phi / (2 * Math.PI)) * 65535)),
  }) as unknown as Tile;

const phiOf = (t: Tile, i: number) => (t.phiQ[i] / 65535) * 2 * Math.PI;
const EQUATOR = Math.PI / 2;

describe('gather', () => {
  const centres = prepareCentres([
    { theta: EQUATOR, phi: 1 },
    { theta: EQUATOR, phi: 2 },
    { theta: EQUATOR, phi: 6.2 },
  ]);

  it('gives each project to its nearest cluster, across the wrap in longitude too', () => {
    const tile = tileOf([[EQUATOR, 1.4], [EQUATOR, 1.6], [EQUATOR, 0.05]]);
    expect([...gather(tile, centres)]).toEqual([0, 1, 2]);
  });

  it('opens a gap between two clusters and keeps the order inside one', () => {
    const tile = tileOf([[EQUATOR, 1.2], [EQUATOR, 1.45], [EQUATOR, 1.55]]);
    gather(tile, centres);
    const [inner, edge, other] = [0, 1, 2].map((i) => phiOf(tile, i));
    expect(1 < inner && inner < edge).toBe(true);
    expect(other - edge).toBeGreaterThan(0.2); // it was 0.1
  });

  it('leaves a project at the centre alone', () => {
    const tile = tileOf([[EQUATOR, 2]]);
    gather(tile, centres);
    expect(phiOf(tile, 0)).toBeCloseTo(2, 3);
  });

  it('finds the same cluster as trying every centre', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      theta: Math.acos(1 - (2 * (i + 0.5)) / 60),
      phi: (i * 2.39996) % (2 * Math.PI),
    }));
    const points = Array.from({ length: 400 }, (_, i): [number, number] => [
      Math.acos(1 - (2 * (i + 0.5)) / 400),
      (i * 1.7) % (2 * Math.PI),
    ]);
    const unit = (theta: number, phi: number) => [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
    const expected = points.map(([t, p]) => {
      const u = unit(t, p);
      const dots = many.map((c) => unit(c.theta, c.phi).reduce((s, v, k) => s + v * u[k], 0));
      return dots.indexOf(Math.max(...dots));
    });
    expect([...gather(tileOf(points), prepareCentres(many))]).toEqual(expected);
  });
});

describe('prepareCentres', () => {
  it('keeps the nearest centre among those near each cell, for every point', () => {
    const random = seeded(5);
    const clusters = Array.from({ length: 60 }, () => ({ theta: Math.acos(2 * random() - 1), phi: 2 * Math.PI * random() }));
    const points = Array.from({ length: 3000 }, (): [number, number] => [Math.acos(2 * random() - 1), 2 * Math.PI * random()]);
    const unit = ({ theta, phi }: { theta: number; phi: number }) => [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
    const nearest = points.map(([theta, phi]) => {
      const p = unit({ theta, phi });
      const dots = clusters.map((c) => unit(c).reduce((sum, v, i) => sum + v * p[i]!, 0));
      return dots.indexOf(Math.max(...dots));
    });
    const found = [...gather(tileOf(points), prepareCentres(clusters))];
    // Angles are stored in steps, so a point on a border may go either way.
    expect(found.filter((c, i) => c !== nearest[i]).length).toBeLessThan(5);
  });
});
