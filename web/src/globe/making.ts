import * as THREE from 'three';

import { whenFinished } from './finished';

/**
 * The work of the start: shader programs, the ground, the sky and the lights of the towns.
 *
 * On a phone it is seconds of work for the graphics chip, and the chip takes work in a queue.
 * With all of it in the queue nothing else gets through, not even the next page: whoever
 * refreshed a few times waited for the maps of all the pages before. So it goes out in bites,
 * each after the one before is done. A page that is left hands over nothing more.
 */
const jobs = new Set<Promise<void>>();

/** Starts a job of the start. `work` stops when `isGone` says so. Returns what stops it. */
export function make(work: (isGone: () => boolean) => Promise<void>): () => void {
  let isStopped = false;
  const job: Promise<void> = work(() => isStopped)
    .catch((error: unknown) => console.warn('A part of the planet could not be made.', error))
    .finally(() => jobs.delete(job));
  jobs.add(job);
  return () => {
    isStopped = true;
  };
}

/** Resolves when no job is left, also none that another one has started. */
export async function allMade(): Promise<void> {
  while (jobs.size > 0) await Promise.all(jobs);
}

/**
 * Has the shader programs of `scene` made in the background. Asked for one by one, as they are
 * needed, each stops the page until it is done: in Safari two and a half seconds in all.
 * `target`: where the scene will be drawn, because that is part of the program.
 */
export async function compiled(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null = null): Promise<void> {
  const before = gl.getRenderTarget();
  const beforeFace = gl.getActiveCubeFace();
  gl.setRenderTarget(target);
  const done = gl.compileAsync(scene, camera);
  gl.setRenderTarget(before, beforeFace);
  await done;
}

/** Milliseconds that one bite should keep the chip busy: about a picture, and at most two. */
const BITE_MS = 16;
const MOST_AT_ONCE = 64;

/** Hands `pieces` to the graphics chip, as many at a time as it does in a moment. */
export async function inBites(context: WebGL2RenderingContext, pieces: readonly (() => void)[], isGone: () => boolean): Promise<void> {
  let size = 1;
  for (let at = 0; at < pieces.length; ) {
    if (isGone() || context.isContextLost()) return;
    const from = performance.now();
    const bite = pieces.slice(at, at + size);
    for (const draw of bite) draw();
    at += bite.length;
    if (at >= pieces.length) return;
    await whenFinished(context);
    const took = performance.now() - from;
    if (took < BITE_MS) size = Math.min(MOST_AT_ONCE, size * 2);
    else if (took > 2 * BITE_MS) size = Math.max(1, size >> 1);
  }
}
