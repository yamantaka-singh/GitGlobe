import { cellOf, nearbyOf, unitsOf } from '../tile/gather';

/**
 * Which land is where.
 *
 * A region is a set of clusters, and every spot belongs to the region of its
 * nearest cluster centre. That is how the pipeline divided the sphere, so the
 * lands match the projects standing on them. `terrain.ts` turns this rough map
 * into ground.
 */
export const PLATE_W = 384;
export const PLATE_H = 192;

/** Distance from a border, in radians, at which the ground counts as inland. */
const INLAND = 0.036;

export interface Plates {
  /** Region that owns each cell. */
  owner: Uint8Array;
  /** 0 on a border, 255 well inside a region. */
  inside: Uint8Array;
}

export function bakePlates(clusters: ReadonlyArray<{ domain: number; theta: number; phi: number }>): Plates {
  const owner = new Uint8Array(PLATE_W * PLATE_H);
  const inside = new Uint8Array(PLATE_W * PLATE_H).fill(255);
  const at = unitsOf(clusters);
  // A border counts up to this far, and it lies half-way between the nearest centre and the
  // nearest one of another region. Whatever is further away than that decides nothing.
  const nearby = nearbyOf(at, 2 * INLAND);
  const region = Uint8Array.from(clusters, (c) => c.domain);
  const regions = Math.max(0, ...region) + 1;
  const best = new Float32Array(regions);

  for (let y = 0; y < PLATE_H; y++) {
    const theta = ((y + 0.5) / PLATE_H) * Math.PI;
    const s = Math.sin(theta);
    const py = Math.cos(theta);
    for (let x = 0; x < PLATE_W; x++) {
      const phi = ((x + 0.5) / PLATE_W) * 2 * Math.PI;
      const px = s * Math.cos(phi);
      const pz = s * Math.sin(phi);

      // The nearest centre of every region, as a cosine: larger is nearer.
      best.fill(-1);
      const close = nearby[cellOf(theta, phi)]!;
      for (let i = 0; i < close.length; i++) {
        const c = close[i]!;
        const d = px * at[c * 3] + py * at[c * 3 + 1] + pz * at[c * 3 + 2];
        if (d > best[region[c]]) best[region[c]] = d;
      }
      let first = 0;
      let second = -1;
      for (let r = 1; r < regions; r++) {
        if (best[r] > best[first]) {
          second = first;
          first = r;
        } else if (second < 0 || best[r] > best[second]) {
          second = r;
        }
      }
      const cell = y * PLATE_W + x;
      owner[cell] = first;
      if (second < 0) continue;
      const border = (Math.acos(best[second]) - Math.acos(Math.min(1, best[first]))) / 2;
      const t = Math.min(1, border / INLAND);
      inside[cell] = Math.round(t * t * (3 - 2 * t) * 255);
    }
  }
  return { owner, inside };
}
