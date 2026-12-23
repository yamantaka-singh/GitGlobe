import * as THREE from 'three';

import type { LoadedBand } from '../tile/loader';
import { cubePieces, drawCube } from './drawCube';
import { compiled, inBites } from './making';
import { DOMAIN_PALETTE, LANDS, rgbOf } from './palette';
import { PLATE_H, PLATE_W, type Plates } from './plates';
import { TINT } from './shaders';

/**
 * The ground of the twelve lands, drawn once into two cube maps.
 *
 * It has far too much noise in it to run every frame. Cube maps have no seam and
 * no pinched poles, and their mipmaps keep the ground from shimmering when the
 * globe is small.
 */
export interface Terrain {
  /** Ground colour, and how far inside its land the spot is, 0 in a rift. */
  ground: THREE.WebGLCubeRenderTarget;
  /** Surface direction, and light from inside the ground. */
  shape: THREE.WebGLCubeRenderTarget;
  /** White on one land, set by `markLand`. */
  mask: THREE.WebGLCubeRenderTarget;
  /** Draws the ground. Until then it is empty. */
  make: (isGone: () => boolean) => Promise<void>;
  markLand: (land: number) => void;
  dispose: () => void;
}

const VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const COMMON = /* glsl */ `
  precision highp float;

  uniform sampler2D uOwner;
  uniform sampler2D uInside;
  uniform vec3 uLow[12];
  uniform vec3 uHigh[12];
  uniform vec4 uKind[12];    // grain, ridge, relief, veins

  varying vec3 vDir;

  const float PI = 3.141592653589793;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }

  // Turned between layers, or the noise's square grid shows through.
  const mat3 TURN = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);

  // Hills when ridge is 0, sharp crests when it is 1.
  float ground(vec3 p, float ridge) {
    float v = 0.0, a = 0.5;
    p = TURN * p;
    for (int i = 0; i < 8; i++) {
      float n = noise(p);
      float crest = 1.0 - abs(2.0 * n - 1.0);
      v += a * mix(n, crest * crest, ridge);
      p = TURN * p * 2.03 + 5.7;
      a *= 0.52;
    }
    return v;
  }

  // Scars: a sunken floor with a raised rim, in about a third of the cells.
  float craters(vec3 p) {
    vec3 cell = floor(p);
    float v = 0.0;
    for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
    for (int z = -1; z <= 1; z++) {
      vec3 c = cell + vec3(float(x), float(y), float(z));
      float pick = hash(c + 3.3);
      if (pick > 0.34) continue;
      vec3 at = c + 0.2 + 0.6 * vec3(hash(c), hash(c + 11.1), hash(c + 27.7));
      float r = 0.16 + 0.9 * pick;
      float d = length(p - at) / r;
      v += (smoothstep(1.35, 1.0, d) * smoothstep(0.72, 1.0, d) * 0.55 - smoothstep(0.95, 0.45, d) * 0.5) * r * 1.8;
    }
    return v;
  }

  // The rough map, looked up off to one side so that its borders break up.
  vec2 rough(vec3 d) {
    vec3 torn = vec3(noise(d * 13.0), noise(d * 13.0 + 31.0), noise(d * 13.0 + 67.0)) - 0.5;
    vec3 fine = vec3(noise(d * 41.0), noise(d * 41.0 + 19.0), noise(d * 41.0 + 53.0)) - 0.5;
    d = normalize(d + torn * 0.07 + fine * 0.03);
    vec2 uv = vec2(fract(atan(d.z, d.x) / (2.0 * PI)), acos(clamp(d.y, -1.0, 1.0)) / PI);
    return vec2(floor(texture2D(uOwner, uv).r * 255.0 + 0.5), texture2D(uInside, uv).r);
  }

  float heightAt(vec3 d, out int land, out float inside, out float form) {
    vec2 r = rough(d);
    land = int(r.x);
    inside = r.y;
    vec4 kind = uKind[land];
    form = ground(d * kind.x + float(land) * 7.3, kind.y);
    // A cliff down into the rift, then the land's own ground.
    float shelf = smoothstep(0.06, 0.3, inside);
    return shelf * (0.5 + kind.z * (0.75 * form + 0.35 * craters(d * 6.5) + 0.12 * craters(d * 17.0)));
  }
`;

const GROUND_FRAG = /* glsl */ `
  ${COMMON}
  void main() {
    vec3 d = normalize(vDir);
    int land; float inside; float form;
    heightAt(d, land, inside, form);
    vec3 rgb = mix(uLow[land], uHigh[land], smoothstep(0.2, 0.85, form));
    // Patches of the same ground, lighter and darker.
    rgb *= 0.78 + 0.44 * ground(d * 3.1 + 40.0, 0.0);
    // Scorched along the rifts.
    rgb *= mix(0.25, 1.0, smoothstep(0.1, 0.62, inside));
    gl_FragColor = vec4(rgb, inside);
  }
`;

const SHAPE_FRAG = /* glsl */ `
  ${COMMON}
  uniform float uStep;
  void main() {
    vec3 d = normalize(vDir);
    vec3 a = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 b = cross(d, a);
    int land; float inside; float form;
    int l2; float i2; float f2;
    float h = heightAt(d, land, inside, form);
    float ha = heightAt(normalize(d + a * uStep), l2, i2, f2);
    float hb = heightAt(normalize(d + b * uStep), l2, i2, f2);
    vec3 n = normalize(d - 0.03 / uStep * ((ha - h) * a + (hb - h) * b));

    // Cracks run out of the rifts, and some lands burn from inside.
    float web = abs(noise(d * 21.0) + 0.5 * noise(d * 43.0) - 0.75);
    float cracks = smoothstep(0.075, 0.0, web) * smoothstep(0.75, 0.1, inside);
    float veins = smoothstep(0.05, 0.0, abs(noise(d * 15.0) + 0.5 * noise(d * 33.0) - 0.75)) * uKind[land].w;
    float glow = max(max(smoothstep(0.24, 0.03, inside), cracks * 0.85), veins * 0.75);
    gl_FragColor = vec4(n * 0.5 + 0.5, glow);
  }
`;

const MASK_FRAG = /* glsl */ `
  ${COMMON}
  uniform float uLand;
  void main() {
    vec2 r = rough(normalize(vDir));
    gl_FragColor = vec4(vec3(step(abs(r.x - uLand), 0.5)), 1.0);
  }
`;
const MASK_SIZE = 512;

const map = (data: Uint8Array, filter: THREE.MagnificationTextureFilter) => {
  const t = new THREE.DataTexture(data, PLATE_W, PLATE_H, THREE.RedFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = filter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
};

const vec = (hex: string) => new THREE.Vector3(...rgbOf(hex));

export function bakeTerrain(gl: THREE.WebGLRenderer, plates: Plates, size: number): Terrain {
  const owner = map(plates.owner, THREE.NearestFilter);
  const inside = map(plates.inside, THREE.LinearFilter);
  const uniforms = {
    uOwner: { value: owner },
    uInside: { value: inside },
    uLow: { value: LANDS.map((l) => vec(l.low)) },
    uHigh: { value: LANDS.map((l) => vec(l.high)) },
    uKind: { value: LANDS.map((l) => new THREE.Vector4(l.grain, l.ridge, l.relief, l.veins)) },
    uStep: { value: Math.PI / 2 / size },
    uLand: { value: -1 },
  };
  const box = new THREE.BoxGeometry(2, 2, 2);

  const cube = (edge: number) =>
    new THREE.WebGLCubeRenderTarget(edge, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const sceneOf = (fragmentShader: string) => {
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader,
      side: THREE.BackSide,
      depthTest: false,
      blending: THREE.NoBlending,
    });
    return { scene: new THREE.Scene().add(new THREE.Mesh(box, material)), material };
  };

  const ground = cube(size);
  const shape = cube(size);
  const mask = cube(MASK_SIZE);
  return {
    ground,
    shape,
    mask,
    make: async (isGone) => {
      const parts = [
        { target: ground, ...sceneOf(GROUND_FRAG) },
        { target: shape, ...sceneOf(SHAPE_FRAG) },
      ];
      // Both programs at the same time: they take the longest.
      await Promise.all(parts.map(({ scene, target }) => compiled(gl, scene, new THREE.PerspectiveCamera(), target)));
      const pieces = parts.flatMap(({ scene, target }) => cubePieces(gl, target, scene));
      await inBites(gl.getContext() as WebGL2RenderingContext, pieces, isGone);
      for (const { material } of parts) material.dispose();
    },
    markLand: (land) => {
      uniforms.uLand.value = land;
      const { scene, material } = sceneOf(MASK_FRAG);
      drawCube(gl, mask, scene);
      material.dispose();
    },
    dispose: () => {
      for (const it of [ground, shape, mask, owner, inside, box]) it.dispose();
    },
  };
}

const LIGHTS_VERT = /* glsl */ `
  attribute float aLand;
  attribute float aCluster;
  attribute float aSize;
  uniform vec3 uPalette[12];
  uniform float uTexel;     // size of a mark, in texels of a 1024 face
  uniform float uGain;
  varying vec3 vLight;
  ${TINT}
  void main() {
    // Everything counts a little, and the big names a lot.
    vec3 lamp = mix(vec3(1.0, 0.66, 0.3), clusterTint(uPalette[int(aLand)], aCluster), 0.4);
    vLight = lamp * uGain * (0.2 + 3.2 * aSize * aSize);
    gl_PointSize = uTexel * (0.7 + 1.3 * aSize);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LIGHTS_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vLight;
  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    if (r > 1.0) discard;
    float a = 1.0 - r;
    gl_FragColor = vec4(vLight * a * a, 1.0);
  }
`;

export interface Lights {
  texture: THREE.CubeTexture;
  /** Adds the projects of a band from `from` up to `to`. */
  add: (band: LoadedBand, from: number, to: number) => Promise<void>;
  /** The bands added so far. */
  lit: Set<number>;
  dispose: () => void;
}

/**
 * Every project as a lamp, added up into a cube map: the towns seen from afar.
 *
 * From far off two hundred thousand separate dots are noise, and they flicker as
 * they slide over the pixel grid. Their sum is a picture, and its mipmaps keep it
 * steady at any size. It is a sum, so projects that arrive later only add to it.
 */
export function makeLights(gl: THREE.WebGLRenderer, size: number): Lights {
  // Lamps, and the haze that hangs over a town.
  const layers = [
    { texel: 3.0, gain: 1.15 },
    { texel: 34, gain: 0.007 },
  ].map(
    ({ texel, gain }) =>
      new THREE.ShaderMaterial({
        uniforms: {
          uPalette: { value: DOMAIN_PALETTE.map(vec) },
          uTexel: { value: (texel * size) / 1024 },
          uGain: { value: gain },
        },
        vertexShader: LIGHTS_VERT,
        fragmentShader: LIGHTS_FRAG,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
  );
  const target = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.HalfFloatType, // a town is brighter than a byte can say
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  let isEmpty = true;

  const draw = async (geometry: THREE.BufferGeometry) => {
    const scene = new THREE.Scene();
    for (const material of layers) {
      const points = new THREE.Points(geometry, material);
      points.frustumCulled = false;
      scene.add(points);
    }
    await compiled(gl, scene, new THREE.PerspectiveCamera(), target);
    const clear = gl.getClearColor(new THREE.Color());
    const alpha = gl.getClearAlpha();
    const { autoClear } = gl;
    gl.setClearColor(0x000000, 1);
    gl.autoClear = isEmpty;
    // Whole faces: every piece would go through all the lamps again.
    drawCube(gl, target, scene, size);
    gl.autoClear = autoClear;
    gl.setClearColor(clear, alpha);
    isEmpty = false;
  };

  return {
    texture: target.texture,
    lit: new Set(),
    add: async (band, from, to) => {
      const geometry = lampsOf(band, from, to);
      await draw(geometry);
      geometry.dispose();
    },
    dispose: () => {
      target.dispose();
      for (const material of layers) material.dispose();
    },
  };
}

function lampsOf({ tile, cluster }: LoadedBand, from: number, to: number) {
  const count = to - from;
  const position = new Float32Array(count * 3);
  const weight = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const theta = (tile.thetaQ[from + i] / 32767) * Math.PI;
    const phi = (tile.phiQ[from + i] / 65535) * 2 * Math.PI;
    const s = Math.sin(theta);
    position[i * 3] = s * Math.cos(phi);
    position[i * 3 + 1] = Math.cos(theta);
    position[i * 3 + 2] = s * Math.sin(phi);
    weight[i] = tile.sizeQ[from + i] / 65535;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aLand', new THREE.BufferAttribute(new Float32Array(tile.domain.subarray(from, to)), 1));
  geometry.setAttribute('aCluster', new THREE.BufferAttribute(new Float32Array(cluster.subarray(from, to)), 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(weight, 1));
  return geometry;
}
