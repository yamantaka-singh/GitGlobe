import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { ARC_FRAG, ARC_VERT } from './arcShaders';
import { ARC_KIND_COLOR, rgbOf } from './palette';
import { live } from './motion';

const SEGMENTS = 20;
const VERTS_PER_ARC = (SEGMENTS + 1) * 2;
const INDICES_PER_ARC = SEGMENTS * 6;

const BASE_ALPHA = 0.95;
const WIDTH_PX = 7;
/** How high a line stands over the ground, as shares of the radius: at least, and more the longer it is. */
const LIFT_BASE = 0.02;
const LIFT_SCALE = 0.34;

export interface ArcEndpoints {
  /** Unit direction of endpoint A. */
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** 0..1 — drives brightness and width. */
  weight: number;
  /** Which kind of link it is: `ARC_KIND_COLOR` in the palette. */
  kind: number;
}

/**
 * A fixed-capacity pool of GPU-resident arcs.
 *
 * Geometry is allocated once at `capacity` and never reallocated. Updating the
 * set of visible arcs writes endpoint attributes and moves the draw range —
 * no geometry rebuild, so hovering a hub with 600 neighbours costs the same as
 * hovering a leaf.
 */
export class ArcPool {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;
  private readonly endA: THREE.BufferAttribute;
  private readonly endB: THREE.BufferAttribute;
  private readonly meta: THREE.BufferAttribute;
  private activeArcs = 0;

  constructor(
    readonly capacity: number,
    radius: number,
  ) {
    const verts = capacity * VERTS_PER_ARC;

    const endAArray = new Float32Array(verts * 3);
    const endBArray = new Float32Array(verts * 3);
    const paramsArray = new Float32Array(verts * 2);
    const metaArray = new Float32Array(verts * 2);
    const indices = new Uint32Array(capacity * INDICES_PER_ARC);

    // `aParams` and the index buffer are pure topology — identical for every
    // arc, written once, never touched again.
    for (let arc = 0; arc < capacity; arc++) {
      const vBase = arc * VERTS_PER_ARC;
      for (let s = 0; s <= SEGMENTS; s++) {
        const t = s / SEGMENTS;
        for (let side = 0; side < 2; side++) {
          const v = vBase + s * 2 + side;
          paramsArray[v * 2] = t;
          paramsArray[v * 2 + 1] = side === 0 ? -1 : 1;
        }
      }
      const iBase = arc * INDICES_PER_ARC;
      for (let s = 0; s < SEGMENTS; s++) {
        const v = vBase + s * 2;
        const o = iBase + s * 6;
        indices[o] = v;
        indices[o + 1] = v + 1;
        indices[o + 2] = v + 2;
        indices[o + 3] = v + 1;
        indices[o + 4] = v + 3;
        indices[o + 5] = v + 2;
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.endA = new THREE.BufferAttribute(endAArray, 3);
    this.endB = new THREE.BufferAttribute(endBArray, 3);
    this.meta = new THREE.BufferAttribute(metaArray, 2);
    this.endA.setUsage(THREE.DynamicDrawUsage);
    this.endB.setUsage(THREE.DynamicDrawUsage);
    this.meta.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', this.endA);
    this.geometry.setAttribute('aEndB', this.endB);
    this.geometry.setAttribute('aParams', new THREE.BufferAttribute(paramsArray, 2));
    this.geometry.setAttribute('aMeta', this.meta);
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 1.6);
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uRadius: { value: radius },
        uWidthPx: { value: WIDTH_PX },
        uWorldPerPixel: { value: 0.002 },
        uLiftBase: { value: LIFT_BASE },
        uLiftScale: { value: LIFT_SCALE },
        uKindColor: {
          value: ARC_KIND_COLOR.map((hex) => new THREE.Vector3(...rgbOf(hex))),
        },
        uBaseAlpha: { value: BASE_ALPHA },
        uGrow: live.uGrow,
      },
      vertexShader: ARC_VERT,
      fragmentShader: ARC_FRAG,
      transparent: true,
      depthWrite: false,
      // Depth test against the opaque core is what hides arcs on the far side.
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    });
  }

  get count() {
    return this.activeArcs;
  }

  setArcs(arcs: readonly ArcEndpoints[]) {
    const n = Math.min(arcs.length, this.capacity);
    const ea = this.endA.array as Float32Array;
    const eb = this.endB.array as Float32Array;
    const me = this.meta.array as Float32Array;

    for (let arc = 0; arc < n; arc++) {
      const { a, b, weight, kind } = arcs[arc];
      const vBase = arc * VERTS_PER_ARC;
      for (let v = vBase; v < vBase + VERTS_PER_ARC; v++) {
        ea[v * 3] = a.x;
        ea[v * 3 + 1] = a.y;
        ea[v * 3 + 2] = a.z;
        eb[v * 3] = b.x;
        eb[v * 3 + 1] = b.y;
        eb[v * 3 + 2] = b.z;
        me[v * 2] = weight;
        me[v * 2 + 1] = kind;
      }
    }

    // Only the touched range is re-uploaded. Without this, swapping 12 focus
    // arcs would push the whole 256-arc buffer to the GPU every hover.
    const touched = n * VERTS_PER_ARC;
    for (const attr of [this.endA, this.endB, this.meta]) {
      attr.addUpdateRange(0, touched * attr.itemSize);
      attr.needsUpdate = true;
    }

    this.activeArcs = n;
    this.geometry.setDrawRange(0, n * INDICES_PER_ARC);
  }

  clear() {
    this.activeArcs = 0;
    this.geometry.setDrawRange(0, 0);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

export function ArcLayer({ pool }: { pool: ArcPool }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const { camera, size } = useThree();

  // Screen-constant ribbon width needs the vertical world-units-per-pixel at
  // unit distance. It changes only on resize or fov change, not per frame.
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const worldPerPixel = (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) / size.height;
    pool.material.uniforms.uWorldPerPixel.value = worldPerPixel;
  }, [camera, size, pool]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (mesh) {
      mesh.frustumCulled = false;
      mesh.raycast = () => null;
      mesh.renderOrder = 2;
    }
  }, []);

  return <mesh ref={meshRef} geometry={pool.geometry} material={pool.material} />;
}
