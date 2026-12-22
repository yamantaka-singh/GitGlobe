import * as THREE from 'three';

import { listenForTrouble, type Trouble } from './trouble';

/** Makes the renderer. A browser can pass `findTrouble` and still refuse here: `onFail` hears of it. */
export function makeRenderer(
  options: THREE.WebGLRendererParameters & { canvas: HTMLCanvasElement | OffscreenCanvas },
  onFail: (trouble: Trouble) => void,
): THREE.WebGLRenderer {
  const trouble = listenForTrouble(options.canvas);
  try {
    return new THREE.WebGLRenderer(options);
  } catch (error) {
    onFail(trouble());
    throw error;
  }
}
