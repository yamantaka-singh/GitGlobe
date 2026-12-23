import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { isLite } from '../perf/lite';
import { cubePieces } from './drawCube';
import { compiled, inBites, make } from './making';
import { GALAXY, SPACE, rgbOf } from './palette';
import { seeded } from './seeded';

/** The galaxy's plane, tilted so its band rises from left to right behind the
    globe, and the direction of its bright core. */
const GALAXY_POLE = new THREE.Vector3(0.513, -0.838, 0.157).normalize();
const GALAXY_CORE = new THREE.Vector3(0.12, -0.1, -1).normalize();

const STARS = 14000;
/** Texels along a cube face. The clouds are soft, and a phone's screen shows no more than the smaller one holds. */
const COARSE = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false);
const cubeSize = () => (isLite() || COARSE ? 512 : 1024);

const color = (hex: string) => ({ value: new THREE.Vector3(...rgbOf(hex)) });

/** Draws at the far plane, around the camera, whatever the camera's range. */
const AROUND_CAMERA = /* glsl */ `
  vec4 aroundCamera(vec3 dir) {
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0);
    return p.xyww;
  }
`;

const BAKE_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uSpace;
  uniform vec3 uCool;
  uniform vec3 uWarm;
  uniform vec3 uRose;
  uniform vec3 uPole;
  uniform vec3 uCore;

  varying vec3 vDir;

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

  float fbm(vec3 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 6; i++) { v += a * noise(p); p = p * 2.07 + 3.1; a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    // Distance from the galaxy's plane, bent a little so the band is not ruled.
    float off = dot(d, uPole) + (fbm(d * 1.7 + 4.0) - 0.5) * 0.22;
    float core = pow(max(dot(d, uCore), 0.0), 9.0);
    float width = mix(0.17, 0.3, core);
    float band = exp(-off * off / (width * width));

    float cloud = smoothstep(0.25, 0.8, fbm(d * 5.2 + 7.0));
    // Dark lanes along the middle of the band, torn into threads.
    float threads = fbm(d * 7.5 + 3.0 * fbm(d * 3.0 + 21.0));
    float dust = smoothstep(0.44, 0.6, threads) * exp(-off * off / 0.024);

    vec3 rgb = uSpace;
    rgb += uCool * band * (0.12 + 0.62 * cloud);
    rgb += uWarm * band * band * core * (0.12 + 0.6 * cloud);
    rgb += uRose * band * smoothstep(0.5, 0.72, fbm(d * 3.1 - 13.0)) * 0.55;
    rgb = mix(rgb, uSpace, dust * 0.85);
    gl_FragColor = vec4(rgb, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  precision highp float;
  uniform samplerCube uSky;
  varying vec3 vDir;
  void main() {
    // Fixed grain, under one step of an 8-bit screen, so dark gradients do not band.
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    gl_FragColor = vec4(textureCube(uSky, vDir).rgb + grain / 255.0, 1.0);
  }
`;

const STAR_VERT = /* glsl */ `
  attribute float aSize;
  attribute vec3 aTint;
  uniform float uPixelRatio;
  varying vec3 vTint;
  ${AROUND_CAMERA}
  void main() {
    vTint = aTint;
    gl_PointSize = aSize * uPixelRatio;
    gl_Position = aroundCamera(position);
  }
`;

const STAR_FRAG = /* glsl */ `
  precision mediump float;
  varying vec3 vTint;
  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    if (r > 1.0) discard;
    float a = 1.0 - r;
    gl_FragColor = vec4(vTint * a * a * (0.6 + 0.9 * a), 1.0);
  }
`;

/** Real stars run from blue-white to amber. */
const STAR_TINTS: ReadonlyArray<readonly [number, readonly [number, number, number]]> = [
  [0.55, [0.8, 0.87, 1]],
  [0.84, [1, 0.97, 0.92]],
  [0.96, [1, 0.86, 0.68]],
  [1, [1, 0.72, 0.6]],
];

function starGeometry() {
  const random = seeded(7);
  const position = new Float32Array(STARS * 3);
  const size = new Float32Array(STARS);
  const tint = new Float32Array(STARS * 3);
  const d = new THREE.Vector3();
  for (let i = 0; i < STARS; ) {
    const z = 2 * random() - 1;
    const t = random() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    d.set(r * Math.cos(t), z, r * Math.sin(t));
    // Most stars belong to the galaxy, so they crowd toward its plane.
    const off = d.dot(GALAXY_POLE);
    if (random() > 0.16 + 0.84 * Math.exp((-off * off) / 0.035)) continue;
    d.toArray(position, i * 3);
    const magnitude = Math.pow(random(), 7); // a few bright, most faint
    // Never under two pixels. Smaller dots blink as they cross the pixel grid.
    size[i] = 2 + magnitude * 6;
    const k = random();
    const rgb = (STAR_TINTS.find(([limit]) => k <= limit) ?? STAR_TINTS[0])[1];
    const light = 0.3 + 0.5 * random() + magnitude;
    for (let c = 0; c < 3; c++) tint[i * 3 + c] = rgb[c] * light;
    i++;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geometry.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  return geometry;
}

/** Draws the galaxy into a cube map once. Its noise is too slow to run on every
    pixel of every frame. */
async function bakeGalaxy(gl: THREE.WebGLRenderer, target: THREE.WebGLCubeRenderTarget, isGone: () => boolean): Promise<void> {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uSpace: color(SPACE),
      uCool: color(GALAXY.cool),
      uWarm: color(GALAXY.warm),
      uRose: color(GALAXY.rose),
      uPole: { value: GALAXY_POLE },
      uCore: { value: GALAXY_CORE },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: BAKE_FRAG,
    side: THREE.BackSide,
    depthTest: false,
  });
  const box = new THREE.BoxGeometry(2, 2, 2);
  const scene = new THREE.Scene().add(new THREE.Mesh(box, material));
  await compiled(gl, scene, new THREE.PerspectiveCamera(), target);
  await inBites(gl.getContext() as WebGL2RenderingContext, cubePieces(gl, target, scene), isGone);
  material.dispose();
  box.dispose();
}

/** Deep space behind the globe. It stays still: only the camera moves past it. */
export function Sky() {
  const gl = useThree((s) => s.gl);
  const dpr = useThree((s) => s.viewport.dpr);

  const { target, sky, stars, starMaterial } = useMemo(() => {
    const baked = new THREE.WebGLCubeRenderTarget(cubeSize(), { type: THREE.HalfFloatType });
    // Opaque materials, so three.js draws them before the globe and never sorts them.
    const far = { depthTest: false, depthWrite: false } as const;
    return {
      target: baked,
      stars: starGeometry(),
      sky: new THREE.ShaderMaterial({
        ...far,
        side: THREE.BackSide,
        uniforms: { uSky: { value: baked.texture } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          ${AROUND_CAMERA}
          void main() {
            vDir = position;
            gl_Position = aroundCamera(position);
          }
        `,
        fragmentShader: SKY_FRAG,
      }),
      starMaterial: new THREE.ShaderMaterial({
        ...far,
        blending: THREE.AdditiveBlending,
        uniforms: { uPixelRatio: { value: 1 } },
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
      }),
    };
  }, []);

  useEffect(() => make((isGone) => bakeGalaxy(gl, target, isGone)), [gl, target]);

  useEffect(() => {
    starMaterial.uniforms.uPixelRatio.value = dpr;
  }, [starMaterial, dpr]);

  useEffect(
    () => () => {
      target.dispose();
      sky.dispose();
      stars.dispose();
      starMaterial.dispose();
    },
    [target, sky, stars, starMaterial],
  );

  return (
    <>
      <mesh material={sky} raycast={() => null} frustumCulled={false} renderOrder={-3}>
        <boxGeometry args={[2, 2, 2]} />
      </mesh>
      <points geometry={stars} material={starMaterial} raycast={() => null} frustumCulled={false} renderOrder={-2} />
    </>
  );
}
