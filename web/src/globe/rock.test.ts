import { describe, expect, it } from 'vitest';

import {
  buildBeltLayout,
  buildRockGeometry,
  ROCK_ARCHETYPES,
} from './rock';

describe('procedural rock archetypes', () => {
  it('defines five distinct named rock archetypes', () => {
    expect(ROCK_ARCHETYPES).toHaveLength(5);
    const names = new Set(ROCK_ARCHETYPES.map((a) => a.name));
    expect(names.size).toBe(5);
  });

  it('builds finite watertight geometry with unit outward normals and bounded cavity/ridge attributes', () => {
    for (let i = 0; i < ROCK_ARCHETYPES.length; i++) {
      const geo = buildRockGeometry(i, 2);
      const pos = geo.getAttribute('position');
      const norm = geo.getAttribute('normal');
      const cavity = geo.getAttribute('aCavity');
      const ridge = geo.getAttribute('aRidge');

      expect(pos.count).toBeGreaterThan(0);
      expect(pos.count % 3).toBe(0);
      expect(norm.count).toBe(pos.count);
      expect(cavity.count).toBe(pos.count);
      expect(ridge.count).toBe(pos.count);

      let minR = Infinity;
      let maxR = 0;
      let outwardCount = 0;

      for (let v = 0; v < pos.count; v++) {
        const x = pos.getX(v);
        const y = pos.getY(v);
        const z = pos.getZ(v);
        const r = Math.hypot(x, y, z);
        expect(Number.isFinite(r)).toBe(true);
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;

        const nx = norm.getX(v);
        const ny = norm.getY(v);
        const nz = norm.getZ(v);
        const nLen = Math.hypot(nx, ny, nz);
        expect(Number.isFinite(nLen)).toBe(true);
        expect(nLen).toBeGreaterThan(0.99);
        expect(nLen).toBeLessThan(1.01);

        if (x * nx + y * ny + z * nz > 0) outwardCount++;

        const c = cavity.getX(v);
        const g = ridge.getX(v);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThanOrEqual(1);
      }

      // Solid non-collapsed chunk with clear relief (not a uniform sphere).
      expect(minR).toBeGreaterThan(0.2);
      expect(maxR / minR).toBeGreaterThan(1.35);
      // Vast majority of normals face outward from the rock centre.
      expect(outwardCount / pos.count).toBeGreaterThan(0.95);

      // Verify watertight manifold edges and outward CCW triangle winding.
      const key = (idx: number) =>
        `${Math.round(pos.getX(idx) * 1e4)},${Math.round(pos.getY(idx) * 1e4)},${Math.round(pos.getZ(idx) * 1e4)}`;
      const directedEdges = new Set<string>();
      for (let t = 0; t < pos.count; t += 3) {
        const ax = pos.getX(t);
        const ay = pos.getY(t);
        const az = pos.getZ(t);
        const e1x = pos.getX(t + 1) - ax;
        const e1y = pos.getY(t + 1) - ay;
        const e1z = pos.getZ(t + 1) - az;
        const e2x = pos.getX(t + 2) - ax;
        const e2y = pos.getY(t + 2) - ay;
        const e2z = pos.getZ(t + 2) - az;
        const fnx = e1y * e2z - e1z * e2y;
        const fny = e1z * e2x - e1x * e2z;
        const fnz = e1x * e2y - e1y * e2x;
        const cx = (ax + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
        const cy = (ay + pos.getY(t + 1) + pos.getY(t + 2)) / 3;
        const cz = (az + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
        expect(fnx * cx + fny * cy + fnz * cz).toBeGreaterThan(0);

        const k0 = key(t);
        const k1 = key(t + 1);
        const k2 = key(t + 2);
        for (const [u, w] of [
          [k0, k1],
          [k1, k2],
          [k2, k0],
        ]) {
          const edge = `${u}->${w}`;
          expect(directedEdges.has(edge)).toBe(false);
          directedEdges.add(edge);
        }
      }
      for (const edge of directedEdges) {
        const [u, w] = edge.split('->');
        expect(directedEdges.has(`${w}->${u}`)).toBe(true);
      }

      geo.dispose();
    }
  });

  it('produces genuinely distinct silhouettes across archetypes', () => {
    const signatures = ROCK_ARCHETYPES.map((_, i) => {
      const geo = buildRockGeometry(i, 2);
      const pos = geo.getAttribute('position');
      let sum = 0;
      let sumAbsX = 0;
      let sumAbsY = 0;
      let sumAbsZ = 0;
      for (let v = 0; v < pos.count; v++) {
        sum += Math.hypot(pos.getX(v), pos.getY(v), pos.getZ(v));
        sumAbsX += Math.abs(pos.getX(v));
        sumAbsY += Math.abs(pos.getY(v));
        sumAbsZ += Math.abs(pos.getZ(v));
      }
      geo.dispose();
      return [sum / pos.count, sumAbsX / sum, sumAbsY / sum, sumAbsZ / sum];
    });

    for (let i = 0; i < signatures.length; i++) {
      for (let j = i + 1; j < signatures.length; j++) {
        const diff =
          Math.abs(signatures[i][0] - signatures[j][0]) +
          Math.abs(signatures[i][1] - signatures[j][1]) +
          Math.abs(signatures[i][2] - signatures[j][2]) +
          Math.abs(signatures[i][3] - signatures[j][3]);
        expect(diff).toBeGreaterThan(0.03);
      }
    }
  });

  it('is deterministic for the same archetype and detail', () => {
    const a = buildRockGeometry(1, 2);
    const b = buildRockGeometry(1, 2);
    expect(Array.from(a.getAttribute('position').array)).toEqual(Array.from(b.getAttribute('position').array));
    expect(Array.from(a.getAttribute('aCavity').array)).toEqual(Array.from(b.getAttribute('aCavity').array));
    expect(Array.from(a.getAttribute('aRidge').array)).toEqual(Array.from(b.getAttribute('aRidge').array));
    a.dispose();
    b.dispose();
  });

  it('throws on an invalid archetype index instead of silently returning another shape', () => {
    expect(() => buildRockGeometry(-1, 2)).toThrow(RangeError);
    expect(() => buildRockGeometry(ROCK_ARCHETYPES.length, 2)).toThrow(RangeError);
    expect(() => buildRockGeometry(1.5, 2)).toThrow(RangeError);
    expect(() => buildRockGeometry(Number.NaN, 2)).toThrow(RangeError);
  });

  it('bakes both elevated ridges and sunken cavities onto every archetype', () => {
    for (let i = 0; i < ROCK_ARCHETYPES.length; i++) {
      const geo = buildRockGeometry(i, 2);
      const cavity = geo.getAttribute('aCavity');
      const ridge = geo.getAttribute('aRidge');
      let maxCavity = 0;
      let maxRidge = 0;
      for (let v = 0; v < cavity.count; v++) {
        if (cavity.getX(v) > maxCavity) maxCavity = cavity.getX(v);
        if (ridge.getX(v) > maxRidge) maxRidge = ridge.getX(v);
      }
      expect(maxCavity).toBeGreaterThan(0.25);
      expect(maxRidge).toBeGreaterThan(0.25);
      geo.dispose();
    }
  });
});

describe('debris belt layout', () => {
  it('keeps every rock strictly within the orbital belt, distributes across all archetypes, and varies sizes with a power law', () => {
    const inner = 1.24;
    const outer = 1.95;
    const layout = buildBeltLayout({
      count: 170,
      seed: 23,
      inner,
      outer,
      archetypeCount: ROCK_ARCHETYPES.length,
    });

    expect(layout).toHaveLength(ROCK_ARCHETYPES.length);
    let total = 0;
    const sizes: number[] = [];

    for (const bucket of layout) {
      expect(bucket.count).toBeGreaterThan(0);
      total += bucket.count;
      expect(bucket.matrices.length).toBe(bucket.count * 16);
      expect(bucket.tints.length).toBe(bucket.count * 4);
      expect(bucket.spins.length).toBe(bucket.count * 4);

      for (let i = 0; i < bucket.count; i++) {
        const mOff = i * 16;
        const x = bucket.matrices[mOff + 12];
        const y = bucket.matrices[mOff + 13];
        const z = bucket.matrices[mOff + 14];
        const planarR = Math.hypot(x, z);
        expect(planarR).toBeGreaterThanOrEqual(inner);
        expect(planarR).toBeLessThanOrEqual(outer);
        // Also clear the planet sphere + atmosphere in 3D.
        expect(Math.hypot(x, y, z)).toBeGreaterThanOrEqual(inner);

        const sx = Math.hypot(bucket.matrices[mOff], bucket.matrices[mOff + 1], bucket.matrices[mOff + 2]);
        const sy = Math.hypot(bucket.matrices[mOff + 4], bucket.matrices[mOff + 5], bucket.matrices[mOff + 6]);
        const sz = Math.hypot(bucket.matrices[mOff + 8], bucket.matrices[mOff + 9], bucket.matrices[mOff + 10]);
        sizes.push((sx + sy + sz) / 3);

        const tOff = i * 4;
        for (let c = 0; c < 3; c++) {
          const ch = bucket.tints[tOff + c];
          expect(ch).toBeGreaterThan(0.05);
          expect(ch).toBeLessThan(0.5);
        }
        // Per-rock texture seed in w component.
        expect(bucket.tints[tOff + 3]).toBeGreaterThanOrEqual(0);
        expect(bucket.tints[tOff + 3]).toBeLessThan(100);

        const sOff = i * 4;
        const axisLen = Math.hypot(bucket.spins[sOff], bucket.spins[sOff + 1], bucket.spins[sOff + 2]);
        expect(axisLen).toBeGreaterThan(0.99);
        expect(axisLen).toBeLessThan(1.01);
        const speed = Math.abs(bucket.spins[sOff + 3]);
        expect(speed).toBeGreaterThan(0.005);
        expect(speed).toBeLessThan(0.25);
      }
    }

    expect(total).toBe(170);
    sizes.sort((a, b) => a - b);
    const median = sizes[Math.floor(sizes.length / 2)];
    const max = sizes[sizes.length - 1];
    expect(max).toBeGreaterThan(median * 3);
  });

  it('is deterministic for the same seed and count', () => {
    const a = buildBeltLayout({ count: 96, seed: 23, inner: 1.24, outer: 1.95, archetypeCount: 5 });
    const b = buildBeltLayout({ count: 96, seed: 23, inner: 1.24, outer: 1.95, archetypeCount: 5 });
    expect(a.reduce((sum, x) => sum + x.count, 0)).toBe(96);
    for (let i = 0; i < a.length; i++) {
      expect(a[i].count).toBe(b[i].count);
      expect(Array.from(a[i].matrices)).toEqual(Array.from(b[i].matrices));
      expect(Array.from(a[i].tints)).toEqual(Array.from(b[i].tints));
      expect(Array.from(a[i].spins)).toEqual(Array.from(b[i].spins));
    }
  });
});
