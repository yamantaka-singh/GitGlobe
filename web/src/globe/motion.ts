import { useFrame, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';

import { useGlobeStore } from '../store/useGlobeStore';
import { ARRIVAL_SECONDS, arrivalView, inTheWord, OPENING_SECONDS, openingEase, type View, viewBetween } from './opening';

/**
 * Values that move, shared by every material on the globe.
 *
 * Each is one uniform object handed to several materials, so easing it here
 * moves the planet, the dots and the lines together.
 */
export const live = {
  /** 0-1: rifts open across a bare ball and the lands come up between them. */
  uReveal: { value: 0 },
  /** 0-1: one region is chosen and the others step back. */
  uRegion: { value: 0 },
  /** 0-1: a project is open and the other dots step back. */
  uQuiet: { value: 0 },
  /** 0-1: lines grow out of the open project. */
  uGrow: { value: 1 },
  /** 0-1: the ring closes onto a newly marked dot. */
  uPop: { value: 1 },
  /** Dot scale: the framing below magnifies the globe, a short window shrinks it. */
  uView: { value: 1 },
  /** 0 with the whole globe in view, 1 down among the projects. */
  uNear: { value: 0 },
};

/**
 * 0-1: how much the camera and the rubble drift on their own. While the map
 * loads they stand still. The page stops now and then while it unpacks the map, and a moving
 * galaxy would show every stop.
 */
export const drift = { value: 0 };

const DRIFT_SECONDS = 2;
const REVEAL_SECONDS = 3.4;
const GROW_SECONDS = 0.9;
const POP_SECONDS = 0.45;

const ease = (u: { value: number }, target: number, rate: number, dt: number) => {
  u.value += (target - u.value) * (1 - Math.exp(-rate * dt));
};

export function useGlobeMotion(ready: boolean) {
  useEffect(
    () =>
      useGlobeStore.subscribe((s, prev) => {
        if (s.selectedId !== prev.selectedId) {
          live.uPop.value = 0;
        } else if (s.hoveredId !== prev.hoveredId && s.selectedId < 0) {
          live.uPop.value = 0;
        }
      }),
    [],
  );

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1); // a tab coming back must not skip the motion
    const { reducedMotion, activeDomain, selectedId, revealed, settled, isQuick, isSlow } = useGlobeStore.getState();
    // The lands wait until the globe sets off, also after "Try again".
    const opens = ready && revealed;
    if (!revealed) live.uReveal.value = 0;
    // Drifting asks for every frame, which a slow phone cannot spare while the first screen comes in.
    const drifts = isSlow ? settled : revealed;
    drift.value = drifts ? Math.min(1, drift.value + dt / DRIFT_SECONDS) : 0;
    if (reducedMotion) {
      live.uReveal.value = opens ? 1 : 0;
      live.uRegion.value = activeDomain >= 0 ? 1 : 0;
      live.uQuiet.value = selectedId >= 0 ? 1 : 0;
      live.uGrow.value = live.uPop.value = 1;
      return;
    }
    if (opens) live.uReveal.value = isQuick ? 1 : Math.min(1, live.uReveal.value + dt / REVEAL_SECONDS);
    ease(live.uRegion, activeDomain >= 0 ? 1 : 0, 6, dt);
    ease(live.uQuiet, selectedId >= 0 ? 1 : 0, 6, dt);
    live.uGrow.value = Math.min(1, live.uGrow.value + dt / GROW_SECONDS);
    live.uPop.value = Math.min(1, live.uPop.value + dt / POP_SECONDS);
  });
}

// ---------------------------------------------------------------- framing

/**
 * The part of the camera's image that reaches the screen.
 *
 * The first screen sets the globe beside the text, and an open project on a
 * phone sits above its sheet. Both slide and scale the image, not the camera, so
 * every flight and drag still works around the globe's centre.
 */
export const frame = {
  x: 0,
  y: 0,
  scale: 1,
  /** The globe's radius on the map, as a share of the screen's short side. */
  seen: 0,
};

interface Move {
  from: View;
  to: View;
  share: number;
  seconds: number;
  /** A frame that comes later than this many seconds counts as this long. */
  maxStep: number;
  view: (from: View, to: View, share: number) => View;
  /** Moves the camera along, where the move needs that. */
  dolly?: (share: number) => void;
}

/** The move into the first screen, or from there to the map, while it lasts. */
let opening: Move | null = null;
/** Whether the globe has left the loading screen. */
let hasArrived = false;

/** How large the globe is on the screen at scale 1, seen from `distance`: its radius as a share of the short side. */
function sizeFrom(distance: number, fov: number, w: number, h: number) {
  return h / 2 / Math.tan((fov * Math.PI) / 360) / Math.sqrt(Math.max(distance * distance - 1, 1e-6)) / Math.min(w, h);
}

/**
 * Backs the globe away from where the first screen has it. `dolly` moves the camera with
 * it, so that the map ends up seen from `distance`. The size on the screen makes up for
 * the camera, which on its own would bring the globe nearer.
 */
export function startOpening(distance: number, camera: THREE.PerspectiveCamera, size: { width: number; height: number }, dolly: (eased: number) => void) {
  const { width: w, height: h } = size;
  opening = {
    from: { cx: cur.cx, cy: cur.cy, size: cur.scale * sizeFrom(camera.position.length(), camera.fov, w, h) },
    to: { cx: 0.5, cy: 0.5, size: sizeFrom(distance, camera.fov, w, h) },
    share: 0,
    seconds: OPENING_SECONDS,
    maxStep: 0.05,
    view: (from, to, share) => viewBetween(from, to, openingEase(share)),
    dolly: (share) => dolly(openingEase(share)),
  };
}

/** Anything else that moves the camera ends the move. The globe then goes on from where it is. */
export function stopOpening() {
  opening = null;
}

export const isOpening = () => opening !== null;

/** Where the globe's centre is now, as a share of the screen, on its way to the target. */
const cur = { cx: 0.5, cy: 0.5, scale: 1 };

/** Globe radius on the first screen at scale 1, as a share of the short side. */
const INTRO_RADIUS = 0.235;
const NARROW = 860;

/** Below this height the globe is drawn small, and its dots shrink with it. */
const FULL_HEIGHT = 850;

function targetFrame(w: number, h: number) {
  const store = useGlobeStore.getState();
  if (store.entered) {
    if (store.selectedId < 0) return { cx: 0.5, cy: 0.5, scale: 1 };
    // Keep the open project in the middle of the space its panel leaves.
    if (h > w && w <= NARROW) return { cx: 0.5, cy: 0.36, scale: 1 };
    return { cx: 0.5 + Math.min(0.23, 192 / w), cy: 0.5, scale: 1 };
  }
  const base = INTRO_RADIUS * Math.min(w, h);
  // While loading: a bare ball in the place of the O.
  if (!store.revealed && !store.loadError && !store.isQuick) {
    const { cx, cy, size } = inTheWord(w, h);
    return { cx, cy, scale: size / INTRO_RADIUS };
  }
  if (h > w) {
    // A horizon under the words, running off the bottom. The words need about
    // 290px however short the screen is.
    const r = Math.min(0.72 * w, 0.37 * h);
    return { cx: 0.5, cy: Math.max(0.4, 290 / h) + r / h, scale: r / base };
  }
  // Beside the words, running off the right. Past 1600px the words stop moving
  // outward, so the globe does too.
  const r = Math.min(0.6 * h, 0.42 * w);
  return { cx: 0.5 + 0.33 * Math.min(1, 1600 / w), cy: 0.58, scale: r / base };
}

/** Points the camera at `frame`, or at a small window inside it for picking. */
export function applyFrame(cam: THREE.PerspectiveCamera, w: number, h: number, px = 0, py = 0, pw = w, ph = h) {
  const k = 1 / frame.scale;
  cam.setViewOffset(w, h, frame.x + px * k, frame.y + py * k, pw * k, ph * k);
}

export function useFraming() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);

  const invalidate = useThree((s) => s.invalidate);
  const attempt = useGlobeStore((s) => s.loadAttempt);
  const isQuick = useGlobeStore((s) => s.isQuick);
  const { width, height } = size;
  useEffect(() => {
    // Start in place, also when the window changes or the load starts over: only the
    // arrival, opening the map and opening a project travel. Not `size` itself: it is a new
    // object each time the canvas is set up, as when the planet sets off, and the planet
    // would be there at once.
    if (opening && !opening.dolly) opening = null; // an arrival knows only the old window
    const t = targetFrame(width, height);
    cur.cx = t.cx;
    cur.cy = t.cy;
    cur.scale = t.scale;
    invalidate();
  }, [width, height, attempt, isQuick, invalidate]);

  useFrame((_, delta) => {
    const { width: w, height: h } = size;
    // The globe's radius on screen, as a share of the short side.
    const d = camera.position.length();
    const seen = sizeFrom(d, camera.fov, w, h);
    const { revealed, entered, reducedMotion, isQuick } = useGlobeStore.getState();
    if (revealed && !hasArrived && !entered && !reducedMotion && !isQuick) {
      const { cx, cy, scale } = targetFrame(w, h);
      const from = { cx: cur.cx, cy: cur.cy, size: cur.scale * seen };
      // A slow phone has to be there on time too: heavy work waits for the end of it.
      opening = { from, to: { cx, cy, size: scale * seen }, share: 0, seconds: ARRIVAL_SECONDS, maxStep: 0.12, view: (a, b, share) => arrivalView(a, b, share, w / h) };
    }
    hasArrived = revealed;
    if (opening) {
      // The camera is where the last frame sent it, so the size goes with that.
      const view = opening.view(opening.from, opening.to, opening.share);
      cur.cx = view.cx;
      cur.cy = view.cy;
      cur.scale = view.size / seen;
      if (opening.share >= 1) opening = null;
      else {
        opening.share = Math.min(1, opening.share + Math.min(delta, opening.maxStep) / opening.seconds);
        opening.dolly?.(opening.share);
      }
    } else {
      const t = targetFrame(w, h);
      const k = reducedMotion ? 1 : 1 - Math.exp(-4.5 * Math.min(delta, 0.1));
      cur.cx += (t.cx - cur.cx) * k;
      cur.cy += (t.cy - cur.cy) * k;
      cur.scale += (t.scale - cur.scale) * k;
    }
    frame.scale = cur.scale;
    frame.x = w / 2 - (cur.cx * w) / cur.scale;
    frame.y = h / 2 - (cur.cy * h) / cur.scale;
    live.uView.value = cur.scale * Math.min(1, h / FULL_HEIGHT);

    // Depth precision goes with the near plane. A fixed near of 0.0001, needed
    // to zoom right up to the dots, left errors larger than the gap between the
    // dots and the ball at every other distance, and the two flickered.
    frame.seen = seen;
    live.uNear.value = THREE.MathUtils.smoothstep(seen, 0.6, 1.4);
    camera.near = Math.max(0.0001, (d - 1) * 0.1);
    camera.far = d + 2;
    applyFrame(camera, w, h); // also rebuilds the projection
  }, -1);
}
