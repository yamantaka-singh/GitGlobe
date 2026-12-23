import * as THREE from 'three';

/** Texels along the side of one piece. */
const PIECE = 256;

/**
 * What draws `scene` into the six faces of a cube map, a piece at a time.
 *
 * `CubeCamera.update` gives the graphics chip all six faces in one lump. The galaxy and
 * the ground are so much work that a phone's driver can take the lump for a hang and stop
 * the page's graphics. Here each piece is handed over on its own, so that none takes long,
 * and between two of them there may be other work. The picture is the same.
 */
export function cubePieces(gl: THREE.WebGLRenderer, target: THREE.WebGLCubeRenderTarget, scene: THREE.Scene, piece = PIECE): (() => void)[] {
  const cube = new THREE.CubeCamera(0.1, 10, target);
  cube.coordinateSystem = gl.coordinateSystem;
  cube.updateCoordinateSystem();
  const faces = cube.children as THREE.PerspectiveCamera[];
  const size = target.width;
  const { generateMipmaps } = target.texture;

  const pieces: (() => void)[] = [];
  faces.forEach((camera, face) => {
    for (let y = 0; y < size; y += piece) {
      for (let x = 0; x < size; x += piece) {
        const isLast = face === faces.length - 1 && x + piece >= size && y + piece >= size;
        pieces.push(() => {
          const before = gl.getRenderTarget();
          const beforeFace = gl.getActiveCubeFace();
          // three.js makes the mipmaps at the end of a render, so only the last one asks for them.
          target.texture.generateMipmaps = isLast && generateMipmaps;
          target.scissorTest = true;
          target.scissor.set(x, y, Math.min(piece, size - x), Math.min(piece, size - y));
          gl.setRenderTarget(target, face);
          gl.render(scene, camera);
          gl.getContext().flush();
          target.scissorTest = false;
          target.texture.generateMipmaps = generateMipmaps;
          gl.setRenderTarget(before, beforeFace);
        });
      }
    }
  });
  return pieces;
}

/** All pieces at once, for a picture that is little work. */
export function drawCube(gl: THREE.WebGLRenderer, target: THREE.WebGLCubeRenderTarget, scene: THREE.Scene, piece = PIECE): void {
  for (const draw of cubePieces(gl, target, scene, piece)) draw();
}
