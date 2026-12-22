import { useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { goToCluster, goToProject, goToRegion } from '../camera/goTo';
import { clusterName } from '../repo/clusters';
import { identityOf } from '../repo/names';
import { useGlobeStore } from '../store/useGlobeStore';
import { dequantisePhi, dequantiseTheta } from '../tile/format';
import { frame, live } from './motion';
import { sceneIndex } from './Scene';

/**
 * Names on the ground, the way a map does it: regions from far off, clusters
 * nearer in, projects close up. A bigger thing always names itself before a
 * smaller one, and a name that would touch another gives way.
 *
 * Works on elements directly. It runs every frame, and React has nothing to add.
 */

/** Zoom, as the globe's radius over the screen's short side. Home is 0.45. */
const REGIONS_UNTIL = 0.62;
const CLUSTERS_FROM = 0.52;
const PROJECTS_FROM = 1.15;

/** How squarely a place must face the camera. */
const FACING_MIN = 0.5;
/** Region names sit a little toward the globe's centre, so none hangs over its edge. */
const REGION_PULL = 0.88;
const PICK_EVERY_MS = 140;
const FADE_MS = 260;
const GAP_PX = 6;
const MAX_NAME = 26;
const PANEL_PX = 400;
const SHEET_FROM = 0.64;
const EDGE_PX = 8;
/** Kept clear around the open project's ring. */
const RING_PX = 84;
/** The ground curves away, and an open project moves the view off centre. */
const VIEW_MARGIN = 1.6;

type Kind = 'region' | 'cluster' | 'project';
const HEIGHT: Record<Kind, number> = { region: 26, cluster: 24, project: 20 };
const PER_CHAR: Record<Kind, number> = { region: 7.8, cluster: 7.2, project: 6.6 };

interface Place {
  key: string;
  kind: Kind;
  text: string;
  at: THREE.Vector3;
  go: () => void;
  /** Set for a project. */
  id?: number;
}

/** Where names go. The HUD owns the element. */
export const nameLayer: { el: HTMLElement | null } = { el: null };

const places = { regions: [] as Place[], clusters: [] as Array<Place & { region: number }> };
/** Unit vectors of every project, most important first. */
let projects = new Float32Array(0);
const shown = new Map<string, { place: Place; el: HTMLElement }>();
let nextPick = 0;

const _p = new THREE.Vector3();
const _eye = new THREE.Vector3();

const unit = (theta: number, phi: number) => {
  const s = Math.sin(theta);
  return new THREE.Vector3(s * Math.cos(phi), Math.cos(theta), s * Math.sin(phi));
};

function indexPlaces() {
  const manifest = sceneIndex.manifest;
  if (!manifest) return;
  const middle = manifest.domains.map(() => new THREE.Vector3());
  for (const c of manifest.clusters) middle[c.domain].add(unit(c.theta, c.phi));
  places.regions = manifest.domains.map((d, i) => ({
    key: `r${i}`,
    kind: 'region',
    text: d.replace(' (mixed)', ''),
    at: middle[i].normalize(),
    go: () => goToRegion(i),
  }));
  places.clusters = manifest.clusters
    .map((c, i) => ({ c, i, text: clusterName(manifest, i) }))
    .filter(({ text }) => text)
    .sort((a, b) => (b.c.size ?? 0) - (a.c.size ?? 0))
    .map(({ c, i, text }) => ({
      key: `c${i}`,
      kind: 'cluster' as const,
      text,
      at: unit(c.theta, c.phi),
      region: c.domain,
      go: () => goToCluster(i),
    }));

  // Ids run from the most important project down, band after band. The bands that were
  // here before are kept: this runs while the map is open.
  const kept = projects;
  projects = new Float32Array(sceneIndex.bands.reduce((n, b) => n + b.tile.count, 0) * 3);
  projects.set(kept.subarray(0, projects.length));
  for (const { tile, idOffset } of sceneIndex.bands) {
    if ((idOffset + tile.count) * 3 <= kept.length) continue;
    for (let i = 0; i < tile.count; i++) {
      const theta = dequantiseTheta(tile.thetaQ[i]);
      const phi = dequantisePhi(tile.phiQ[i]);
      const s = Math.sin(theta);
      const at = (idOffset + i) * 3;
      projects[at] = s * Math.cos(phi);
      projects[at + 1] = Math.cos(theta);
      projects[at + 2] = s * Math.sin(phi);
    }
  }
}

/** How far a press may move and still be a click, in CSS pixels. */
const CLICK_SLOP = 8;

function makeElement(place: Place, canvas: HTMLElement) {
  const el = document.createElement('button');
  el.type = 'button';
  // The menu and search give the keyboard and screen readers the same places.
  el.tabIndex = -1;
  el.className = `map-name map-name--${place.kind}`;
  el.textContent = place.text;
  // A name lies over the globe, so the wheel and a drag pass through it.
  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault(); // or a trackpad pinch over a name zooms the page
      canvas.dispatchEvent(new WheelEvent('wheel', e));
    },
    { passive: false },
  );
  const down = { x: 0, y: 0 };
  el.addEventListener('pointerdown', (e) => {
    down.x = e.clientX;
    down.y = e.clientY;
    canvas.dispatchEvent(new PointerEvent('pointerdown', e));
  });
  el.addEventListener('click', (e) => {
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) <= CLICK_SLOP) place.go();
  });
  // Pointing at a name is pointing at its project.
  if (place.id !== undefined) {
    const { id } = place;
    el.addEventListener('pointerenter', () => useGlobeStore.getState().setHovered(id));
    el.addEventListener('pointerleave', () => useGlobeStore.getState().setHovered(-1));
  }
  return el;
}

export function useMapNames() {
  const { camera, size, gl } = useThree();
  const total = useGlobeStore((s) => s.totalPoints);

  useEffect(indexPlaces, [total]);

  useFrame(() => {
    const layer = nameLayer.el;
    if (!layer) {
      shown.clear();
      return;
    }
    const { entered, selectedId, activeDomain, tutorialOpen } = useGlobeStore.getState();
    const small = size.width <= 560 || size.height <= 520;
    const on = entered && live.uReveal.value > 0.6 && !(tutorialOpen && small);
    const seen = frame.seen;

    const screen = (at: THREE.Vector3, pull: number) => {
      _p.copy(at).project(camera);
      return {
        x: (_p.x * pull * 0.5 + 0.5) * size.width,
        y: (-_p.y * pull * 0.5 + 0.5) * size.height,
      };
    };
    const facing = (at: THREE.Vector3) => at.dot(_eye.copy(camera.position).sub(at).normalize());

    const now = performance.now();
    if (now >= nextPick) {
      nextPick = now + PICK_EVERY_MS;
      const keep = new Map<string, Place>();
      const boxes: Array<{ x: number; y: number; w: number; h: number }> = [];
      const offer = (place: Place) => {
        const { x, y } = screen(place.at, place.kind === 'region' ? REGION_PULL : 1);
        const w = place.text.length * PER_CHAR[place.kind] + 22;
        const h = HEIGHT[place.kind];
        // Projects hang below their dot.
        const cy = place.kind === 'project' ? y + 23 : y;
        // The panel of an open project covers the left side of a wide screen.
        // On a narrow, upright one it is a sheet over the lower part.
        const wide = size.width > 860 || size.width > size.height;
        const from = selectedId >= 0 && wide ? Math.min(PANEL_PX, size.width * 0.5) : 0;
        const to = selectedId >= 0 && !wide ? size.height * SHEET_FROM : size.height - h;
        if (x < from + w / 2 + EDGE_PX || x > size.width - w / 2 - EDGE_PX || cy < 78 || cy > to) return false;
        if (boxes.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 + GAP_PX && Math.abs(b.y - cy) < (b.h + h) / 2 + GAP_PX))
          return false;
        boxes.push({ x, y: cy, w, h });
        keep.set(place.key, place);
        return true;
      };

      if (selectedId >= 0 && sceneIndex.directionInto(selectedId, _p)) {
        boxes.push({ ...screen(_p.clone(), 1), w: RING_PX, h: RING_PX });
      }
      if (on && selectedId < 0 && seen < REGIONS_UNTIL && activeDomain < 0) {
        for (const p of [...places.regions].sort((a, b) => facing(b.at) - facing(a.at))) {
          if (facing(p.at) > FACING_MIN) offer(p);
        }
      }
      if (on && (seen > CLUSTERS_FROM || activeDomain >= 0)) {
        let left = small ? 7 : 18;
        for (const p of places.clusters) {
          if (left === 0) break;
          if (activeDomain >= 0 && p.region !== activeDomain) continue;
          if (facing(p.at) > FACING_MIN && offer(p)) left--;
        }
      }
      if (on && seen > PROJECTS_FROM) {
        let left = small ? 7 : 18;
        const at = new THREE.Vector3();
        // Everything on screen lies within this angle of the point below the
        // camera. One product per project rules out nearly all of them.
        const distance = camera.position.length();
        const half = Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2));
        const reach = (distance - 1) * half * Math.hypot(1, size.width / size.height) * VIEW_MARGIN;
        const [cx, cy, cz] = _eye.copy(camera.position).divideScalar(distance).toArray();
        const least = Math.cos(Math.min(Math.PI / 2, reach));
        for (let id = 0; id < projects.length / 3 && left > 0; id++) {
          const i = id * 3;
          if (projects[i] * cx + projects[i + 1] * cy + projects[i + 2] * cz < least || id === selectedId) continue;
          at.fromArray(projects, id * 3);
          if (facing(at) < FACING_MIN) continue;
          const text = identityOf(id).name;
          if (!text) continue; // it has not arrived yet
          const place: Place = {
            key: `p${id}`,
            kind: 'project',
            text: text.length > MAX_NAME ? `${text.slice(0, MAX_NAME - 1)}…` : text,
            at: at.clone(),
            id,
            go: () => goToProject(id),
          };
          if (offer(place)) left--;
        }
      }

      for (const [key, entry] of shown) {
        if (keep.has(key)) continue;
        entry.el.classList.remove('is-shown');
        shown.delete(key);
        window.setTimeout(() => entry.el.remove(), FADE_MS);
      }
      for (const [key, place] of keep) {
        if (shown.has(key)) continue;
        const el = makeElement(place, gl.domElement);
        layer.append(el);
        shown.set(key, { place, el });
        requestAnimationFrame(() => el.classList.add('is-shown'));
      }
    }

    for (const { place, el } of shown.values()) {
      const { x, y } = screen(place.at, place.kind === 'region' ? REGION_PULL : 1);
      const drop = place.kind === 'project' ? '13px' : '-50%';
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, ${drop})`;
    }
  });
}
