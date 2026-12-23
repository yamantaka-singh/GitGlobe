import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CameraControls } from '@react-three/drei';
import CameraControlsImpl from 'camera-controls';
import * as THREE from 'three';

import { drift, isOpening, live, startOpening, stopOpening } from '../globe/motion';
import { useGlobeStore } from '../store/useGlobeStore';
import { fly } from './fly';
import {
  DRAG_SPEED,
  FARTHEST,
  NEAREST,
  PINCH_SPEED,
  aimZoom,
  holdTurn,
  stepZoom,
  wheelPixels,
  zoomDone,
  zoomScale,
} from './zoom';

/**
 * The one place that touches the camera, per web3d-scene-architect's Rule 5.
 * Everything else — HUD buttons, the benchmark, and in Phase 5 the agent —
 * goes through `globeCamera`, never through `camera.position` directly.
 */

// Module-scope scratch. Allocating Vector3s inside useFrame is the classic
// source of the sawtooth GC stutter web3d-performance-budget warns about.
const _centroid = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _p = new THREE.Vector3();

/** Wheel events further apart than this, in milliseconds, are separate turns of it. */
const WHEEL_GAP = 120;
const _ray = new THREE.Vector3();
const _end = new THREE.Spherical();

/** Zoomed in further than this, on the scale of `live.uNear`, the globe holds still. */
const STILL_ABOVE = 0.15;

/** Rotate speed at the default framing; scaled down as the camera closes in. */
const BASE_ROTATE_SPEED = 0.55;

/**
 * Flick-to-spin.
 *
 * `camera-controls` rotates by critically-damped convergence onto a target
 * angle, and that target freezes the instant the pointer lifts — measured
 * overshoot past it is exactly zero. So the globe stops dead under your finger
 * instead of carrying on, which is the "it just lands there" in the review.
 * The library has no inertia to switch on: `dampingFactor` and
 * `draggingDampingFactor` are deprecated aliases for the smooth times, not
 * momentum.
 *
 * So the throw is measured here and replayed as a decaying push on the same
 * public `rotate()` the drag itself uses — nothing reaches past the library's
 * API. `rotate()` takes a raw angle rather than a pointer delta, so it does not
 * re-apply `azimuthRotateSpeed`; the coast is already distance-scaled because
 * the velocity is sampled from the angles the globe visibly reached.
 */
/** How fast the globe turns by itself on the map, in radians a second. */
const MAP_DRIFT = 0.014;
/** The same on the first screen, where the globe is there to be looked at. */
const INTRO_DRIFT = 0.035;
/** Velocity decays to ~5% over 3 time constants, so a flick coasts ~1.4s. */
const SPIN_DECAY_TAU = 0.47;
/** Below this the motion is invisible; stopping avoids an endless tail. */
const SPIN_REST = 0.02;
/** A frantic swipe should not turn into a centrifuge. */
const SPIN_MAX = 3.2;

export interface FlyToOptions {
  /** Extra padding on the framing, as a multiple of globe radius. */
  padding?: number;
  /** Skip the transition (used by the benchmark to reset instantly). */
  instant?: boolean;
}

class GlobeCamera {
  controls: CameraControlsImpl | null = null;
  radius = 1;
  /** The canvas, in CSS pixels. */
  screen = { width: 1, height: 1 };
  /** When the last flight set off. Wheel events from before it must not bend it. */
  flownAt = -Infinity;

  get ready() {
    return this.controls !== null;
  }

  /**
   * Scale a framing distance so the globe fits the *narrow* axis.
   *
   * three.js `fov` is the vertical field of view, so every distance below was
   * tuned against a landscape viewport where the horizontal fov is the wider
   * one. Rotate a phone to portrait and the horizontal fov becomes the narrow
   * axis — at 375x812 it collapses from 40° to about 19°, so the radius-1
   * sphere needs a distance of ~6 and was being drawn at 2.6. The result was a
   * globe cropped well past both screen edges with no way to zoom out to it.
   *
   * tan(hFov/2) = tan(vFov/2) * aspect, and distance scales as 1/tan(half),
   * so the correction is exactly 1/aspect. Applying it as a multiplier rather
   * than recomputing from scratch keeps the hand-tuned framing of each caller
   * — including its deliberate slight crop — just measured against the axis
   * that actually constrains the shot.
   */
  private fit(distance: number) {
    const cam = this.controls?.camera as THREE.PerspectiveCamera | undefined;
    if (!cam?.isPerspectiveCamera || !(cam.aspect > 0) || cam.aspect >= 1) return distance;
    return distance / cam.aspect;
  }

  /**
   * Frame a set of unit-sphere directions.
   *
   * The camera target is always derived from real point positions — never from
   * a caller-supplied coordinate. That contract is what makes ADR-006 (the
   * agent emits repo ids, not lat/lon) enforceable rather than aspirational.
   */
  async flyToDirections(dirs: readonly THREE.Vector3[], opts: FlyToOptions = {}) {
    if (!this.controls || dirs.length === 0) return;

    _centroid.set(0, 0, 0);
    for (const d of dirs) _centroid.add(d);
    if (_centroid.lengthSq() < 1e-9) _centroid.copy(dirs[0]); // antipodal set
    _centroid.normalize();

    let spread = 0.04;
    for (const d of dirs) spread = Math.max(spread, _centroid.angleTo(d));

    const altitude = this.fit(this.radius * (1.18 + spread * 1.7 + (opts.padding ?? 0)));
    _eye.copy(_centroid).multiplyScalar(altitude);

    const store = useGlobeStore.getState();
    stopOpening();
    this.flownAt = performance.now();
    store.setCameraBusy(true);
    try {
      await fly(this.controls, _eye, !opts.instant && !store.reducedMotion);
    } finally {
      useGlobeStore.getState().setCameraBusy(false);
    }
  }

  /** Convenience for a single spherical coordinate. */
  async flyToSpherical(theta: number, phi: number, opts?: FlyToOptions) {
    const st = Math.sin(theta);
    _p.set(st * Math.cos(phi), Math.cos(theta), st * Math.sin(phi));
    await this.flyToDirections([_p.clone()], opts);
  }

  /** Far enough that the whole globe shows, with some space around it. */
  private get home() {
    return this.fit(this.radius * 3.15);
  }

  /**
   * From the first screen to the map. The visitor sees the same globe, from the same
   * side, move back into its place.
   */
  open(instant = false) {
    const c = this.controls;
    if (!c) return;
    const camera = c.camera as THREE.PerspectiveCamera;
    const from = c.distance;
    const to = Math.hypot(0.28, 1) * this.home;
    this.flownAt = performance.now();
    if (instant) {
      void c.dollyTo(to, false);
      return;
    }
    const { width, height } = this.screen;
    startOpening(to, camera, { width, height }, (eased) => void c.dollyTo(from + (to - from) * eased, false));
  }

  async reset(instant = false) {
    if (!this.controls) return;
    stopOpening();
    const d = this.home;
    this.flownAt = performance.now();
    useGlobeStore.getState().setCameraBusy(true);
    try {
      await fly(this.controls, _eye.set(0, d * 0.28, d), !instant);
    } finally {
      useGlobeStore.getState().setCameraBusy(false);
    }
  }

  /**
   * The pre-entry framing: far out, slightly above. Instant — this is where the
   * globe already is, not a move the user should see.
   */
  async establish() {
    if (!this.controls) return;
    const d = this.fit(this.radius * 5.4);
    await this.controls.setLookAt(d * 0.34, d * 0.30, d, 0, 0, 0, false);
  }

  /**
   * Used by the benchmark to drive a deterministic orbit.
   *
   * The distance goes through the same aspect fit as every other framing here.
   * Without it the sweep dollied to a raw multiple of the radius, which on a
   * portrait phone — where the horizontal field of view is the narrow one —
   * put the camera inside the cloud and filled the screen with points.
   */
  setOrbitAngle(azimuth: number, polar: number, distance: number) {
    stopOpening();
    this.controls?.rotateTo(azimuth, polar, false);
    this.controls?.dollyTo(this.fit(distance), false);
  }

  /**
   * Save and restore the framing around something that hijacks the camera.
   *
   * The benchmark drives a deterministic sweep and used to simply stop wherever
   * the sweep ended, dumping the user at a random angle and distance with no
   * way back to what they were looking at. Saving here rather than in the
   * benchmark keeps the rule that this class is the only thing that touches the
   * camera.
   */
  private saved: THREE.Vector3 | null = null;

  saveState() {
    if (!this.controls) return;
    this.saved = this.controls.getPosition(new THREE.Vector3());
  }

  async restoreState(smooth = true) {
    if (!this.controls || !this.saved) return;
    const eye = this.saved;
    this.saved = null;
    stopOpening();
    const store = useGlobeStore.getState();
    this.flownAt = performance.now();
    store.setCameraBusy(true);
    try {
      await fly(this.controls, eye, smooth && !store.reducedMotion);
    } finally {
      useGlobeStore.getState().setCameraBusy(false);
    }
  }
}

export const globeCamera = new GlobeCamera();

export function Rig({ radius }: { radius: number }) {
  const ref = useRef<CameraControlsImpl>(null);
  const invalidate = useThree((s) => s.invalidate);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);

  // Throw state. Refs, not store state: this updates every frame and no React
  // subtree needs to re-render because the globe is coasting.
  const spin = useRef({
    dragging: false,
    lastAzimuth: 0,
    lastPolar: 0,
    vAzimuth: 0,   // rad/s, measured over the drag
    vPolar: 0,
  });

  const size = useThree((s) => s.size);
  useEffect(() => {
    globeCamera.radius = radius;
    globeCamera.screen = size;
  }, [radius, size]);

  // The wheel is handled here and not by the library, which eases the distance and
  // not the height, and reads a trackpad pinch as a change of lens.
  const baseDolly = useRef(DRAG_SPEED);
  const wheel = useRef({
    /** Where the zoom is heading, as `aimZoom` gives it, or null at rest. */
    goal: null as number | null,
    /** The distance last asked for. Anything else means something else moved the camera. */
    set: 0,
    /** The cursor, from -1 to 1. */
    x: 0,
    y: 0,
    /** When this turn of the wheel began, and when its last event came. */
    began: 0,
    last: -Infinity,
  });
  useEffect(() => {
    const el = gl.domElement;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const c = ref.current;
      if (!c || e.deltaY === 0) return;
      const w = wheel.current;
      if (e.timeStamp - w.last > WHEEL_GAP) w.began = e.timeStamp;
      w.last = e.timeStamp;
      // A trackpad coasts on after the fingers lift. Those events must not bend a
      // flight that set off since, or undo it. A new turn of the wheel may.
      if (w.began < globeCamera.flownAt) return;
      const box = el.getBoundingClientRect();
      w.x = ((e.clientX - box.left) / box.width) * 2 - 1;
      w.y = 1 - ((e.clientY - box.top) / box.height) * 2;
      if (w.goal === null) w.set = c.getSpherical(_end, true).radius;
      w.goal = aimZoom(w.goal, c.distance / radius, wheelPixels(e));
      spin.current.vAzimuth = spin.current.vPolar = 0;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [gl, radius]);

  useEffect(() => {
    if (!ref.current) return;
    const c = ref.current;
    globeCamera.controls = c;

    c.minDistance = radius * NEAREST;
    c.maxDistance = radius * FARTHEST;
    // A drag with the middle button delivers far more dolly per event than two
    // fingers do, so one speed cannot serve both.
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    // 2.4 was an overcorrection. Pinch genuinely does deliver less dolly per
    // event than a mouse does, so touch still needs more than the mouse
    // value — but at 2.4 a normal pinch crossed most of the zoom range at once,
    // which reads as the zoom animation being too fast rather than as the
    // gesture being responsive.
    baseDolly.current = coarse ? PINCH_SPEED : DRAG_SPEED;
    c.truckSpeed = 0;
    // Governs programmatic transitions (fly-to on select, reset, domain focus)
    // and the settle after a gesture. 0.32 arrives almost immediately, so a
    // fly-to reads as a cut rather than a move; 0.45 lets the eye follow it.
    c.smoothTime = 0.45;
    c.draggingSmoothTime = 0.14;
    // Actual values are set per-frame below, scaled by distance.
    c.azimuthRotateSpeed = BASE_ROTATE_SPEED;
    c.polarRotateSpeed = BASE_ROTATE_SPEED;
    // The globe stays centred: panning it off-axis makes the sphere metaphor
    // fall apart and there is no way back without a reset.
    c.mouseButtons.left = CameraControlsImpl.ACTION.ROTATE;
    c.mouseButtons.right = CameraControlsImpl.ACTION.NONE;
    c.mouseButtons.middle = CameraControlsImpl.ACTION.DOLLY;
    c.mouseButtons.wheel = CameraControlsImpl.ACTION.NONE; // see `wheel` above
    c.touches.one = CameraControlsImpl.ACTION.TOUCH_ROTATE;
    c.touches.two = CameraControlsImpl.ACTION.TOUCH_DOLLY;
    c.touches.three = CameraControlsImpl.ACTION.NONE;

    // Start at the establishing framing, not the working one — the Intro
    // overlay is up, and Start needs somewhere to fly from.
    // A drag begins: stop any existing coast so a new grab takes over cleanly,
    // and seed the sampler with the current angles.
    const onStart = () => {
      const st = spin.current;
      st.dragging = true;
      st.vAzimuth = 0;
      st.vPolar = 0;
      st.lastAzimuth = c.azimuthAngle;
      st.lastPolar = c.polarAngle;
    };
    // A drag ends: whatever velocity was last measured becomes the throw. A tap
    // measures ~0 and therefore coasts nowhere, which is the behaviour we want
    // without needing to distinguish a tap from a drag explicitly.
    const onEnd = () => {
      spin.current.dragging = false;
      // `mouseButtons.left = ROTATE` means even a plain click (0px
      // mousedown->mouseup) runs the library's own drag lifecycle and fires
      // this same 'controlend' — not just real throws. A click also starts a
      // fly-to (see Scene.tsx's pointerup handler) that sets a fresh rotation
      // target the same tick, before this listener runs. Re-anchoring here
      // would stomp that target back onto the pre-transition angle, which is
      // why the globe used to zoom toward a clicked node without ever turning
      // to face it. `cameraBusy` is true for exactly the fly-to's duration.
      if (useGlobeStore.getState().cameraBusy) return;
      // Close the drag lag before coasting.
      //
      // A drag rotates with transition enabled, so the rendered angle
      // (`_spherical`, what `azimuthAngle` reports) trails the commanded one
      // (`_sphericalEnd`) by about `draggingSmoothTime`. The coast rotates with
      // transition *disabled*, which snaps rendered onto commanded — so without
      // this the first coasted frame teleports forward by that whole trailing
      // gap, ~16° after a 2 rad/s flick. Re-anchoring the commanded angle onto
      // the rendered one costs the last few degrees the finger asked for, which
      // the coast immediately replays at the same speed. The globe carries on
      // from where it was actually drawn, which is where the hand let go.
      c.rotateTo(c.azimuthAngle, c.polarAngle, false);
    };
    c.addEventListener('controlstart', onStart);
    c.addEventListener('controlend', onEnd);

    void globeCamera.establish();
    invalidate();
    return () => {
      c.removeEventListener('controlstart', onStart);
      c.removeEventListener('controlend', onEnd);
      globeCamera.controls = null;
    };
  }, [radius, invalidate]);

  // Rotation speed has to fall as the camera approaches the surface.
  //
  // `azimuthRotateSpeed` is an angular rate, so one finger-width of drag turns
  // the globe by the same number of degrees at every distance. Far out that is
  // a gentle nudge; pressed up against the cloud the same drag sweeps the
  // entire visible surface past you, which is the "movement becomes overly
  // sensitive when zoomed in" complaint. Scaling by how far the camera sits
  // between the surface and the default framing keeps the *apparent* speed of
  // the points roughly constant instead.
  useFrame((_, delta) => {
    const c = ref.current;
    if (!c) return;

    // Rotating the camera by θ slides the nearest surface point sideways by
    // R·θ, and from a camera (d − R) away that subtends R·θ/(d − R). Holding
    // the *apparent* speed constant therefore needs θ ∝ (d − R) — exactly the
    // ratio below, normalised to 1 at the default framing.
    //
    // The previous version was `0.18 + 0.82 * ratio`, where the constant was
    // meant to keep the globe draggable at full zoom. It did the opposite: the
    // 0.18 dominates precisely where (d − R) is small, leaving close-up
    // rotation 2-7x too fast at ordinary zoom levels and ~58x at the minimum
    // distance. That floor *was* the "still too sensitive when zoomed in" bug.
    //
    // Nothing is lost by removing it: with a proportional rate, a given drag
    // always moves the surface the same distance across the screen, so it stays
    // just as draggable up close — the angle turned is smaller, but the view
    // moves the same amount, which is the thing the hand is actually judging.
    const span = Math.max(radius * 1.6, 1e-3); // surface -> default framing
    const ratio = (c.distance - radius) / span;
    // Upper clamp: past the default framing the globe is small on screen and a
    // faster-than-base rate would spin it multiple turns in one flick.
    // Lower clamp is a guard against literal zero, not a feel adjustment — it
    // only engages inside 1.03R, closer than the camera normally goes.
    const scale = THREE.MathUtils.clamp(ratio, 0.02, 1);
    c.azimuthRotateSpeed = BASE_ROTATE_SPEED * scale;
    c.polarRotateSpeed = BASE_ROTATE_SPEED * scale;
    // From the distance being travelled to, or a fast pinch runs on an old speed.
    const end = c.getSpherical(_end, true).radius;
    c.dollySpeed = baseDolly.current * zoomScale(end / radius);

    const w = wheel.current;
    if (isOpening()) {
      w.goal = null; // the zoom starts when the globe is in its place
      // A drag may start now. Its throw is measured from here, not from before the move.
      spin.current.lastAzimuth = c.azimuthAngle;
      spin.current.lastPolar = c.polarAngle;
      const { autoRotate, reducedMotion, entered } = useGlobeStore.getState();
      if (autoRotate && !reducedMotion && !spin.current.dragging) c.rotate(Math.min(delta, 0.1) * (entered ? MAP_DRIFT : INTRO_DRIFT) * drift.value, 0, false);
      return;
    }
    if (w.goal !== null && Math.abs(end - w.set) > 1e-9) w.goal = null; // a flight or a pinch took over
    if (w.goal !== null) {
      const from = c.distance / radius;
      const to = stepZoom(from, w.goal, Math.min(delta, 0.1));
      // A hand is turning the globe, or just threw it.
      const { dragging, vAzimuth, vPolar } = spin.current;
      const thrown = dragging || Math.hypot(vAzimuth, vPolar) > SPIN_REST;
      // Zooming in goes where the cursor is. Zooming out only backs away: the globe
      // shrinks from under the cursor, and holding on to a spot would swing it round.
      if (to < from && !thrown && !useGlobeStore.getState().cameraBusy) {
        _ray.set(w.x, w.y, 0.5).applyMatrix4(camera.projectionMatrixInverse).normalize();
        const turn = holdTurn(_ray, from, to, c.azimuthAngle, c.polarAngle);
        if (turn) void c.rotateTo(c.azimuthAngle + turn.azimuth, c.polarAngle + turn.polar, false);
      }
      void c.dollyTo(to * radius, false);
      w.set = c.getSpherical(_end, true).radius;
      if (zoomDone(to, w.goal)) w.goal = null;
      if (!thrown) return; // the wheel has the camera
    }

    const { autoRotate, cameraBusy, reducedMotion, hoveredId, selectedId, activeDomain, entered } =
      useGlobeStore.getState();
    const st = spin.current;

    if (st.dragging) {
      // Sample the throw from the angles the library actually reached, not from
      // raw pointer deltas — that way the distance scaling above, the smoothing,
      // and the polar clamp are all already baked in, and the coast continues at
      // exactly the speed the globe was visibly moving.
      if (delta > 0) {
        const vA = (c.azimuthAngle - st.lastAzimuth) / delta;
        const vP = (c.polarAngle - st.lastPolar) / delta;
        // Light smoothing: one stuttered frame at the moment of release should
        // not decide the whole throw.
        st.vAzimuth = st.vAzimuth * 0.6 + vA * 0.4;
        st.vPolar = st.vPolar * 0.6 + vP * 0.4;
      }
      st.lastAzimuth = c.azimuthAngle;
      st.lastPolar = c.polarAngle;
      return; // the finger is driving; nothing else may touch the camera
    }

    // A fly-to owns the camera outright, and reduced motion means no coasting.
    if (cameraBusy || reducedMotion) {
      st.vAzimuth = 0;
      st.vPolar = 0;
    }

    const speed = Math.hypot(st.vAzimuth, st.vPolar);
    if (speed > SPIN_REST) {
      if (speed > SPIN_MAX) {
        const k = SPIN_MAX / speed;
        st.vAzimuth *= k;
        st.vPolar *= k;
      }
      c.rotate(st.vAzimuth * delta, st.vPolar * delta, false);
      // Exponential decay, framerate-independent: a 120Hz phone and a 60Hz
      // laptop coast for the same wall-clock time.
      const k = Math.exp(-delta / SPIN_DECAY_TAU);
      st.vAzimuth *= k;
      st.vPolar *= k;
      return; // coasting counts as motion; idle rotation waits its turn
    }
    st.vAzimuth = 0;
    st.vPolar = 0;

    if (!autoRotate || cameraBusy || reducedMotion || hoveredId >= 0 || selectedId >= 0) return;

    // A turn by nothing would still count as a change, and have the canvas drawn again.
    if (drift.value === 0) return;
    // Only while the whole globe is in view. Close up, or with one region chosen,
    // turning would carry off what the visitor came to look at.
    if (entered && (activeDomain >= 0 || live.uNear.value > STILL_ABOVE)) return;
    c.rotate(Math.min(delta, 0.1) * (entered ? MAP_DRIFT : INTRO_DRIFT) * drift.value, 0, false);
  });

  return <CameraControls ref={ref} makeDefault />;
}
