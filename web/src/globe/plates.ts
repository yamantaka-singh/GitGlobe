import type { Tile } from '../tile/format';

/**
 * Which land is where, measured once from the projects themselves.
 *
 * Every cell of a small longitude/latitude grid goes to the region with the most
 * projects around it, so the lands always match the dots standing on them.
 * `terrain.ts` turns this rough map into ground.
 */
export const PLATE_W = 512;
export const PLATE_H = 256;

const CELLS = PLATE_W * PLATE_H;
/** Blur radius in rows. Sets how far a border reaches in: about 2 degrees. */
const SOFT = 2;
const BLUR_PASSES = 3;

export interface Plates {
  /** Region that owns each cell. */
  owner: Uint8Array;
  /** 0 on a border, 255 well inside a region. */
  inside: Uint8Array;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** One box-blur pass along longitude. Rows near a pole are short, so they blur
    over more cells to cover the same ground. */
function blurRows(src: Float32Array, dst: Float32Array) {
  for (let y = 0; y < PLATE_H; y++) {
    const ground = Math.sin(((y + 0.5) / PLATE_H) * Math.PI);
    const r = Math.min(PLATE_W / 2 - 1, Math.round(SOFT / ground));
    const row = y * PLATE_W;
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += src[row + ((x + PLATE_W) % PLATE_W)];
    for (let x = 0; x < PLATE_W; x++) {
      dst[row + x] = sum / (2 * r + 1);
      sum += src[row + ((x + r + 1) % PLATE_W)] - src[row + ((x - r + PLATE_W) % PLATE_W)];
    }
  }
}

function blurColumns(src: Float32Array, dst: Float32Array) {
  const at = (x: number, y: number) => src[Math.min(PLATE_H - 1, Math.max(0, y)) * PLATE_W + x];
  for (let x = 0; x < PLATE_W; x++) {
    let sum = 0;
    for (let y = -SOFT; y <= SOFT; y++) sum += at(x, y);
    for (let y = 0; y < PLATE_H; y++) {
      dst[y * PLATE_W + x] = sum / (2 * SOFT + 1);
      sum += at(x, y + SOFT + 1) - at(x, y - SOFT);
    }
  }
}

export function bakePlates(tiles: readonly Tile[], regions: number): Plates {
  const best = new Float32Array(CELLS);
  const second = new Float32Array(CELLS);
  const owner = new Uint8Array(CELLS);

  for (let region = 0; region < regions; region++) {
    const grid = new Float32Array(CELLS);
    const spare = new Float32Array(CELLS);
    for (const t of tiles) {
      for (let i = 0; i < t.count; i++) {
        if (t.domain[i] !== region) continue;
        const x = Math.min(PLATE_W - 1, Math.floor((t.phiQ[i] / 65536) * PLATE_W));
        const y = Math.min(PLATE_H - 1, Math.floor((t.thetaQ[i] / 32768) * PLATE_H));
        // Cells shrink toward the poles, so a project there counts for more.
        grid[y * PLATE_W + x] += 1 / Math.sin(((y + 0.5) / PLATE_H) * Math.PI);
      }
    }
    for (let p = 0; p < BLUR_PASSES; p++) {
      blurRows(grid, spare);
      blurColumns(spare, grid);
    }
    for (let c = 0; c < CELLS; c++) {
      if (grid[c] > best[c]) {
        second[c] = best[c];
        best[c] = grid[c];
        owner[c] = region;
      } else if (grid[c] > second[c]) {
        second[c] = grid[c];
      }
    }
  }

  const inside = new Uint8Array(CELLS);
  for (let c = 0; c < CELLS; c++) {
    const total = best[c] + second[c];
    inside[c] = total > 0 ? Math.round(smoothstep(0.02, 0.8, (best[c] - second[c]) / total) * 255) : 0;
  }
  return { owner, inside };
}
