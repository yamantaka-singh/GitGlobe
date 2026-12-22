import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { useGlobeStore } from '../store/useGlobeStore';
import { frame, live } from './motion';
import { GLOBE, MARK, rgbOf } from './palette';
import { sceneIndex } from './Scene';
import { pointer } from './usePicking';

const SEGMENTS = 144;
const color = (hex: string) => ({ value: new THREE.Vector3(...rgbOf(hex)) });

/**
 * A ring that lies on the ground. Every vertex is placed on the sphere, so the
 * ring bends with the globe and flattens as it nears the edge, and the planet
 * hides the part of it that goes round the back.
 */
const VERT = /* glsl */ `
  uniform vec3 uAt;
  uniform float uSize;     // angle from the centre to the outer ring
  uniform float uPixel;    // angle of one CSS pixel at this spot
  uniform float uSpin;
  varying float vAngle;
  varying float vSide;
  varying float vOuter;
  varying float vFacing;
  void main() {
    vAngle = position.x;
    vSide = position.y;
    vOuter = position.z;
    float a = position.x + uSpin * position.z;
    float r = uSize * mix(0.62, 1.0, position.z) + position.y * uPixel * mix(1.1, 1.7, position.z);
    // The third strip closes up into a dot, over any bead that is in the way.
    if (position.z > 1.5) r = (position.y * 0.5 + 0.5) * uPixel * 4.5;
    vec3 t = normalize(cross(uAt, abs(uAt.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 b = cross(uAt, t);
    vec3 dir = cos(r) * uAt + sin(r) * (cos(a) * t + sin(a) * b);
    vFacing = dot(dir, normalize(cameraPosition - dir));
    gl_Position = projectionMatrix * viewMatrix * vec4(dir * 1.0006, 1.0);
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uInner;
  uniform vec3 uOuter;
  uniform float uAlpha;
  uniform float uLock;     // 0 follows the cursor, 1 holds a project
  varying float vAngle;
  varying float vSide;
  varying float vOuter;
  varying float vFacing;
  void main() {
    // The outer ring is three arcs. It closes in only around a project.
    float arcs = smoothstep(-0.55, -0.4, cos(vAngle * 3.0));
    float part = mix(1.0, arcs * uLock, vOuter);
    float across = 1.0 - vSide * vSide;
    if (vOuter > 1.5) {
      part = uLock;
      across = smoothstep(1.0, 0.6, vSide);
    }
    float a = across * part * uAlpha * smoothstep(0.02, 0.2, vFacing);
    if (a < 0.004) discard;
    gl_FragColor = vec4(vOuter > 0.5 && vOuter < 1.5 ? uOuter : uInner, a);
  }
`;

function ringGeometry() {
  const position: number[] = [];
  const index: number[] = [];
  for (const ring of [0, 1, 2]) {
    const base = position.length / 3;
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2;
      position.push(a, -1, ring, a, 0, ring, a, 1, ring);
      if (i === SEGMENTS) break;
      const v = base + i * 3;
      index.push(v, v + 1, v + 3, v + 1, v + 4, v + 3, v + 1, v + 2, v + 4, v + 2, v + 5, v + 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  return g;
}

/** Ring sizes in CSS pixels, seen from straight above. */
const FREE_PX = 13;
const HOVER_PX = 30;
const SELECTED_PX = 36;
/** So it cannot wrap round the globe when the globe is small. */
const MAX_ANGLE = 0.3;

const _dir = new THREE.Vector3();
const _target = new THREE.Vector3();

/** Where the cursor's ray meets the globe, or false when it misses. */
export function groundUnderPointer(camera: THREE.Camera, w: number, h: number, out: THREE.Vector3) {
  if (pointer.x < 0) return false;
  camera.updateMatrixWorld(); // the controls move the camera; its matrix waits for the render
  _dir
    .set((pointer.x / w) * 2 - 1, 1 - (pointer.y / h) * 2, 0.5)
    .unproject(camera)
    .sub(camera.position)
    .normalize();
  const b = _dir.dot(camera.position);
  const disc = b * b - camera.position.lengthSq() + 1;
  if (disc < 0) return false;
  out.copy(camera.position).addScaledVector(_dir, -b - Math.sqrt(disc)).normalize();
  return true;
}

/** `cursor` follows the mouse and locks onto the project under it. `selected`
    stays on the open project. */
export function Marker({ kind }: { kind: 'cursor' | 'selected' }) {
  const { camera, size } = useThree();
  const mesh = useRef<THREE.Mesh>(null);

  const { geometry, material } = useMemo(
    () => ({
      geometry: ringGeometry(),
      material: new THREE.ShaderMaterial({
        uniforms: {
          uAt: { value: new THREE.Vector3(0, 0, 1) },
          uSize: { value: 0.05 },
          uPixel: { value: 0.001 },
          uSpin: { value: 0 },
          uAlpha: { value: 0 },
          uLock: { value: 0 },
          uInner: color(MARK),
          uOuter: color(GLOBE.ember),
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((_, delta) => {
    const u = material.uniforms;
    const { entered, hoveredId, selectedId, reducedMotion } = useGlobeStore.getState();
    const id = kind === 'selected' ? selectedId : hoveredId === selectedId ? -1 : hoveredId;
    const locked = id >= 0 && sceneIndex.directionInto(id, _target);
    const shown =
      entered && (locked || (kind === 'cursor' && groundUnderPointer(camera, size.width, size.height, _target)));

    const dt = Math.min(delta, 0.1);
    const follow = (rate: number) => (reducedMotion ? 1 : 1 - Math.exp(-rate * dt));
    u.uAlpha.value += ((shown ? (locked ? 1 : 0.55) : 0) - u.uAlpha.value) * follow(14);
    if (mesh.current) mesh.current.visible = u.uAlpha.value > 0.01;
    if (!shown) return;

    // Appearing somewhere new: be there, do not slide across the planet.
    const at = u.uAt.value as THREE.Vector3;
    if (u.uAlpha.value < 0.15 || kind === 'selected') at.copy(_target);
    else at.lerp(_target, follow(locked ? 22 : 45)).normalize();

    const fov = (camera as THREE.PerspectiveCamera).fov;
    const perPixel = (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2)) / size.height;
    u.uPixel.value = (perPixel * camera.position.distanceTo(at)) / frame.scale;
    const px = kind === 'selected' ? SELECTED_PX : locked ? HOVER_PX : FREE_PX;
    const wide = kind === 'selected' ? 1 + 2.2 * (1 - live.uPop.value) ** 3 : 1;
    const angle = Math.min(MAX_ANGLE, px * wide * u.uPixel.value);
    u.uSize.value += (angle - u.uSize.value) * (kind === 'selected' ? 1 : follow(16));
    u.uLock.value += ((locked ? 1 : 0) - u.uLock.value) * follow(16);
    if (!reducedMotion) u.uSpin.value += dt * 0.5;
  });

  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      raycast={() => null}
      frustumCulled={false}
      renderOrder={4}
    />
  );
}
