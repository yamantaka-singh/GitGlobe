import type CameraControls from 'camera-controls';
import type { Vector3 } from 'three';

/**
 * Moves the camera to `eye`, looking at the globe's centre, by the short way round.
 *
 * The library counts every full turn a visitor makes, but gives a flight an end
 * within half a turn of zero. So after ten turns of the globe, a flight home
 * unwound all ten. `normalizeRotations` drops the full turns without moving the
 * picture. Before the flight it lets the library see that it may already be there,
 * and after it picks the nearer side, both before the next frame is drawn.
 */
export function fly(controls: CameraControls, eye: Vector3, smooth: boolean): Promise<void> {
  controls.normalizeRotations();
  const arrival = controls.setLookAt(eye.x, eye.y, eye.z, 0, 0, 0, smooth);
  controls.normalizeRotations();
  return arrival;
}
