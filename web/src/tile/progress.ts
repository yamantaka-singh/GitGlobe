import type { TileManifest } from './loader';

/**
 * How much of what the map needs to open has arrived, by bytes, for the loading screen.
 *
 * The manifest gives sizes for tiles only. Names are plain JSON with one short entry
 * per project, so their size follows the count.
 */
const NAME_BYTES = 26;

interface Load {
  readonly expected: number;
  readonly report: (share: number) => void;
  arrived: number;
}

let current: Load = { expected: 0, report: () => {}, arrived: 0 };

/** Starts a new count, for the bands up to `lastBand`, with their names or without. */
export function expectBytes(manifest: TileManifest, lastBand: number, withNames: boolean, onProgress: (share: number) => void): void {
  const expected = manifest.bands
    .filter((b) => b.band <= lastBand)
    .reduce((sum, b) => sum + b.bytes + (withNames && b.names ? b.count * NAME_BYTES : 0), 0);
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
