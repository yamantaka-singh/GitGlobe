import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { inSteps } from '../data/steps';
import { isLite } from '../perf/lite';
import type { LoadedBand } from '../tile/loader';
import { useGlobeStore } from '../store/useGlobeStore';
import { live } from './motion';
import { GLOBE, rgbOf } from './palette';
import { bakePlates } from './plates';
import { sceneIndex } from './Scene';
import { REVEAL } from './shaders';
import { bakeTerrain, makeLights } from './terrain';

/** Where the light sits, in view space: above the top left corner, like the
    interface's. It stays put while the globe turns. */
export const LIGHT = new THREE.Vector3(-0.62, 0.56, 0.55).normalize();

/** Texels along a cube face. A phone's screen shows about half as many. */
const COARSE = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false);
const terrainSize = () => (isLite() ? 384 : COARSE ? 768 : 1280);
/** Lamps added in one go, once the map is open. */
const LAMPS_STEP = 12_000;

const color = (hex: string) => ({ value: new THREE.Vector3(...rgbOf(hex)) });

const PLANET_VERT = /* glsl */ `
  varying vec3 vDir;
  varying vec3 vPosV;
  void main() {
    vDir = normalize(position);
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    vPosV = p.xyz;
    gl_Position = projectionMatrix * p;
  }
`;

const PLANET_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uBody;
  uniform vec3 uRim;
  uniform vec3 uEmber;
  uniform vec3 uHeat;
  uniform vec3 uLight;
  uniform samplerCube uGround;
  uniform samplerCube uShape;
  uniform samplerCube uMask;
  uniform samplerCube uTowns;
  uniform float uReveal;
  uniform float uRegion;
  uniform float uQuiet;
  uniform float uNear;
  uniform float uTime;

  varying vec3 vDir;
  varying vec3 vPosV;
  ${REVEAL}

  const mat3 TURN = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);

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

  void main() {
    vec3 d = normalize(vDir);
    vec4 ground = textureCube(uGround, d);
    vec4 shape = textureCube(uShape, d);
    vec3 ball = normalize(mat3(viewMatrix) * d);

    // Fire opens the rifts first, then the lands come up between them.
    float fire = reveal(ball, uReveal * 1.3);
    float land = reveal(ball, uReveal * 1.3 - 0.3);
    float chosen = mix(1.0, textureCube(uMask, d).r, uRegion);

    vec3 n = normalize(mat3(viewMatrix) * mix(d, shape.rgb * 2.0 - 1.0, land));
    vec3 rgb = mix(uBody, ground.rgb, land);
    // The baked ground runs out of detail close up, so rock takes over: four sizes
    // of it, each only while it is larger than a pixel, lit from its own slopes.
    if (uNear > 0.01) {
      float pixel = length(fwidth(d));
      float rock = 0.0;
      float size = 170.0;
      float tall = 0.5;
      vec3 at = d;
      for (int i = 0; i < 4; i++) {
        // Turned between sizes, or the noise's square grid shows.
        at = TURN * at;
        rock += tall * noise(at * size) * (1.0 - smoothstep(0.15, 0.5, pixel * size));
        size *= 2.7;
        tall *= 0.6;
      }
      vec3 px = dFdx(vPosV);
      vec3 py = dFdy(vPosV);
      vec3 rx = cross(py, ball);
      vec3 ry = cross(ball, px);
      float area = dot(px, rx);
      vec3 slope = sign(area) * (dFdx(rock) * rx + dFdy(rock) * ry);
      n = normalize(mix(n, normalize(abs(area) * n - 0.0016 * slope), uNear));
      rgb *= mix(1.0, 0.62 + 0.7 * rock, uNear);
    }

    // Built-up ground is dark, so its lights carry by day as well. Close up all of
    // it dims, and the projects are what shines.
    vec3 towns = textureCube(uTowns, d).rgb * land;
    float built = smoothstep(0.05, 0.9, max(towns.r, max(towns.g, towns.b)));
    rgb *= (1.0 - 0.7 * built) * (1.0 - 0.42 * uNear);

    float day = smoothstep(-0.3, 0.55, dot(ball, uLight));
    float lit = max(dot(n, uLight), 0.0);
    rgb *= 0.05 + 1.9 * lit * day + 0.04 * day;
    // Firelight on the ground beside a rift, plainest in the dark.
    rgb += uEmber * ground.rgb * smoothstep(0.75, 0.1, ground.a) * fire * (1.3 - 0.9 * day);
    // Bright ground rolls off before it burns out.
    rgb = rgb / (1.0 + 0.45 * rgb);
    float grey = dot(rgb, vec3(0.3, 0.55, 0.15));
    rgb = mix(vec3(grey) * 0.4, rgb, chosen) * (1.0 - 0.5 * uQuiet);

    // Rolled off by its brightest channel, or a bright town turns grey.
    towns = towns / (0.5 + max(towns.r, max(towns.g, towns.b)));
    rgb += towns * mix(1.35, 0.95, day) * mix(0.1, 1.0, chosen) * (1.0 - 0.82 * uNear) * (1.0 - 0.5 * uQuiet);

    // The glow breathes slowly, each stretch in its own time.
    float breath = 0.86 + 0.14 * sin(uTime * 0.7 + dot(d, vec3(9.0, 7.0, 11.0)));
    // Close up the fire has a crust.
    float crust = uNear > 0.01 ? smoothstep(0.22, 0.72, 0.6 * noise(d * 85.0) + 0.4 * noise(d * 230.0)) : 1.0;
    float glow = shape.a * mix(1.0, 0.25 + 0.75 * crust, uNear) * fire * breath * mix(0.35, 1.0, chosen) * (1.0 - 0.55 * uQuiet);
    rgb += mix(uEmber, uHeat, glow * glow * glow) * glow * glow * 1.35;

    // Bad air at the edge, brightest on the lit side.
    float facing = max(dot(ball, normalize(-vPosV)), 0.0);
    rgb += uRim * pow(1.0 - facing, 4.0) * (0.03 + 0.38 * day) * (1.0 - 0.7 * uNear);
    gl_FragColor = vec4(rgb, 1.0);
  }
`;

/** Half-width of the air quad, in globe radii as they appear on screen. */
const AIR_EXTENT = 1.5;

const AIR_VERT = /* glsl */ `
  uniform float uRadius;
  varying vec2 vP;
  void main() {
    vP = position.xy * ${AIR_EXTENT.toFixed(1)};
    vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    // A sphere's outline is wider than its radius when the camera is near.
    float d2 = dot(centre.xyz, centre.xyz);
    float r2 = uRadius * uRadius;
    centre.xy += vP * uRadius * sqrt(d2 / max(d2 - r2, 0.02 * r2));
    gl_Position = projectionMatrix * centre;
  }
`;

const AIR_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uRim;
  varying vec2 vP;
  void main() {
    float r = length(vP);
    float side = 0.5 + 0.5 * dot(vP / max(r, 0.001), normalize(vec2(-0.62, 0.56)));
    float a = exp(-max(r - 0.985, 0.0) * 26.0) * smoothstep(${AIR_EXTENT.toFixed(1)}, 1.1, r);
    gl_FragColor = vec4(uRim * a * (0.04 + 0.4 * side * side), 1.0);
  }
`;

/**
 * The planet, and the thin air around it.
 *
 * The sphere is opaque, and load-bearing twice over: it stops you seeing through
 * to the far hemisphere's nodes, and it writes depth, which is what correctly
 * occludes arcs passing behind the globe.
 */
export function Planet({ radius, bands }: { radius: number; bands: readonly LoadedBand[] }) {
  const gl = useThree((s) => s.gl);

  const { planet, air } = useMemo(
    () => ({
      planet: new THREE.ShaderMaterial({
        uniforms: {
          uBody: color(GLOBE.body),
          uRim: color(GLOBE.rim),
          uEmber: color(GLOBE.ember),
          uHeat: color(GLOBE.heat),
          uLight: { value: LIGHT },
          uGround: { value: null },
          uShape: { value: null },
          uMask: { value: null },
          uTowns: { value: null },
          uTime: { value: 0 },
          uReveal: live.uReveal,
          uRegion: live.uRegion,
          uQuiet: live.uQuiet,
          uNear: live.uNear,
        },
        vertexShader: PLANET_VERT,
        fragmentShader: PLANET_FRAG,
      }),
      air: new THREE.ShaderMaterial({
        uniforms: { uRim: color(GLOBE.rim), uRadius: { value: radius } },
        vertexShader: AIR_VERT,
        fragmentShader: AIR_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    }),
    [radius],
  );
  useEffect(
    () => () => {
      planet.dispose();
      air.dispose();
    },
    [planet, air],
  );

  // The ground follows from the regions alone, so it is made once, with the first bands.
  const hasGround = bands.length > 0;
  const terrain = useMemo(
    () => (hasGround ? bakeTerrain(gl, bakePlates(sceneIndex.manifest?.clusters ?? []), terrainSize()) : null),
    [gl, hasGround],
  );
  const towns = useMemo(() => (hasGround ? makeLights(gl, terrainSize()) : null), [gl, hasGround]);
  useEffect(() => {
    if (!towns) return;
    planet.uniforms.uTowns.value = towns.texture;
    return () => towns.dispose();
  }, [towns, planet]);
  useEffect(() => {
    if (!towns) return;
    let isGone = false;
    for (const band of bands) {
      if (towns.lit.has(band.band)) continue;
      towns.lit.add(band.band);
      const { count } = band.tile;
      if (!useGlobeStore.getState().shattered) towns.add(band, 0, count);
      // Later ones go on a few at a time, while the map is in use.
      else void inSteps(count, LAMPS_STEP, (from, to) => !isGone && towns.add(band, from, to));
    }
    return () => {
      isGone = true;
    };
  }, [towns, bands]);
  useEffect(() => {
    if (!terrain) return;
    planet.uniforms.uGround.value = terrain.ground.texture;
    planet.uniforms.uShape.value = terrain.shape.texture;
    planet.uniforms.uMask.value = terrain.mask.texture;
    return terrain.dispose;
  }, [terrain, planet]);

  // The last chosen region stays marked while its highlight fades out.
  const marked = useMemo(() => ({ region: -1, terrain }), [terrain]);
  useFrame((_, delta) => {
    const { activeDomain, reducedMotion } = useGlobeStore.getState();
    if (!reducedMotion) planet.uniforms.uTime.value += Math.min(delta, 0.1);
    if (!marked.terrain || activeDomain < 0 || activeDomain === marked.region) return;
    marked.region = activeDomain;
    marked.terrain.markLand(activeDomain);
  });

  return (
    <>
      <mesh material={planet} raycast={() => null} renderOrder={0}>
        <sphereGeometry args={[radius * 0.997, 160, 100]} />
      </mesh>
      <mesh material={air} raycast={() => null} renderOrder={-1} frustumCulled={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
    </>
  );
}
