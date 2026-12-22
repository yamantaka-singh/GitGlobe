import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { BAKE_FRAG, BAKE_VERT, MAX_CLUSTERS } from './planetShaders';
import { PLANET_SURFACE, DOMAIN_TERRAIN_TINT } from './planetPalette';
import type { TileManifest } from '../tile/loader';

/** Equirectangular bake size by device tier. 2:1 aspect is mandatory. */
const SIZE_BY_TIER = { low: 1024, mid: 2048, high: 4096 } as const;

/**
 * Bakes the planet surface into a texture, once.
 *
 * Runs a fullscreen pass through an orthographic camera into a render target,
 * then throws the scene away. The result is a plain texture the globe samples
 * for the rest of the session — roughly 40ms of one-time work in exchange for
 * terrain that costs one fetch per fragment forever after.
 */
export function usePlanetTexture(manifest: TileManifest | null, tier: keyof typeof SIZE_BY_TIER) {
  const gl = useThree((s) => s.gl);
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    if (!manifest) return;

    const width = SIZE_BY_TIER[tier];
    const height = width / 2;

    const target = new THREE.WebGLRenderTarget(width, height, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      // No mipmaps: the equirectangular seam at phi = 0 would bleed the far
      // edge of the map into the near one at every mip level, producing a
      // visible vertical scar down the globe.
      generateMipmaps: false,
    });
    // Wrapping matters at the seam even without mips — the last texel column
    // must blend into the first.
    target.texture.wrapS = THREE.RepeatWrapping;
    target.texture.wrapT = THREE.ClampToEdgeWrapping;
    // Anisotropic filtering prevents the texture from blurring at the edges
    // of the sphere where it is viewed at a steep angle.
    target.texture.anisotropy = gl.capabilities.getMaxAnisotropy();
    // Linear, NOT sRGB. Every shader in this project is a raw ShaderMaterial
    // with no `colorspace_fragment` include, so nothing ever encodes to sRGB on
    // write. Tagging the target sRGB would make three decode on read without a
    // matching encode, and the whole planet would come out visibly darker.
    target.texture.colorSpace = THREE.LinearSRGBColorSpace;

    // Cluster centres become continental anchors. Padding entries are the zero
    // vector, which contributes nothing — the shader multiplies by length(mu).
    const clusters = new Array(MAX_CLUSTERS).fill(null).map(() => new THREE.Vector4(0, 0, 0, 0));
    const clusterWeights = new Float32Array(MAX_CLUSTERS);

    const slice = manifest.clusters.slice(0, MAX_CLUSTERS);
    let maxClusterSize = 1;
    for (const c of slice) {
      if (c.size && c.size > maxClusterSize) maxClusterSize = c.size;
    }

    slice.forEach((c, i) => {
      const st = Math.sin(c.theta);
      clusters[i].set(st * Math.cos(c.phi), Math.cos(c.theta), st * Math.sin(c.phi), c.domain);
      
      const size = c.size || 1;
      const normWeight = Math.min(1.0, Math.max(0.1, Math.log2(1 + size) / Math.log2(1 + maxClusterSize)));
      clusterWeights[i] = normWeight;
    });

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uClusters: { value: clusters },
        uClusterWeights: { value: clusterWeights },
        uDomainTint: { value: DOMAIN_TERRAIN_TINT.map((c) => new THREE.Color(...c)) },
        // Derived from the world seed, so the same world always grows the same
        // weather. A planet that reshuffles on reload has no sense of place.
        uSeed: { value: (manifest.seed % 97) * 0.37 },
        uDeep: { value: new THREE.Color(...PLANET_SURFACE.deep) },
        uMid: { value: new THREE.Color(...PLANET_SURFACE.mid) },
        uLight: { value: new THREE.Color(...PLANET_SURFACE.light) },
        uPale: { value: new THREE.Color(...PLANET_SURFACE.pale) },
        uCirrus: { value: new THREE.Color(...PLANET_SURFACE.cirrus) },
        uStorm: { value: new THREE.Color(...PLANET_SURFACE.storm) },
      },
      vertexShader: BAKE_VERT,
      fragmentShader: BAKE_FRAG,
      depthTest: false,
      depthWrite: false,
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    const scene = new THREE.Scene();
    scene.add(quad);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const prevTarget = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.render(scene, camera);
    gl.setRenderTarget(prevTarget);

    quad.geometry.dispose();
    material.dispose();

    setTexture(target.texture);
    return () => {
      target.dispose();
      setTexture(null);
    };
  }, [manifest, tier, gl]);

  return texture;
}
