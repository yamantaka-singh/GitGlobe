import type { TileManifest } from './loader';

/**
 * How much of the map has arrived, by bytes, for the loading screen.
 *
 * The manifest gives sizes for tiles and the graph only. Names and scores are
 * plain JSON with one short entry per project, so their size follows the count.
 */
const NAME_BYTES = 26;
const META_BYTES = 19;

interface Load {
  readonly expected: number;
  readonly report: (share: number) => void;
  arrived: number;
}

let current: Load = { expected: 0, report: () => {}, arrived: 0 };

/** Starts a new count. A device draws the bands up to `maxBand`, and names them all. */
export function expectBytes(manifest: TileManifest, maxBand: number, onProgress: (share: number) => void): void {
  const expected = manifest.bands.reduce((sum, b) => {
    const names = b.names ? b.count * NAME_BYTES : 0;
    if (b.band > maxBand) return sum + names;
    return sum + names + b.bytes + (b.meta ? b.count * META_BYTES : 0);
  }, manifest.graph?.bytes ?? 0);
  current = { expected, report: onProgress, arrived: 0 };
}

/** Counts bytes for the load that is running now, and for no later one. */
export function byteCounter(): (delta: number) => void {
  const load = current;
  return (delta) => {
    if (load !== current) return;
    load.arrived += delta;
    // Sizes are partly estimates, so this stops short of claiming it is done.
    if (load.expected > 0) load.report(Math.min(0.99, load.arrived / load.expected));
  };
}
