import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import { isLite } from '../perf/lite';
import { useGlobeStore } from '../store/useGlobeStore';
import { LIGHT } from './Backdrop';
import { drift, live } from './motion';
import { GLOBE, rgbOf } from './palette';
import { buildBeltLayout, buildRockGeometry, ROCK_ARCHETYPES } from './rock';

const ROCKS_FULL = 170;
const ROCKS_LITE = 96;
/** The belt it drifts in: globe radii from the centre, and its tilt. */
const INNER = 1.24;
const OUTER = 1.95;
const TILT = new THREE.Euler(0.42, 0, -0.34);
const COARSE = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false);

const VERT = /* glsl */ `
  attribute float aCavity;
  attribute float aRidge;
  attribute vec4 aTint;
  attribute vec4 aSpin;

  uniform float uNear;
  uniform float uTime;

  varying vec3 vPosV;
  varying vec3 vNormV;
  varying vec3 vLocalPos;
  varying vec3 vPlanetV;
  varying vec4 vTint;
  varying float vCavity;
  varying float vRidge;
  varying float vBumpScale;

  void main() {
    // Slow independent tumbling via Rodrigues rotation (zero CPU updates per frame).
    float angle = uTime * aSpin.w;
    float c = cos(angle);
    float s = sin(angle);
    vec3 k = aSpin.xyz;
    vec3 pos = position * c + cross(k, position) * s + k * dot(k, position) * (1.0 - c);
    vec3 nrm = normal * c + cross(k, normal) * s + k * dot(k, normal) * (1.0 - c);

    // Out of the way before the camera comes in among it.
    float shown = 1.0 - smoothstep(0.02, 0.4, uNear);
    vec4 p = modelViewMatrix * instanceMatrix * vec4(pos * shown, 1.0);

    // Exact normal transform for rotation + non-uniform scale without matrix inverse.
    mat3 inst = mat3(instanceMatrix);
    vec3 nInst = inst[0] * (nrm.x / max(dot(inst[0], inst[0]), 1e-8))
               + inst[1] * (nrm.y / max(dot(inst[1], inst[1]), 1e-8))
               + inst[2] * (nrm.z / max(dot(inst[2], inst[2]), 1e-8));

    vPosV = p.xyz;
    vNormV = normalize(mat3(modelViewMatrix) * nInst);
    vLocalPos = position;
    vPlanetV = (viewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vTint = aTint;
    vCavity = aCavity;
    vRidge = aRidge;
    vBumpScale = shown * (length(inst[0]) + length(inst[1]) + length(inst[2])) / 3.0;
    gl_Position = projectionMatrix * p;
  }
`;

const FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uLight;
  uniform vec3 uRim;
  uniform vec3 uEmber;

  varying vec3 vPosV;
  varying vec3 vNormV;
  varying vec3 vLocalPos;
  varying vec3 vPlanetV;
  varying vec4 vTint;
  varying float vCavity;
  varying float vRidge;
  varying float vBumpScale;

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
      mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
          mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
      mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
          mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
      f.z);
  }

  void main() {
    vec3 n = normalize(vNormV);
    vec3 v = normalize(-vPosV);

    // Object-space noise stays locked to each tumbling rock; fade high octaves below pixel size.
    vec3 p = vLocalPos + vec3(vTint.w);
    float pixel = length(fwidth(vLocalPos));
    float coarse = noise(p * 3.8);
    float wMed = 1.0 - smoothstep(0.14, 0.42, pixel * 9.5);
    float wFine = 1.0 - smoothstep(0.14, 0.42, pixel * 23.0);
    vec3 pMed = TURN * p * 9.5;
    vec3 pFine = TURN * pMed * 2.4;
    float med = wMed > 0.0 ? mix(0.5, noise(pMed), wMed) : 0.5;
    float fine = wFine > 0.0 ? mix(0.5, noise(pFine), wFine) : 0.5;
    float bump = coarse * 0.55 + med * 0.3 + fine * 0.15;

    // Screen-space tangent-plane bump perturbation (matching Backdrop.tsx).
    // Derivatives stay outside the branch (GLSL ES requires uniform flow);
    // scaling by vBumpScale keeps normal tilt invariant to rock size and uNear.
    vec3 px = dFdx(vPosV);
    vec3 py = dFdy(vPosV);
    float bx = dFdx(bump);
    float by = dFdy(bump);
    vec3 rx = cross(py, n);
    vec3 ry = cross(n, px);
    float area = dot(px, rx);
    if (abs(area) > 1e-10 && vBumpScale > 1e-5) {
      vec3 slope = sign(area) * (bx * rx + by * ry);
      n = normalize(abs(area) * n - (0.032 * vBumpScale) * slope);
    }

    // Thermal/impact fractures that darken across rock faces without aliasing afar.
    float crackField = abs(noise(p * 4.6) + 0.5 * med - 0.72);
    float crack = smoothstep(0.068, 0.0, crackField) * (0.45 + 0.55 * wMed);

    // Geological albedo: mineral mottling, dusty cavities, dark crevices, fresh chipped ridges.
    vec3 albedo = vTint.rgb * (0.76 + 0.48 * coarse);
    vec3 dust = albedo * 1.24 + vec3(0.025, 0.022, 0.019);
    albedo = mix(albedo, dust, vCavity * 0.32);
    albedo *= 1.0 - 0.52 * vCavity;
    albedo = mix(albedo, albedo * 0.26, crack * 0.85);
    albedo *= 1.0 + 0.26 * vRidge;

    // Airless regolith reflectance: hybrid Lommel-Seeliger + Oren-Nayar (no plastic sheen).
    float ndotl = clamp(dot(n, uLight), 0.0, 1.0);
    float ndotv = clamp(dot(n, v), 0.0, 1.0);
    float ls = ndotl / max(ndotl + ndotv, 0.001);

    float sigma2 = 0.88 * 0.88;
    float A = 1.0 - 0.5 * sigma2 / (sigma2 + 0.33);
    float B = 0.45 * sigma2 / (sigma2 + 0.09);
    vec3 vp = v - n * dot(n, v);
    vec3 lp = uLight - n * dot(n, uLight);
    float vpLen = length(vp);
    float lpLen = length(lp);
    float cosPhi = (vpLen > 1e-4 && lpLen > 1e-4) ? max(0.0, dot(vp / vpLen, lp / lpLen)) : 0.0;
    float minN = min(ndotl, ndotv);
    float maxN = max(ndotl, ndotv);
    float sinAlpha = sqrt(max(0.0, 1.0 - minN * minN));
    float tanBeta = sqrt(max(0.0, 1.0 - maxN * maxN)) / max(maxN, 0.001);
    float on = ndotl * (A + B * cosPhi * sinAlpha * tanBeta);

    // Stark solar terminator appropriate for vacuum; sunlit faces read clearly against space.
    float solar = mix(on, ls * (0.45 + 0.9 * ndotl), 0.5) * smoothstep(0.0, 0.08, ndotl);
    vec3 rgb = albedo * (0.04 + 2.35 * solar);

    // Rare subtle silicate/iron mineral glint on fresh fractured edges.
    vec3 h = normalize(uLight + v);
    float glint = pow(max(dot(n, h), 0.0), 28.0) * (0.25 + 0.75 * vRidge) * smoothstep(0.58, 0.92, fine) * ndotl;
    rgb += vec3(0.95, 0.9, 0.84) * glint * 0.14;

    // Faint planet-shine on the face turned toward the globe (attenuated by distance).
    vec3 toPlanet = vPlanetV - vPosV;
    float dist = length(toPlanet);
    vec3 planetDir = toPlanet / max(dist, 0.001);
    float planetLit = max(dot(n, planetDir), 0.0);
    float prox = clamp(1.0 / max(dist * dist, 0.25), 0.0, 0.8);
    rgb += uRim * planetLit * prox * 0.16;
    rgb += uEmber * planetLit * prox * (1.0 - smoothstep(0.0, 0.5, ndotl)) * 0.075;

    // Subtle crisp edge separation against deep space on shadowed grazing rims.
    float rim = pow(max(1.0 - ndotv, 0.0), 3.5);
    rgb += mix(albedo * 0.7, uRim * 0.55, 0.45) * rim * (0.05 + 0.18 * ndotl);

    // Soft highlight rolloff matching Backdrop.tsx.
    rgb = rgb / (1.0 + 0.35 * rgb);
    gl_FragColor = vec4(rgb, 1.0);
  }
`;

/** Broken ground drifting round the planet. */
export function Rubble() {
  const belt = useRef<THREE.Group>(null);

  const bundle = useMemo(() => {
    const lite = isLite();
    const count = lite ? ROCKS_LITE : ROCKS_FULL;
    const detail = lite || COARSE ? 2 : 3;
    const layout = buildBeltLayout({
      count,
      seed: 23,
      inner: INNER,
      outer: OUTER,
      archetypeCount: ROCK_ARCHETYPES.length,
    });

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uNear: live.uNear,
        uTime: { value: 0 },
        uLight: { value: LIGHT },
        uRim: { value: new THREE.Vector3(...rgbOf(GLOBE.rim)) },
        uEmber: { value: new THREE.Vector3(...rgbOf(GLOBE.ember)) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });

    const meshes: THREE.InstancedMesh[] = [];
    for (let i = 0; i < ROCK_ARCHETYPES.length; i++) {
      const bucket = layout[i];
      if (bucket.count === 0) continue;
      const geometry = buildRockGeometry(i, detail);
      geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(bucket.tints, 4));
      geometry.setAttribute('aSpin', new THREE.InstancedBufferAttribute(bucket.spins, 4));

      const mesh = new THREE.InstancedMesh(geometry, material, bucket.count);
      mesh.instanceMatrix.array.set(bucket.matrices);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.raycast = () => null;
      meshes.push(mesh);
    }

    return { meshes, material };
  }, []);

  useEffect(
    () => () => {
      for (const mesh of bundle.meshes) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      bundle.material.dispose();
    },
    [bundle],
  );

  useFrame((_, delta) => {
    if (!belt.current) return;
    belt.current.visible = live.uNear.value < 0.4;
    if (useGlobeStore.getState().reducedMotion) return;
    const dt = Math.min(delta, 0.1) * drift.value;
    belt.current.rotation.y += dt * 0.012;
    bundle.material.uniforms.uTime.value += dt;
  });

  return (
    <group rotation={TILT}>
      <group ref={belt}>
        {bundle.meshes.map((mesh, i) => (
          <primitive key={i} object={mesh} />
        ))}
      </group>
    </group>
  );
}
