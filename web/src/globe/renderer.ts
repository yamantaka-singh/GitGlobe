import * as THREE from 'three';

import { listenForTrouble, type Trouble } from './trouble';

/** Makes the renderer. A browser can pass `findTrouble` and still refuse here: `onFail` hears of it. */
export function makeRenderer(
  options: THREE.WebGLRendererParameters & { canvas: HTMLCanvasElement | OffscreenCanvas },
  onFail: (trouble: Trouble) => void,
): THREE.WebGLRenderer {
  const trouble = listenForTrouble(options.canvas);
  try {
    const gl = new THREE.WebGLRenderer(options);
    // Asking a program whether it has faults makes the page wait until it is ready.
    gl.debug.checkShaderErrors = import.meta.env.DEV;
    return gl;
  } catch (error) {
    onFail(trouble());
    throw error;
  }
}
