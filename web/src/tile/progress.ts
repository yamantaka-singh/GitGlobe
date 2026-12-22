import type { TileManifest } from './loader';

/**
 * How much of the map has arrived, by bytes, for the loading screen.
 *
 * The manifest gives sizes for tiles and the graph only. Names and scores are
 * plain JSON with one short entry per project, so their size follows the count.
 */
const NAME_BYTES = 21;
const META_BYTES = 19;

let expected = 0;
let arrived = 0;
let report: (share: number) => void = () => {};

export function expectBytes(manifest: TileManifest, onProgress: (share: number) => void) {
  arrived = 0;
  report = onProgress;
  expected = manifest.bands.reduce(
    (sum, b) => sum + b.bytes + (b.names ? b.count * NAME_BYTES : 0) + (b.meta ? b.count * META_BYTES : 0),
    manifest.graph?.bytes ?? 0,
  );
}

/** Reads a whole response, reporting its bytes as they come in. */
export async function readCounted(res: Response): Promise<ArrayBuffer> {
  if (!res.body) return res.arrayBuffer();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    length += value.length;
    arrived += value.length;
    // Sizes are partly estimates, so this stops short of claiming it is done.
    if (expected > 0) report(Math.min(0.99, arrived / expected));
  }
  const whole = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    whole.set(p, at);
    at += p.length;
  }
  return whole.buffer;
}

export async function readCountedJson<T>(res: Response): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await readCounted(res))) as T;
}
