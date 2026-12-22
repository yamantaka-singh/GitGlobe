import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

import { GLOBE, rgbOf } from './palette';

const PLANET_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPosW = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const PLANET_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uBody;
  uniform vec3 uEdge;

  varying vec3 vNormalW;
  varying vec3 vPosW;

  void main() {
    float facing = max(dot(normalize(vNormalW), normalize(cameraPosition - vPosW)), 0.0);
    gl_FragColor = vec4(mix(uBody, uEdge, pow(1.0 - facing, 3.0)), 1.0);
  }
`;

/**
 * The paper sphere. Opaque, and load-bearing twice over: it stops you seeing
 * through to the far hemisphere's nodes, and it writes depth, which is what
 * correctly occludes arcs passing behind the globe.
 */
export function Planet({ radius }: { radius: number }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uBody: { value: new THREE.Vector3(...rgbOf(GLOBE.body)) },
          uEdge: { value: new THREE.Vector3(...rgbOf(GLOBE.edge)) },
        },
        vertexShader: PLANET_VERT,
        fragmentShader: PLANET_FRAG,
      }),
    [],
  );

  useEffect(() => () => material.dispose(), [material]);

  return (
    <mesh material={material} raycast={() => null} renderOrder={0}>
      <sphereGeometry args={[radius * 0.988, 128, 80]} />
    </mesh>
  );
}
