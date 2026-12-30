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

  // Sharp fracture ridge: 0 on dark plates, 1 along angular glowing seams.
  float ridgeNoise(vec3 p) {
    return 1.0 - abs(2.0 * noise(p) - 1.0);
  }

  // The rough map, looked up off to one side with angular fracture jitter so borders snap cleanly.
  vec2 rough(vec3 d) {
    vec3 torn = vec3(noise(d * 13.0), noise(d * 13.0 + 31.0), noise(d * 13.0 + 67.0)) - 0.5;
    vec3 fine = vec3(noise(d * 39.0), noise(d * 39.0 + 19.0), noise(d * 39.0 + 53.0)) - 0.5;
    vec3 shard = abs(vec3(noise(d * 91.0), noise(d * 91.0 + 13.0), noise(d * 91.0 + 47.0)) - 0.5) - 0.25;
    d = normalize(d + torn * 0.068 + fine * 0.028 + shard * 0.014);
    vec2 uv = vec2(fract(atan(d.z, d.x) / (2.0 * PI)), acos(clamp(d.y, -1.0, 1.0)) / PI);
    return vec2(floor(texture2D(uOwner, uv).r * 255.0 + 0.5), texture2D(uInside, uv).r);
  }

  // Shared jagged fault-edge coordinate so cliff normals and scorched albedo align pixel-for-pixel.
  float riftEdge(vec3 d, float inside) {
    float rimBreak = noise(d * 52.0) * 0.6 + noise(d * 118.0) * 0.4;
    return inside + (rimBreak - 0.5) * 0.14;
  }

  float heightAt(vec3 d, out int land, out float inside, out float form) {
    vec2 r = rough(d);
    land = int(r.x);
    inside = r.y;
    vec4 kind = uKind[land];
    form = ground(d * kind.x + float(land) * 7.3, kind.y);
    // Stepped horst-and-graben tectonic fault: shattered uplifted rim, steep basalt cliff,
    // narrow faulted ledge, and recessed abyssal canyon floor.
    float edge = riftEdge(d, inside);
    float lowerWall = smoothstep(0.075, 0.16, edge);
    float upperWall = smoothstep(0.21, 0.34, edge);
    float shelf = lowerWall * 0.42 + upperWall * 0.58;
    float shoulder = smoothstep(0.22, 0.34, edge) * (1.0 - smoothstep(0.36, 0.62, edge)) * (0.065 + 0.055 * noise(d * 29.0));
    float chasmFloor = (1.0 - lowerWall) * 0.08 * noise(d * 64.0);
    return chasmFloor + shoulder + shelf * (0.48 + kind.z * (0.75 * form + 0.35 * craters(d * 6.5) + 0.12 * craters(d * 17.0)));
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
    // Scorched soot/ash margin aligned with the cliff geometry, fading to dark basalt and abyss.
    float edge = riftEdge(d, inside);
    float soot = smoothstep(0.24, 0.58, edge);
    float grey = dot(rgb, vec3(0.3, 0.55, 0.15));
    rgb = mix(vec3(grey * 0.34, grey * 0.29, grey * 0.26), rgb, soot);
    vec3 basaltLip = vec3(0.055, 0.05, 0.048) * (0.75 + 0.5 * noise(d * 84.0));
    rgb = mix(basaltLip, rgb, smoothstep(0.13, 0.28, edge));
    rgb = mix(vec3(0.015, 0.012, 0.011), rgb, smoothstep(0.06, 0.13, edge));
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
    // Sharper normals along the fractured canyon walls so directional light carves real cliffs.
    float cliffGain = mix(0.055, 0.03, smoothstep(0.1, 0.45, inside));
    vec3 n = normalize(d - cliffGain / uStep * ((ha - h) * a + (hb - h) * b));

    // Normalized magma heat: variable-width primary fissure broken by cooling basalt crust rafts,
    // plus forked secondary fault cracks radiating into the scorched rim.
    float widthVar = 0.72 + 0.56 * noise(d * 27.0);
    float chasm = 1.0 - smoothstep(0.05, 0.24 * widthVar, inside);
    vec3 w = d * 36.0 + vec3(noise(d * 17.0), noise(d * 17.0 + 19.0), noise(d * 17.0 + 43.0)) * 1.1;
    float platesA = ridgeNoise(w);
    float platesB = ridgeNoise(TURN * w * 2.15 + 7.3);
    float moltenSeam = smoothstep(0.42, 0.9, max(platesA, platesB * 0.85));
    float openCore = 1.0 - smoothstep(0.015, 0.11 * widthVar, inside);
    float mainMagma = chasm * mix(0.12 + 0.88 * moltenSeam, 0.68 + 0.32 * moltenSeam, openCore);

    // Widen secondary crack floor slightly with uStep so hairline cracks stay continuous at 384 (lite).
    float stepPad = min(uStep * 18.0, 0.08);
    vec3 cw = d * 24.0 + vec3(noise(d * 12.0), noise(d * 12.0 + 23.0), noise(d * 12.0 + 51.0)) * 0.9;
    float fault1 = smoothstep(0.91 - stepPad, 0.992, ridgeNoise(cw));
    float fault2 = smoothstep(0.93 - stepPad * 1.25, 0.996, ridgeNoise(TURN * cw * 1.9 + 11.7));
    float cracks = max(fault1, fault2 * 0.78) * (1.0 - smoothstep(0.08, 0.68, inside));

    vec3 vw = d * 17.0 + vec3(noise(d * 9.0 + 5.0), noise(d * 9.0 + 29.0), noise(d * 9.0 + 61.0)) * 0.75;
    float veins = smoothstep(0.915, 0.99, ridgeNoise(vw)) * uKind[land].w;
    float glow = clamp(max(max(mainMagma, cracks * 0.88), veins * 0.75), 0.0, 1.0);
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
