import * as THREE from 'three';

/** Why there is no map: the browser has no WebGL 2, or it took WebGL away after the graphics stopped. */
export interface Trouble {
  cause: 'missing' | 'stopped';
  /** What the browser says about it. Often nothing. */
  reason: string;
}

/** Chrome: "Web page caused context loss and was blocked". */
const TAKEN_AWAY = /context loss|blocked/i;

/** Notes what the browser says when it refuses a context on `canvas`. The answer is ready once `getContext` returns. */
function listen(canvas: HTMLCanvasElement | OffscreenCanvas): () => Trouble {
  let reason = '';
  canvas.addEventListener('webglcontextcreationerror', (event) => {
    reason = (event as WebGLContextEvent).statusMessage;
  });
  return () => ({ cause: TAKEN_AWAY.test(reason) ? 'stopped' : 'missing', reason });
}

/**
 * What keeps this browser from drawing the map, or null.
 *
 * three.js needs WebGL 2. Without this check, a browser with WebGL 1 alone waits for ever
 * on a map that never comes.
 */
export function findTrouble(): Trouble | null {
  try {
    const canvas = document.createElement('canvas');
    const trouble = listen(canvas);
    const context = canvas.getContext('webgl2');
    if (!context) return trouble();
    // Small phones allow few contexts at a time, and the map needs one.
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  } catch {
    return { cause: 'missing', reason: '' };
  }
}

/** Makes the renderer. A browser can pass the check above and still refuse here: `onFail` hears of it. */
export function makeRenderer(
  options: THREE.WebGLRendererParameters & { canvas: HTMLCanvasElement | OffscreenCanvas },
  onFail: (trouble: Trouble) => void,
): THREE.WebGLRenderer {
  const trouble = listen(options.canvas);
  try {
    return new THREE.WebGLRenderer(options);
  } catch (error) {
    onFail(trouble());
    throw error;
  }
}
