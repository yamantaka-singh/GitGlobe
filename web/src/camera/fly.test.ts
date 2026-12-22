import CameraControls from 'camera-controls';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { fly } from './fly';

const TURN = Math.PI * 2;
const FRAME = 1 / 60;

/** The real library, after a visitor turned the globe `turns` times round. */
function turned(turns: number) {
  const c = new CameraControls(new THREE.PerspectiveCamera(40, 1.6, 0.01, 100));
  void c.setLookAt(0, 0.88, 3.15, 0, 0, 0, false);
  c.rotate(turns * TURN, 0, false);
  c.update(FRAME);
  return c;
}

/** Radians travelled round the globe until the flight has arrived. */
async function travel(c: CameraControls, eye: THREE.Vector3) {
  let arrived = false;
  void fly(c, eye, true).then(() => (arrived = true));
  let sum = 0;
  // Measured on what is drawn: the call itself may count the turns afresh.
  const drawn = () => new THREE.Vector3().setFromSphericalCoords(1, c.polarAngle, c.azimuthAngle);
  let before = drawn();
  for (let i = 0; i < 600 && !arrived; i++) {
    c.update(FRAME);
    const now = drawn();
    sum += now.angleTo(before);
    before = now;
    await Promise.resolve();
  }
  return { sum, arrived, at: c.getPosition(new THREE.Vector3()) };
}

const at = (degrees: number) =>
  new THREE.Vector3().setFromSphericalCoords(3, 1.3, THREE.MathUtils.degToRad(degrees));

describe('fly', () => {
  beforeAll(() => {
    // The library makes two of these as it starts, for the page it is not on here.
    vi.stubGlobal('DOMRect', class {});
    CameraControls.install({ THREE });
  });

  it.each([10, 100, -10, -100, 10.4, -7.7])('does not unwind %d turns on the way home', async (turns) => {
    const home = new THREE.Vector3(0, 0.88, 3.15);
    const flight = await travel(turned(turns), home);
    expect(flight.arrived).toBe(true);
    expect(flight.sum).toBeLessThan(Math.PI * 1.05);
    expect(flight.at.distanceTo(home)).toBeLessThan(0.01);
  });

  it('takes the short way across the back of the globe', async () => {
    const c = new CameraControls(new THREE.PerspectiveCamera(40, 1.6, 0.01, 100));
    const from = at(170);
    void c.setLookAt(from.x, from.y, from.z, 0, 0, 0, false);
    c.update(FRAME);
    const flight = await travel(c, at(-170));
    expect(flight.arrived).toBe(true);
    expect(flight.sum).toBeLessThan(THREE.MathUtils.degToRad(25));
  });

  it('arrives when it is there already, or nobody could use the map again', async () => {
    const c = turned(10);
    const flight = await travel(c, c.getPosition(new THREE.Vector3()));
    expect(flight.arrived).toBe(true);
    expect(flight.sum).toBeLessThan(0.01);
  });

  it('cuts there at once without a transition', async () => {
    const c = turned(10);
    await fly(c, at(40), false);
    c.update(FRAME);
    expect(c.getPosition(new THREE.Vector3()).distanceTo(at(40))).toBeLessThan(1e-6);
  });
});
