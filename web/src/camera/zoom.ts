import * as THREE from 'three';

/**
 * Zooming by height.
 *
 * The control library changes the distance to the globe's *centre* by the same
 * share for every notch of the wheel. From far off that feels right. Near the
 * ground nearly all of that distance is globe, so three notches fell from the
 * whole planet to the dirt. What the eye judges is the height above the ground,
 * so everything here works in the logarithm of that height: equal steps look equal.
 *
 * Distances are in globe radii from the centre.
 */

/** As close as the camera comes. A town of five hundred projects then shows a few
    dozen of them, well apart. */
export const NEAREST = 1.06;
export const FARTHEST = 9;

const height = (distance: number) => Math.log(Math.max(distance, 1.001) - 1);
const LOWEST = height(NEAREST);
const HIGHEST = height(FARTHEST);

// ------------------------------------------------------------------ the wheel

/** Wheel travel that changes the height by a factor of e, in pixels. */
const PX_PER_E = 300;
/** How far the goal may run ahead of the picture. One notch of a mouse just fits.
    A flick sends thousands of pixels in under a second, and this turns the surplus
    into a steady glide. */
const LEAD = 0.4;
/** Share of the way to the goal covered per second. */
const EASE = 7;
/** What a mouse that counts in lines means by one, in pixels. */
const LINE_PX = 40;
/** Pinching on a trackpad sends far smaller numbers than scrolling on it. */
const PINCH_GAIN = 5;

export function wheelPixels(e: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>): number {
  return e.deltaY * (e.deltaMode === 0 ? 1 : LINE_PX) * (e.ctrlKey ? PINCH_GAIN : 1);
}

/** The new goal after a turn of the wheel. `goal` is the current one, or null at rest. */
export function aimZoom(goal: number | null, distance: number, px: number): number {
  const now = height(distance);
  const from = goal ?? now;
  // Turning back starts from the picture, not from a goal it never reached.
  const next = ((from - now) * px < 0 ? now : from) + px / PX_PER_E;
  return THREE.MathUtils.clamp(THREE.MathUtils.clamp(next, now - LEAD, now + LEAD), LOWEST, HIGHEST);
}

/** The distance one frame later. */
export function stepZoom(distance: number, goal: number, dt: number): number {
  const now = height(distance);
  return 1 + Math.exp(now + (goal - now) * (1 - Math.exp(-EASE * dt)));
}

/** Close enough to the goal to stop. */
export const zoomDone = (distance: number, goal: number) => Math.abs(height(distance) - goal) < 1e-3;

// ------------------------------------------------- zooming in where the cursor is

/** A spot seen flatter than this, as the cosine of its slant, is not held. Out there
    a small zoom moves it a long way round the globe. */
const MIN_FACING = 0.5;
/** Longitude means little near a pole, so nothing is held there. */
const NEAR_POLE = 0.97;

const near = new THREE.Vector3();
const far = new THREE.Vector3();

/** Where a ray from the camera meets the globe, with z pointing at the camera. */
function spotInView(ray: THREE.Vector3, distance: number, out: THREE.Vector3) {
  const b = ray.z * distance;
  const facing = b * b - distance * distance + 1;
  if (b >= 0 || facing < MIN_FACING * MIN_FACING) return false;
  out.copy(ray).multiplyScalar(-b - Math.sqrt(facing));
  out.z += distance;
  return true;
}

/**
 * How far to turn so that the spot under the cursor is still there after the
 * distance changes. Null when there is nothing to hold.
 *
 * Worked out exactly, from this frame's own numbers. Measuring where the spot went
 * and correcting for it reads a picture one frame old, and from about one radius up
 * those corrections grow until the globe spins.
 *
 * @param ray unit vector from the camera through the cursor, in the camera's space
 */
export function holdTurn(ray: THREE.Vector3, from: number, to: number, azimuth: number, polar: number) {
  if (!spotInView(ray, from, near) || !spotInView(ray, to, far)) return null;

  // The spot on the globe: its height on the axis, and its longitude.
  const y = near.y * Math.sin(polar) + near.z * Math.cos(polar);
  if (Math.abs(y) > NEAR_POLE) return null;
  const longitude = azimuth + Math.atan2(near.x, near.z * Math.sin(polar) - near.y * Math.cos(polar));

  // The tilt that puts that height at the cursor again, then the turn that brings
  // the longitude round to it.
  const reach = Math.hypot(far.y, far.z);
  if (Math.abs(y) > reach) return null;
  const middle = Math.atan2(far.y, far.z);
  const swing = Math.acos(y / reach);
  const tilt = Math.abs(middle + swing - polar) < Math.abs(middle - swing - polar) ? middle + swing : middle - swing;
  if (tilt <= 0 || tilt >= Math.PI) return null;
  const turn = longitude - Math.atan2(far.x, far.z * Math.sin(tilt) - far.y * Math.cos(tilt)) - azimuth;
  return { azimuth: Math.atan2(Math.sin(turn), Math.cos(turn)), polar: tilt - polar };
}

// ---------------------------------------------------------------- the library's

/** The library's own speed setting, for a middle-button drag and for two fingers. */
export const DRAG_SPEED = 0.5;
export const PINCH_SPEED = 1.5;

/** The framing the speeds were tuned at. */
const HOME = 3.15;
const share = (distance: number) => (distance - 1) / distance;

/** Multiplies the library's zoom speed at a given distance. */
export function zoomScale(distance: number): number {
  return Math.min(1.2, share(Math.max(distance, 1.001)) / share(HOME));
}
