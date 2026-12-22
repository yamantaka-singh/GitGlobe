import * as THREE from 'three';

import { seeded } from './seeded';

/** Places along each side. A power of two, so that the shader can wrap with a mask. */
export const LATTICE_SIZE = 64;

/**
 * Smooth noise for a shader that runs on every pixel of every frame.
 *
 * It blends the random numbers at the eight corners of a cell. Working those out took most
 * of the time of a close-up frame, so they come from a table, four at a time. The blending
 * stays in the shader: the graphics chip's own is too coarse for the slopes of the rock.
 */
export const LATTICE_NOISE = /* glsl */ `
  uniform highp sampler3D uLattice;

  float noise(vec3 x) {
    ivec3 i = ivec3(floor(x));
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec4 near = texelFetch(uLattice, i & ${LATTICE_SIZE - 1}, 0);
    vec4 far = texelFetch(uLattice, (i + ivec3(1, 0, 0)) & ${LATTICE_SIZE - 1}, 0);
    vec4 at = mix(near, far, f.x);
    return mix(mix(at.x, at.y, f.y), mix(at.z, at.w, f.y), f.z);
  }
`;

/** Each place holds its own random number and those of its neighbours in y, in z, and in both. */
export function makeLattice(): THREE.Data3DTexture {
  const n = LATTICE_SIZE;
  const random = seeded(11);
  const own = Uint8Array.from({ length: n ** 3 }, () => Math.floor(random() * 256));
  const ownAt = (x: number, y: number, z: number) => own[x + n * ((y % n) + n * (z % n))];

  const data = new Uint8Array(4 * n ** 3);
  let i = 0;
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        data[i++] = ownAt(x, y, z);
        data[i++] = ownAt(x, y + 1, z);
        data[i++] = ownAt(x, y, z + 1);
        data[i++] = ownAt(x, y + 1, z + 1);
      }
    }
  }
  // Read one place at a time, so it needs neither filter nor mipmaps: the defaults have none.
  const texture = new THREE.Data3DTexture(data, n, n, n);
  texture.needsUpdate = true;
  return texture;
}
