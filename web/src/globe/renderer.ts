import * as THREE from 'three';

/**
 * Can this browser draw the map?
 *
 * three.js needs WebGL 2. Old phones and blocked drivers have WebGL 1 alone, or nothing.
 * Without this check they wait for ever on a map that never comes.
 */
export function hasWebGL2(): boolean {
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    // Small phones allow few contexts at a time, and the map needs one.
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return context !== null;
  } catch {
    return false;
  }
}

/** Makes the renderer. A driver can say yes to the question above and still refuse here: `onFail` hears of it. */
export function makeRenderer(options: THREE.WebGLRendererParameters, onFail: () => void): THREE.WebGLRenderer {
  try {
    return new THREE.WebGLRenderer(options);
  } catch (error) {
    onFail();
    throw error;
  }
}
