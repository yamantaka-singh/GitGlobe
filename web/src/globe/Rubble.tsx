import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

import { useGlobeStore } from '../store/useGlobeStore';
import { LIGHT } from './Backdrop';
import { drift, live } from './motion';
import { GLOBE, rgbOf } from './palette';
import { seeded } from './seeded';

const ROCKS = 170;
/** The belt it drifts in: globe radii from the centre, and its tilt. */
const INNER = 1.24;
const OUTER = 1.95;
const TILT = new THREE.Euler(0.42, 0, -0.34);

const VERT = /* glsl */ `
  uniform float uNear;
  varying vec3 vPosV;
  void main() {
    // Out of the way before the camera comes in among it.
    float shown = 1.0 - smoothstep(0.02, 0.4, uNear);
    vec4 p = modelViewMatrix * instanceMatrix * vec4(position * shown, 1.0);
    vPosV = p.xyz;
    gl_Position = projectionMatrix * p;
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uLight;
  uniform vec3 uRock;
  uniform vec3 uRim;
  varying vec3 vPosV;
  void main() {
    // Flat faces, from the slope of the surface on screen.
    vec3 n = normalize(cross(dFdx(vPosV), dFdy(vPosV)));
    float lit = max(dot(n, uLight), 0.0);
    float rim = pow(1.0 - max(dot(n, normalize(-vPosV)), 0.0), 3.0);
    gl_FragColor = vec4(uRock * (0.12 + 2.1 * lit) + uRim * rim * 0.12, 1.0);
  }
`;

/** Broken ground drifting round the planet. */
export function Rubble() {
  const belt = useRef<THREE.Group>(null);

  const mesh = useMemo(() => {
    const random = seeded(23);
    const rock = new THREE.IcosahedronGeometry(1, 2);
    // One lumpy shape. Uneven scale and spin make the copies look different.
    const p = rock.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const lump = 1 + 0.24 * Math.sin(x * 5.1 + y * 3.7) + 0.16 * Math.sin(z * 6.3 - y * 4.9) + 0.09 * Math.sin(x * 13 + z * 11);
      p.setXYZ(i, x * lump, y * lump, z * lump);
    }
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uNear: live.uNear,
        uLight: { value: LIGHT },
        uRock: { value: new THREE.Vector3(0.24, 0.21, 0.19) },
        uRim: { value: new THREE.Vector3(...rgbOf(GLOBE.rim)) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    const m = new THREE.InstancedMesh(rock, material, ROCKS);
    const at = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < ROCKS; i++) {
      // Bunched, as if from a few impacts, and not spread evenly like a ring.
      const clump = Math.floor(random() * 5) * 1.31;
      const a = clump + (random() + random() - 1) * 0.75;
      const r = INNER + (OUTER - INNER) * random();
      at.set(r * Math.cos(a), (random() + random() - 1) * 0.16, r * Math.sin(a));
      turn.setFromEuler(new THREE.Euler(random() * 6.3, random() * 6.3, random() * 6.3));
      const s = 0.003 + 0.019 * Math.pow(random(), 5);
      scale.set(s * (0.7 + 0.6 * random()), s * (0.6 + 0.5 * random()), s * (0.8 + 0.7 * random()));
      m.setMatrixAt(i, matrix.compose(at, turn, scale));
    }
    m.frustumCulled = false;
    m.raycast = () => null;
    return m;
  }, []);

  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );

  useFrame((_, delta) => {
    if (!belt.current) return;
    belt.current.visible = live.uNear.value < 0.4;
    if (!useGlobeStore.getState().reducedMotion) belt.current.rotation.y += Math.min(delta, 0.1) * 0.012 * drift.value;
  });

  return (
    <group rotation={TILT}>
      <group ref={belt}>
        <primitive object={mesh} />
      </group>
    </group>
  );
}
