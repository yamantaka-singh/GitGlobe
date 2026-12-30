import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { inSteps } from '../data/steps';
import { isLite } from '../perf/lite';
import type { LoadedBand } from '../tile/loader';
import { useGlobeStore } from '../store/useGlobeStore';
import { LATTICE_NOISE, makeLattice } from './lattice';
import { make } from './making';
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

  ${LATTICE_NOISE}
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
    float pixel = length(fwidth(d));
    // The baked ground runs out of detail close up, so rock takes over: four sizes
    // of it, each only while it is larger than a pixel, lit from its own slopes.
    vec3 px = dFdx(vPosV);
    vec3 py = dFdy(vPosV);
    float rock = 0.0;
    if (uNear > 0.01) {
      float size = 170.0;
      float tall = 0.5;
      vec3 at = d;
      for (int i = 0; i < 4; i++) {
        // Turned between sizes, or the noise's square grid shows.
        at = TURN * at;
        float seen = 1.0 - smoothstep(0.15, 0.5, pixel * size);
        if (seen > 0.0) rock += tall * seen * noise(at * size);
        size *= 2.7;
        tall *= 0.6;
      }
    }
    float rxRock = dFdx(rock);
    float ryRock = dFdy(rock);
    if (uNear > 0.01) {
      vec3 rx = cross(py, ball);
      vec3 ry = cross(ball, px);
      float area = dot(px, rx);
      if (abs(area) > 1e-12) {
        vec3 slope = sign(area) * (rxRock * rx + ryRock * ry);
        n = normalize(mix(n, normalize(abs(area) * n - 0.0016 * slope), uNear));
      }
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
    // Magma under-lighting climbing the steep inward-facing basalt canyon walls.
    float steep = clamp(1.0 - dot(n, ball), 0.0, 1.0);
    float rimProx = 1.0 - smoothstep(0.08, 0.62, ground.a);
    float wallBounce = rimProx * (0.28 + 1.45 * steep);
    rgb += mix(vec3(0.42, 0.05, 0.01), uEmber, smoothstep(0.0, 0.65, wallBounce))
         * (0.1 + ground.rgb * 1.4) * wallBounce * fire * (1.3 - 0.82 * day);
    // Bright ground rolls off before it burns out.
    rgb = rgb / (1.0 + 0.45 * rgb);
    float grey = dot(rgb, vec3(0.3, 0.55, 0.15));
    rgb = mix(vec3(grey) * 0.4, rgb, chosen) * (1.0 - 0.5 * uQuiet);

    // Rolled off by its brightest channel, or a bright town turns grey.
    towns = towns / (0.5 + max(towns.r, max(towns.g, towns.b)));
    rgb += towns * mix(1.35, 0.95, day) * mix(0.1, 1.0, chosen) * (1.0 - 0.82 * uNear) * (1.0 - 0.5 * uQuiet);

    // Close up, offset the magma lookup inside the chasm so lava sits beneath the cliff lip.
    // Kept in uniform uNear flow so implicit-LOD cubemap sampling stays spec-compliant.
    vec3 viewDirV = normalize(-vPosV);
    vec3 dLava = d;
    float lavaHeat = shape.a;
    if (uNear > 0.05) {
      vec3 tangViewV = viewDirV - ball * dot(viewDirV, ball);
      // Row-vector multiply avoids transpose() for GLSL ES 1.00 compatibility.
      vec3 tangView = tangViewV * mat3(viewMatrix);
      float depth = (1.0 - smoothstep(0.0, 0.26, ground.a)) * 0.011 * uNear;
      dLava = normalize(d - tangView * depth);
      lavaHeat = mix(shape.a, textureCube(uShape, dLava).a, uNear * 0.85 * step(0.0001, depth));
    }

    // Cooling basalt crust + sharp close-up fracture plates + convection + 4-stop blackbody curve.
    if (lavaHeat > 0.02) {
      float wCrust = 1.0 - smoothstep(0.16, 0.45, pixel * 95.0);
      float wFine = 1.0 - smoothstep(0.16, 0.45, pixel * 240.0);
      float wMicro = 1.0 - smoothstep(0.16, 0.45, pixel * 480.0);
      float driftA = noise(dLava * 52.0 + vec3(uTime * 0.045, -uTime * 0.032, uTime * 0.025));
      float driftB = wCrust > 0.0 ? mix(0.5, noise(dLava * 110.0 - vec3(uTime * 0.03, uTime * 0.04, 0.0)), wCrust) : 0.5;
      float micro = wFine > 0.0 ? mix(0.5, noise(dLava * 240.0), wFine) : 0.5;
      float microR = wMicro > 0.0 ? mix(0.5, 1.0 - abs(2.0 * noise(TURN * dLava * 420.0) - 1.0), wMicro) : 0.5;
      // Sharp basalt plates breaking across the molten core close up so zoomed-in lava stays crisp.
      float plateMask = 0.42 * driftA + 0.34 * driftB + 0.14 * micro + 0.1 * microR;
      float skin = mix(smoothstep(0.24, 0.74, plateMask), smoothstep(0.32, 0.62, plateMask), uNear);
      float convection = 0.84 + 0.16 * sin(uTime * 0.55 + driftA * 6.2831 + dot(dLava, vec3(9.0, 7.0, 11.0)));
      float temp = clamp(lavaHeat * mix(0.58 + 0.42 * skin, 0.16 + 0.84 * skin, uNear) * fire * convection, 0.0, 1.0);
      vec3 crimson = vec3(0.32, 0.025, 0.004);
      vec3 whiteHot = vec3(1.0, 0.94, 0.78);
      vec3 lava = mix(crimson, uEmber, smoothstep(0.08, 0.46, temp));
      lava = mix(lava, uHeat, smoothstep(0.46, 0.82, temp));
      lava = mix(lava, whiteHot, smoothstep(0.84, 1.0, temp));
      float power = smoothstep(0.03, 0.28, temp) * mix(0.38, 1.0, chosen) * (1.0 - 0.55 * uQuiet);
      vec3 emit = lava * power * (0.52 + 0.95 * temp * temp);
      // Soft peak rolloff preserves molten cream-gold core detail instead of clipping flat white.
      rgb += emit / (1.0 + 0.32 * max(emit.r, max(emit.g, emit.b)));
    }

    // Bad air at the edge, brightest on the lit side.
    float facing = clamp(dot(ball, viewDirV), 0.0, 1.0);
    rgb += uRim * pow(max(1.0 - facing, 0.0), 4.0) * (0.03 + 0.38 * day) * (1.0 - 0.7 * uNear);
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
          uLattice: { value: makeLattice() },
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
      planet.uniforms.uLattice.value.dispose();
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
      if (!useGlobeStore.getState().revealed) make(() => towns.add(band, 0, count));
      // Later ones go on a few at a time, while the map is in use.
      else void inSteps(count, LAMPS_STEP, (from, to) => (isGone ? undefined : towns.add(band, from, to)));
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
    const stop = make(terrain.make);
    return () => {
      stop();
      terrain.dispose();
    };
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
