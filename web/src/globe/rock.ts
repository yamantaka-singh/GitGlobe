import * as THREE from 'three';

import { seeded } from './seeded';

export interface RockArchetype {
  readonly name: string;
  readonly seed: number;
  readonly axisScale: readonly [number, number, number];
  readonly cleavageCount: number;
  readonly cleavageMin: number;
  readonly cleavageMax: number;
  readonly bevel: number;
  readonly ridgeAmp: number;
  readonly noiseAmp: number;
  readonly noiseFreq: number;
  readonly craterCount: number;
  readonly craterMinR: number;
  readonly craterMaxR: number;
  readonly craterDepth: number;
  /** 'top' gives a Bennu/Ryugu equatorial ridge; 'bilobe' pinches an Itokawa-style neck. */
  readonly profile: 'plain' | 'top' | 'bilobe';
}

/**
 * Five small-body archetypes informed by Bennu, Ryugu, Itokawa, Phobos, and
 * angular fractured basalt ejecta from the broken planet.
 */
export const ROCK_ARCHETYPES: readonly RockArchetype[] = [
  {
    name: 'slab',
    seed: 101,
    axisScale: [1.26, 0.52, 0.94],
    cleavageCount: 9,
    cleavageMin: 0.72,
    cleavageMax: 1.06,
    bevel: 0.055,
    ridgeAmp: 0.14,
    noiseAmp: 0.11,
    noiseFreq: 2.3,
    craterCount: 2,
    craterMinR: 0.2,
    craterMaxR: 0.34,
    craterDepth: 0.14,
    profile: 'plain',
  },
  {
    name: 'top',
    seed: 207,
    axisScale: [1.06, 0.84, 1.04],
    cleavageCount: 7,
    cleavageMin: 0.76,
    cleavageMax: 1.12,
    bevel: 0.07,
    ridgeAmp: 0.16,
    noiseAmp: 0.12,
    noiseFreq: 2.7,
    craterCount: 4,
    craterMinR: 0.2,
    craterMaxR: 0.36,
    craterDepth: 0.16,
    profile: 'top',
  },
  {
    name: 'bilobe',
    seed: 313,
    axisScale: [1.38, 0.74, 0.78],
    cleavageCount: 6,
    cleavageMin: 0.78,
    cleavageMax: 1.15,
    bevel: 0.075,
    ridgeAmp: 0.13,
    noiseAmp: 0.11,
    noiseFreq: 2.5,
    craterCount: 3,
    craterMinR: 0.18,
    craterMaxR: 0.32,
    craterDepth: 0.14,
    profile: 'bilobe',
  },
  {
    name: 'monolith',
    seed: 419,
    axisScale: [0.96, 1.12, 0.82],
    cleavageCount: 10,
    cleavageMin: 0.68,
    cleavageMax: 1.04,
    bevel: 0.042,
    ridgeAmp: 0.18,
    noiseAmp: 0.09,
    noiseFreq: 3.1,
    craterCount: 2,
    craterMinR: 0.22,
    craterMaxR: 0.38,
    craterDepth: 0.15,
    profile: 'plain',
  },
  {
    name: 'boulder',
    seed: 523,
    axisScale: [1.08, 0.88, 0.96],
    cleavageCount: 5,
    cleavageMin: 0.82,
    cleavageMax: 1.16,
    bevel: 0.085,
    ridgeAmp: 0.11,
    noiseAmp: 0.12,
    noiseFreq: 2.6,
    craterCount: 6,
    craterMinR: 0.22,
    craterMaxR: 0.48,
    craterDepth: 0.22,
    profile: 'plain',
  },
];

interface Plane {
  nx: number;
  ny: number;
  nz: number;
  dist: number;
}

interface Crater {
  x: number;
  y: number;
  z: number;
  radius: number;
  depth: number;
}

interface Sample {
  r: number;
  craterDepth: number;
  edge: number;
}

const MIN_RADIUS = 0.26;
const NORMAL_EPS = 0.018;
const CURVATURE_EPS = 0.07;

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;
  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return nxy0 + (nxy1 - nxy0) * uz;
}

/** Rotated 4-octave fBm returning smooth value and ridged multifractal components. */
function rockNoise(x: number, y: number, z: number, seed: number): readonly [number, number] {
  let px = x;
  let py = y;
  let pz = z;
  let fbm = 0;
  let ridge = 0;
  let amp = 0.5;
  for (let i = 0; i < 4; i++) {
    const n = smoothNoise3(px, py, pz, seed + i * 31);
    fbm += (n * 2 - 1) * amp;
    const c = 1 - Math.abs(n * 2 - 1);
    ridge += c * c * amp;
    // Rotate between octaves so the axis-aligned noise lattice never shows.
    const nx = (0.8 * py + 0.6 * pz) * 2.07 + 3.1;
    const ny = (-0.8 * px + 0.36 * py - 0.48 * pz) * 2.07 + 5.7;
    const nz = (-0.6 * px - 0.48 * py + 0.64 * pz) * 2.07 + 1.9;
    px = nx;
    py = ny;
    pz = nz;
    amp *= 0.52;
  }
  return [fbm, ridge];
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function randomUnit(random: () => number): [number, number, number] {
  const u = random() * 2 - 1;
  const phi = random() * Math.PI * 2;
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  return [s * Math.cos(phi), u, s * Math.sin(phi)];
}

function makeSampler(spec: RockArchetype) {
  const random = seeded(spec.seed);
  const planes: Plane[] = [];
  for (let i = 0; i < spec.cleavageCount; i++) {
    const [nx, ny, nz] = randomUnit(random);
    planes.push({
      nx,
      ny,
      nz,
      dist: spec.cleavageMin + (spec.cleavageMax - spec.cleavageMin) * random(),
    });
  }

  const craters: Crater[] = [];
  for (let i = 0; i < spec.craterCount; i++) {
    const [x, y, z] = randomUnit(random);
    const radius = spec.craterMinR + (spec.craterMaxR - spec.craterMinR) * random();
    craters.push({
      x,
      y,
      z,
      radius,
      depth: spec.craterDepth * (0.75 + 0.5 * random()),
    });
  }

  const sample = (dx: number, dy: number, dz: number): Sample => {
    let r = 1.0;

    if (spec.profile === 'top') {
      // Bennu/Ryugu spinning-top equatorial bulge with slightly flattened poles.
      const ay = Math.abs(dy);
      r *= 1.0 + 0.18 * Math.pow(Math.max(0, 1 - ay), 2.1) - 0.19 * dy * dy;
    } else if (spec.profile === 'bilobe') {
      // Itokawa-style asymmetric contact-binary neck pinch.
      const neck = Math.exp(-Math.pow((dx - 0.08) / 0.24, 2));
      r *= 1.0 - 0.34 * neck;
    }

    const [fbm, ridge] = rockNoise(dx * spec.noiseFreq, dy * spec.noiseFreq, dz * spec.noiseFreq, spec.seed);
    r += fbm * spec.noiseAmp + (ridge - 0.5) * spec.ridgeAmp;

    // Planar cleavage slicing produces authentic fractured basalt/megaboulder facets.
    let edge = 0;
    for (let i = 0; i < planes.length; i++) {
      const p = planes[i];
      const ndot = dx * p.nx + dy * p.ny + dz * p.nz;
      if (ndot <= 0.18) continue;
      const planeR = p.dist / ndot;
      const prox = 1 - Math.min(1, Math.abs(r - planeR) / (spec.bevel * 1.4));
      if (prox > edge) edge = prox;
      r = smin(r, planeR, spec.bevel);
    }

    // Shallow raised-rim impact scars (no smooth lunar bowls).
    let craterDepth = 0;
    for (let i = 0; i < craters.length; i++) {
      const c = craters[i];
      const ang = Math.acos(Math.max(-1, Math.min(1, dx * c.x + dy * c.y + dz * c.z)));
      const d = ang / c.radius;
      if (d >= 1.48) continue;
      const bowl = smoothstep(0.95, 0.25, d) * c.depth;
      const rim = smoothstep(1.45, 1.0, d) * smoothstep(0.68, 1.0, d) * c.depth * 0.42;
      r += rim - bowl;
      const floor = smoothstep(0.92, 0.3, d);
      if (floor > craterDepth) craterDepth = floor;
    }

    return { r: Math.max(MIN_RADIUS, r), craterDepth, edge };
  };

  return sample;
}

function tangentBasis(dx: number, dy: number, dz: number): [number, number, number, number, number, number] {
  // Choose a reference axis well away from d so the cross product stays stable.
  const rx = Math.abs(dy) < 0.85 ? 0 : 1;
  const ry = Math.abs(dy) < 0.85 ? 1 : 0;
  let t1x = ry * dz;
  let t1y = -rx * dz;
  let t1z = rx * dy - ry * dx;
  const l1 = Math.hypot(t1x, t1y, t1z) || 1;
  t1x /= l1;
  t1y /= l1;
  t1z /= l1;
  // t2 = d x t1 ensures t1 x t2 = +d (outward normal).
  const t2x = dy * t1z - dz * t1y;
  const t2y = dz * t1x - dx * t1z;
  const t2z = dx * t1y - dy * t1x;
  return [t1x, t1y, t1z, t2x, t2y, t2z];
}

function stepDir(
  dx: number,
  dy: number,
  dz: number,
  tx: number,
  ty: number,
  tz: number,
  eps: number,
): [number, number, number] {
  const x = dx + tx * eps;
  const y = dy + ty * eps;
  const z = dz + tz * eps;
  const inv = 1 / (Math.hypot(x, y, z) || 1);
  return [x * inv, y * inv, z * inv];
}

/**
 * Builds one fractured rock archetype with analytical tangent normals and
 * baked curvature attributes (`aCavity`, `aRidge`) for AO and dust settling.
 */
export function buildRockGeometry(archetypeIndex: number, detail: number): THREE.BufferGeometry {
  if (!Number.isInteger(archetypeIndex) || archetypeIndex < 0 || archetypeIndex >= ROCK_ARCHETYPES.length) {
    throw new RangeError(`Invalid rock archetype index: ${archetypeIndex}`);
  }
  const spec = ROCK_ARCHETYPES[archetypeIndex];
  const [sx, sy, sz] = spec.axisScale;
  const sample = makeSampler(spec);
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.getAttribute('position');
  const count = pos.count;

  const normals = new Float32Array(count * 3);
  const cavity = new Float32Array(count);
  const ridge = new Float32Array(count);

  const pointAt = (ux: number, uy: number, uz: number, r: number): [number, number, number] => [
    ux * r * sx,
    uy * r * sy,
    uz * r * sz,
  ];

  for (let i = 0; i < count; i++) {
    const rawX = pos.getX(i);
    const rawY = pos.getY(i);
    const rawZ = pos.getZ(i);
    const inv = 1 / (Math.hypot(rawX, rawY, rawZ) || 1);
    const dx = rawX * inv;
    const dy = rawY * inv;
    const dz = rawZ * inv;

    const s0 = sample(dx, dy, dz);
    const [p0x, p0y, p0z] = pointAt(dx, dy, dz, s0.r);
    pos.setXYZ(i, p0x, p0y, p0z);

    const [t1x, t1y, t1z, t2x, t2y, t2z] = tangentBasis(dx, dy, dz);
    const [d1x, d1y, d1z] = stepDir(dx, dy, dz, t1x, t1y, t1z, NORMAL_EPS);
    const [d2x, d2y, d2z] = stepDir(dx, dy, dz, t2x, t2y, t2z, NORMAL_EPS);
    const [p1x, p1y, p1z] = pointAt(d1x, d1y, d1z, sample(d1x, d1y, d1z).r);
    const [p2x, p2y, p2z] = pointAt(d2x, d2y, d2z, sample(d2x, d2y, d2z).r);

    const e1x = p1x - p0x;
    const e1y = p1y - p0y;
    const e1z = p1z - p0z;
    const e2x = p2x - p0x;
    const e2y = p2y - p0y;
    const e2z = p2z - p0z;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-6) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      if (nx * p0x + ny * p0y + nz * p0z < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
    } else {
      nx = dx;
      ny = dy;
      nz = dz;
    }
    normals[i * 3] = nx;
    normals[i * 3 + 1] = ny;
    normals[i * 3 + 2] = nz;

    // 4-tap local Laplacian curvature separates sunken crevices from sharp ridges.
    const [c1x, c1y, c1z] = stepDir(dx, dy, dz, t1x, t1y, t1z, CURVATURE_EPS);
    const [c2x, c2y, c2z] = stepDir(dx, dy, dz, -t1x, -t1y, -t1z, CURVATURE_EPS);
    const [c3x, c3y, c3z] = stepDir(dx, dy, dz, t2x, t2y, t2z, CURVATURE_EPS);
    const [c4x, c4y, c4z] = stepDir(dx, dy, dz, -t2x, -t2y, -t2z, CURVATURE_EPS);
    const avgR =
      (sample(c1x, c1y, c1z).r +
        sample(c2x, c2y, c2z).r +
        sample(c3x, c3y, c3z).r +
        sample(c4x, c4y, c4z).r) *
      0.25;
    const lap = avgR - s0.r;

    cavity[i] = Math.max(0, Math.min(1, s0.craterDepth * 0.72 + Math.max(0, lap) * 18.0));
    ridge[i] = Math.max(0, Math.min(1, Math.max(0, -lap) * 16.0 + s0.edge * 0.35));
  }

  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aCavity', new THREE.BufferAttribute(cavity, 1));
  geo.setAttribute('aRidge', new THREE.BufferAttribute(ridge, 1));
  geo.computeBoundingSphere();
  return geo;
}

export interface BeltOptions {
  count: number;
  seed: number;
  inner: number;
  outer: number;
  archetypeCount: number;
  minSize?: number;
  maxSize?: number;
}

export interface BeltBucket {
  count: number;
  matrices: Float32Array;
  tints: Float32Array;
  spins: Float32Array;
}

function pickRockTint(random: () => number): [number, number, number] {
  const kind = random();
  if (kind < 0.42) {
    // Carbonaceous dark basalt (Bennu / Ryugu).
    const v = 0.14 + random() * 0.08;
    return [v * (0.98 + random() * 0.08), v * (0.95 + random() * 0.06), v * (0.92 + random() * 0.08)];
  }
  if (kind < 0.7) {
    // S-type dusty silicate grey-brown (Itokawa).
    const v = 0.25 + random() * 0.11;
    return [v * (1.03 + random() * 0.07), v * (0.94 + random() * 0.05), v * (0.8 + random() * 0.07)];
  }
  if (kind < 0.88) {
    // Cool weathered slate / iron ejecta.
    const v = 0.19 + random() * 0.09;
    return [v * (0.88 + random() * 0.06), v * (0.96 + random() * 0.06), v * (1.06 + random() * 0.08)];
  }
  // Scorched rust / umber crust fragment from the broken lands.
  const v = 0.24 + random() * 0.11;
  return [v * (1.16 + random() * 0.08), v * (0.76 + random() * 0.06), v * (0.58 + random() * 0.06)];
}

/**
 * Generates clumped orbital debris split across rock archetypes, with a
 * power-law size spread, geological albedo variation, and independent spin axes.
 */
export function buildBeltLayout({
  count,
  seed,
  inner,
  outer,
  archetypeCount,
  minSize = 0.0045,
  maxSize = 0.036,
}: BeltOptions): BeltBucket[] {
  const random = seeded(seed);
  const lists = Array.from({ length: archetypeCount }, () => ({
    matrices: [] as number[],
    tints: [] as number[],
    spins: [] as number[],
  }));

  const at = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  const matrix = new THREE.Matrix4();

  for (let i = 0; i < count; i++) {
    // Guarantee every archetype gets represented before random weighting kicks in.
    const idx = i < archetypeCount ? i : Math.floor(random() * archetypeCount);
    const bucket = lists[idx];

    // Bunched as if ejected from a few impacts rather than a uniform ring.
    const clump = Math.floor(random() * 5) * 1.31;
    const angle = clump + (random() + random() - 1) * 0.78;
    const r = inner + (outer - inner) * random();
    const y = (random() + random() - 1) * 0.16;
    at.set(r * Math.cos(angle), y, r * Math.sin(angle));

    euler.set(random() * Math.PI * 2, random() * Math.PI * 2, random() * Math.PI * 2);
    turn.setFromEuler(euler);

    // Power-law distribution: many small fragments, a few unmistakable hero boulders.
    const sizeMix = Math.pow(random(), 4.2);
    const base = minSize + (maxSize - minSize) * sizeMix;
    scale.set(
      base * (0.82 + 0.36 * random()),
      base * (0.82 + 0.34 * random()),
      base * (0.82 + 0.38 * random()),
    );
    matrix.compose(at, turn, scale);
    for (let m = 0; m < 16; m++) bucket.matrices.push(matrix.elements[m]);

    const [tr, tg, tb] = pickRockTint(random);
    bucket.tints.push(tr, tg, tb, random() * 97.0);

    const [ax, ay, az] = randomUnit(random);
    const sign = random() < 0.5 ? -1 : 1;
    // Larger slabs tumble more slowly than small chipped fragments.
    const speed = sign * (0.018 + 0.11 * (1 - Math.pow(sizeMix, 0.45))) * (0.7 + 0.6 * random());
    bucket.spins.push(ax, ay, az, speed);
  }

  return lists.map((list) => ({
    count: list.tints.length / 4,
    matrices: new Float32Array(list.matrices),
    tints: new Float32Array(list.tints),
    spins: new Float32Array(list.spins),
  }));
}
