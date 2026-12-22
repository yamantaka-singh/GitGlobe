import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

import { BASE, GLOBE, rgbOf } from './palette';

/** Where the light sits, in view space: above the top left corner, like the
    interface's. It stays put while the globe turns. */
const LIGHT = new THREE.Vector3(-0.55, 0.6, 0.58).normalize();

const color = (hex: string) => ({ value: new THREE.Vector3(...rgbOf(hex)) });

const PLANET_VERT = /* glsl */ `
  varying vec3 vNormalV;
  void main() {
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PLANET_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uLit;
  uniform vec3 uBase;
  uniform vec3 uShade;
  uniform vec3 uLight;

  varying vec3 vNormalV;

  void main() {
    float l = dot(normalize(vNormalV), uLight);
    vec3 rgb = mix(uBase, uLit, smoothstep(0.35, 1.0, l));
    rgb = mix(rgb, uShade, smoothstep(0.35, -0.75, l));
    gl_FragColor = vec4(rgb, 1.0);
  }
`;

/** Half-width of the halo quad, in globe radii as they appear on screen. */
const HALO_EXTENT = 1.7;

const HALO_VERT = /* glsl */ `
  uniform float uRadius;
  varying vec2 vP;
  void main() {
    vP = position.xy * ${HALO_EXTENT.toFixed(1)};
    vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    // A sphere's outline is wider than its radius when the camera is near.
    float d2 = dot(centre.xyz, centre.xyz);
    float r2 = uRadius * uRadius;
    float outline = uRadius * sqrt(d2 / max(d2 - r2, 0.02 * r2));
    centre.xy += vP * outline;
    gl_Position = projectionMatrix * centre;
  }
`;

const HALO_FRAG = /* glsl */ `
  precision highp float;

  uniform vec3 uBase;
  uniform vec3 uLit;
  uniform vec3 uShade;

  varying vec2 vP;

  // How much of a soft disc, moved by offset, covers this pixel.
  float disc(vec2 offset) {
    float t = smoothstep(1.32, 0.86, length(vP - offset));
    return t * t;
  }

  void main() {
    vec3 rgb = mix(uBase, uLit, disc(vec2(-0.13, 0.13)));
    rgb = mix(rgb, uShade, disc(vec2(0.15, -0.15)));
    gl_FragColor = vec4(rgb, 1.0);
  }
`;

/**
 * The globe's body: a ball moulded from the page, lit from the top left.
 *
 * The sphere is opaque, and load-bearing twice over: it stops you seeing through
 * to the far hemisphere's nodes, and it writes depth, which is what correctly
 * occludes arcs passing behind the globe.
 *
 * The halo is the pair of shadows every raised control has, drawn on the page
 * behind the ball. It is opaque because the page behind it is one known colour,
 * and that puts it in the opaque pass, where `renderOrder` draws it first.
 */
export function Planet({ radius }: { radius: number }) {
  const { planet, halo } = useMemo(() => {
    const shared = { uBase: color(BASE), uShade: color(GLOBE.shade) };
    return {
      planet: new THREE.ShaderMaterial({
        uniforms: { ...shared, uLit: color(GLOBE.lit), uLight: { value: LIGHT } },
        vertexShader: PLANET_VERT,
        fragmentShader: PLANET_FRAG,
      }),
      halo: new THREE.ShaderMaterial({
        uniforms: { ...shared, uLit: color(GLOBE.haloLit), uRadius: { value: radius } },
        vertexShader: HALO_VERT,
        fragmentShader: HALO_FRAG,
        depthTest: false,
        depthWrite: false,
      }),
    };
  }, [radius]);

  useEffect(
    () => () => {
      planet.dispose();
      halo.dispose();
    },
    [planet, halo],
  );

  return (
    <>
      <mesh material={halo} raycast={() => null} renderOrder={-1} frustumCulled={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <mesh material={planet} raycast={() => null} renderOrder={0}>
        <sphereGeometry args={[radius * 0.988, 128, 80]} />
      </mesh>
    </>
  );
}
