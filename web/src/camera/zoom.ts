/**
 * Zooming by height.
 *
 * The control library shrinks the distance to the globe's *centre* by the same
 * share for every notch of the wheel. From far off that feels right. Near the
 * ground nearly all of that distance is globe, so three notches fell from the
 * whole planet to the dirt. What the eye judges is the height above the ground,
 * so the speed is scaled to change that by an even share instead.
 */

/** As close as the camera comes, in globe radii from the centre. A town of five
    hundred projects then shows a few dozen of them, well apart. */
export const NEAREST = 1.06;
export const FARTHEST = 9;

/** The library's own speed setting, for a wheel or trackpad and for a pinch. */
export const WHEEL_SPEED = 0.5;
export const PINCH_SPEED = 1.5;

/** The framing the speeds were tuned at. */
const HOME = 3.15;
const share = (distance: number) => (distance - 1) / distance;

/** Multiplies the library's zoom speed at a given distance. */
export function zoomScale(distance: number): number {
  return Math.min(1.2, share(Math.max(distance, 1.001)) / share(HOME));
}
