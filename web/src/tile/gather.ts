import type { Tile } from './format';

/**
 * Draws each cluster in toward its own centre, so that it stands apart.
 *
 * The pipeline divides the sphere into 400 neighbourhoods that touch on every
 * side, and spreads projects almost evenly over all of them. That is right for
 * "what is near what" and useless for seeing a group. Pulling every project part
 * of the way to its centre leaves open ground between neighbourhoods and keeps
 * each one, and everything in it, where it was relative to the others.
 *
 * It rewrites the tile's own angles, so dots, picking, lines, camera flights and
 * the borders of the lands all agree.
 */
export interface Centre {
  theta: number;
  phi: number;
}

/** How far out a project at the edge of its cluster ends up, as a share. */
const EDGE = 0.78;
/** Clusters differ by up to this much, up or down, so they do not form a grid. */
const UNEVEN = 0.2;
/** Above 1, the middle of a cluster is the most crowded part of it. */
const CROWDING = 1.75;
/** Neighbours used to judge how much room a cluster has. */
const NEIGHBOURS = 6;
/** Grid for finding the nearest centre without trying all of them. */
const COLS = 72;
const ROWS = 36;

export interface Centres {
  /** Unit vectors, three numbers each. */
  at: Float32Array;
  /** Angle from a centre to the edge of its cluster, roughly. */
  reach: Float32Array;
  /** For each grid cell, the centres that could be nearest to a point in it. */
  nearby: Uint16Array[];
}

const toUnit = (theta: number, phi: number): [number, number, number] => {
  const s = Math.sin(theta);
  return [s * Math.cos(phi), Math.cos(theta), s * Math.sin(phi)];
};

export function prepareCentres(clusters: readonly Centre[]): Centres {
  const n = clusters.length;
  const at = new Float32Array(n * 3);
  clusters.forEach((c, i) => at.set(toUnit(c.theta, c.phi), i * 3));
  const dotWith = (x: number, y: number, z: number, c: number) => x * at[c * 3] + y * at[c * 3 + 1] + z * at[c * 3 + 2];
  const angleOf = (dot: number) => Math.acos(Math.min(1, Math.max(-1, dot)));

  const reach = Float32Array.from(clusters, (_, i) => {
    const others = clusters
      .map((_, j) => (j === i ? Infinity : angleOf(dotWith(at[i * 3], at[i * 3 + 1], at[i * 3 + 2], j))))
      .sort((a, b) => a - b)
      .slice(0, NEIGHBOURS)
      .filter(Number.isFinite);
    return others.length ? others.reduce((a, b) => a + b, 0) / others.length / 2 : Math.PI;
  });

  // No point in a cell is further than this from the cell's middle.
  const slack = Math.hypot(Math.PI / ROWS, (2 * Math.PI) / COLS) / 2;
  const nearby: Uint16Array[] = [];
  const dots = new Float64Array(n);
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const p = toUnit(((row + 0.5) / ROWS) * Math.PI, ((col + 0.5) / COLS) * 2 * Math.PI);
      let most = -1;
      for (let c = 0; c < n; c++) {
        dots[c] = dotWith(p[0], p[1], p[2], c);
        if (dots[c] > most) most = dots[c];
      }
      // A larger angle has a smaller cosine. This is a million comparisons, so no angles in it.
      const least = Math.cos(Math.min(Math.PI, angleOf(most) + 2 * slack));
      const close: number[] = [];
      for (let c = 0; c < n; c++) if (dots[c] >= least) close.push(c);
      nearby.push(Uint16Array.from(close));
    }
  }
  return { at, reach, nearby };
}

/** Moves the tile's projects and returns the cluster of each. */
export function gather(tile: Tile, centres: Centres): Uint16Array {
  const cluster = new Uint16Array(tile.count);
  gatherPart(tile, centres, cluster, 0, tile.count);
  return cluster;
}

/** The same for the projects from `from` up to `to` only, so that a large tile can be done in steps. */
export function gatherPart(tile: Tile, { at, reach, nearby }: Centres, cluster: Uint16Array, from: number, to: number): void {
  if (reach.length === 0) return;

  for (let i = from; i < Math.min(to, tile.count); i++) {
    const theta = (tile.thetaQ[i] / 32767) * Math.PI;
    const phi = (tile.phiQ[i] / 65535) * 2 * Math.PI;
    const [x, y, z] = toUnit(theta, phi);

    const row = Math.min(ROWS - 1, Math.floor((theta / Math.PI) * ROWS));
    const col = Math.min(COLS - 1, Math.floor((phi / (2 * Math.PI)) * COLS));
    let best = 0;
    let dot = -2;
    for (const c of nearby[row * COLS + col]) {
      const d = x * at[c * 3] + y * at[c * 3 + 1] + z * at[c * 3 + 2];
      if (d > dot) {
        dot = d;
        best = c;
      }
    }
    cluster[i] = best;

    const angle = Math.acos(Math.min(1, dot));
    if (angle < 1e-5) continue;
    const share = angle / reach[best];
    // Any fixed number per cluster will do, as long as neighbours get different ones.
    const spread = EDGE + UNEVEN * Math.sin(best * 2.399);
    const moved = angle * spread * Math.min(1, share) ** (CROWDING - 1);
    // Along the great circle from the centre to the project.
    const a = Math.sin(angle - moved) / Math.sin(angle);
    const b = Math.sin(moved) / Math.sin(angle);
    const nx = a * at[best * 3] + b * x;
    const ny = a * at[best * 3 + 1] + b * y;
    const nz = a * at[best * 3 + 2] + b * z;
    const turn = Math.atan2(nz, nx);
    tile.thetaQ[i] = Math.round((Math.acos(Math.min(1, Math.max(-1, ny))) / Math.PI) * 32767);
    tile.phiQ[i] = Math.round(((turn < 0 ? turn + 2 * Math.PI : turn) / (2 * Math.PI)) * 65535);
  }
}
