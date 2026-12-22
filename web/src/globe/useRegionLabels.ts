import { useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { useGlobeStore } from '../store/useGlobeStore';
import { live } from './motion';
import { sceneIndex } from './Scene';

/** The label elements, by region. The HUD fills this in. */
export const regionLabels: Array<HTMLElement | null> = [];

/** How squarely a region must face the camera before its name shows. */
const FACING_MIN = 0.52;
/** Closer than this, a region fills the screen and its name is in the way. */
const MIN_HEIGHT = 0.55;
const GAP_PX = 10;
/** Names sit a little toward the globe's centre, so none hangs over its edge. */
const PULL = 0.88;

const state = {
  centres: [] as THREE.Vector3[],
  /** Measured once per window size: reading layout every frame is slow. */
  boxes: [] as Array<{ w: number; h: number }>,
};

const _p = new THREE.Vector3();
const _eye = new THREE.Vector3();

/** Region centres, from the clusters each region is made of. */
function centresOf(clusters: ReadonlyArray<{ domain: number; theta: number; phi: number }>) {
  const centres: THREE.Vector3[] = [];
  for (const { domain, theta, phi } of clusters) {
    const st = Math.sin(theta);
    (centres[domain] ??= new THREE.Vector3()).add(
      _p.set(st * Math.cos(phi), Math.cos(theta), st * Math.sin(phi)),
    );
  }
  return centres.map((c) => c.normalize());
}

/**
 * Keeps each region's name on its region.
 *
 * Writes styles straight to the elements: this runs every frame, and React does
 * not need to know. Names that would touch give way to the one facing the camera
 * more squarely.
 */
export function useRegionLabels() {
  const { camera, size } = useThree();
  const total = useGlobeStore((s) => s.totalPoints);

  useEffect(() => {
    const clusters = sceneIndex.manifest?.clusters;
    if (clusters) state.centres = centresOf(clusters);
  }, [total]);

  useEffect(() => {
    state.boxes = [];
  }, [size]);

  useFrame(() => {
    const { entered, selectedId, activeDomain, tutorialOpen } = useGlobeStore.getState();
    const height = camera.position.length() - 1;
    const on = entered && selectedId < 0 && height > MIN_HEIGHT && live.uReveal.value > 0.6;
    // On a phone the walkthrough covers half the globe, so the names wait.
    const hidden = !on || (tutorialOpen && size.width <= 560);

    const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
    const order = state.centres
      .map((c, region) => ({ c, region, facing: c.dot(_eye.copy(camera.position).sub(c).normalize()) }))
      .sort((a, b) => b.facing - a.facing);

    for (const { c, region, facing } of order) {
      const el = regionLabels[region];
      if (!el) continue;
      let show = !hidden && facing > FACING_MIN && (activeDomain < 0 || activeDomain === region);
      if (show) {
        const box = (state.boxes[region] ??= { w: el.offsetWidth, h: el.offsetHeight });
        _p.copy(c).project(camera);
        const x = (_p.x * PULL * 0.5 + 0.5) * size.width;
        const y = (-_p.y * PULL * 0.5 + 0.5) * size.height;
        const clash = placed.some(
          (o) =>
            Math.abs(o.x - x) < (o.w + box.w) / 2 + GAP_PX && Math.abs(o.y - y) < (o.h + box.h) / 2 + GAP_PX,
        );
        const inside = x > box.w / 2 && x < size.width - box.w / 2;
        show = !clash && inside;
        if (show) placed.push({ x, y, ...box });
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      }
      el.classList.toggle('is-shown', show);
    }
  });
}
