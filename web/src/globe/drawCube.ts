import * as THREE from 'three';

/** Texels along the side of one piece. */
const PIECE = 256;

/**
 * Draws `scene` into the six faces of a cube map, a piece at a time.
 *
 * `CubeCamera.update` gives the graphics chip all six faces in one lump. The galaxy and
 * the ground are so much work that a phone's driver can take the lump for a hang and stop
 * the page's graphics. Each piece is handed over on its own, so that none takes long.
 * The picture is the same.
 */
export function drawCube(gl: THREE.WebGLRenderer, target: THREE.WebGLCubeRenderTarget, scene: THREE.Scene, piece = PIECE): void {
  const cube = new THREE.CubeCamera(0.1, 10, target);
  cube.coordinateSystem = gl.coordinateSystem;
  cube.updateCoordinateSystem();
  const faces = cube.children as THREE.PerspectiveCamera[];

  const size = target.width;
  const { generateMipmaps } = target.texture;
  const before = gl.getRenderTarget();
  const beforeFace = gl.getActiveCubeFace();

  target.texture.generateMipmaps = false;
  target.scissorTest = true;
  faces.forEach((camera, face) => {
    for (let y = 0; y < size; y += piece) {
      for (let x = 0; x < size; x += piece) {
        const isLast = face === faces.length - 1 && x + piece >= size && y + piece >= size;
        // three.js makes the mipmaps at the end of a render, so only the last one asks for them.
        if (isLast) target.texture.generateMipmaps = generateMipmaps;
        target.scissor.set(x, y, Math.min(piece, size - x), Math.min(piece, size - y));
        gl.setRenderTarget(target, face);
        gl.render(scene, camera);
        gl.getContext().flush();
      }
    }
  });
  target.scissorTest = false;
  gl.setRenderTarget(before, beforeFace);
}
