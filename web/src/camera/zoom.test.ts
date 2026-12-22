import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { FARTHEST, NEAREST, PINCH_SPEED, aimZoom, holdTurn, stepZoom, wheelPixels, zoomScale } from './zoom';

const FRAME = 1 / 60;

/** A trackpad flick: 45 events, 16 ms apart, rising to `peak` and dying away. */
const flick = (peak: number) =>
  Array.from({ length: 45 }, (_, i) => peak * (i < 9 ? i / 9 : Math.exp(-(i - 9) / 10)));

/** The distance at every frame, one event a frame, then a second to settle. */
function play(from: number, deltas: number[]) {
  const out = [from];
  let goal: number | null = null;
  let distance = from;
  for (const px of [...deltas, ...Array<number>(60).fill(0)]) {
    if (px !== 0) goal = aimZoom(goal, distance, px);
    if (goal !== null) distance = stepZoom(distance, goal, FRAME);
    out.push(distance);
  }
  return out;
}

/** How much the height changes from one frame to the next, as a factor. */
const factors = (d: number[]) => d.slice(1).map((v, i) => (v - 1) / (d[i] - 1));

describe('the wheel', () => {
  it('moves one way only through a whole flick, and never lurches', () => {
    for (const [from, sign] of [[3.15, -1], [NEAREST, 1], [1.4, 1], [1.4, -1]]) {
      for (const f of factors(play(from, flick(80).map((d) => d * sign)))) {
        expect(sign > 0 ? f : 1 / f).toBeGreaterThanOrEqual(1);
        expect(sign > 0 ? f : 1 / f).toBeLessThan(1.06);
      }
    }
  });

  it('does not fall from the whole globe to the ground in one flick', () => {
    expect(play(3.15, flick(80).map((d) => -d)).at(-1)).toBeGreaterThan(NEAREST + 0.05);
  });

  it('turns round at once when the direction changes', () => {
    const d = play(3.15, [...flick(80).map((v) => -v), ...Array<number>(20).fill(60)]);
    const turn = flick(80).length;
    expect(d[turn + 2]).toBeGreaterThan(d[turn]);
  });

  it('counts every event of a frame, however many arrive in it', () => {
    const many = [1, 2, 3, 4].reduce<number>((goal) => aimZoom(goal, 2, -10), aimZoom(null, 2, -10));
    expect(many).toBeCloseTo(aimZoom(null, 2, -50));
  });

  it('takes about nine notches of a mouse from the whole globe to the ground', () => {
    let distance = 3.15;
    let notches = 0;
    while (distance > NEAREST + 1e-3 && notches < 100) {
      distance = play(distance, [-120]).at(-1)!;
      notches++;
    }
    expect(notches).toBeGreaterThanOrEqual(6);
    expect(notches).toBeLessThanOrEqual(10);
  });

  it('stays between the ground and the far end', () => {
    expect(play(1.2, Array<number>(200).fill(-400)).at(-1)).toBeCloseTo(NEAREST, 3);
    expect(play(5, Array<number>(200).fill(400)).at(-1)).toBeCloseTo(FARTHEST, 1);
  });

  it('reads lines as well as pixels, and a trackpad pinch as more than a scroll', () => {
    const px = wheelPixels({ deltaY: 3, deltaMode: 0, ctrlKey: false });
    expect(px).toBe(3);
    expect(wheelPixels({ deltaY: 3, deltaMode: 1, ctrlKey: false })).toBeGreaterThan(px * 10);
    expect(wheelPixels({ deltaY: 3, deltaMode: 0, ctrlKey: true })).toBeGreaterThan(px * 2);
  });
});

describe('holdTurn', () => {
  const camera = new THREE.PerspectiveCamera(40, 1.6, 0.01, 100);
  const look = (distance: number, azimuth: number, polar: number) => {
    camera.position.setFromSphericalCoords(distance, polar, azimuth);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
  };
  const rayAt = (x: number, y: number) =>
    new THREE.Vector3(x, y, 0.5).applyMatrix4(camera.projectionMatrixInverse).normalize();
  const groundAt = (x: number, y: number) => {
    const ray = new THREE.Ray(camera.position.clone(), new THREE.Vector3(x, y, 0.5).unproject(camera).sub(camera.position).normalize());
    return ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
  };

  it('keeps the spot under the cursor there through a whole zoom in', () => {
    for (const [x, y] of [[0, 0], [0.25, 0.3], [-0.3, -0.4], [0.35, -0.1]]) {
      let [azimuth, polar] = [0.3, 1.25];
      look(3.15, azimuth, polar);
      const spot = groundAt(x, y)!;
      let distance = 3.15;
      while (distance > NEAREST) {
        const next = Math.max(NEAREST, 1 + (distance - 1) * 0.96);
        const turn = holdTurn(rayAt(x, y), distance, next, azimuth, polar)!;
        expect(Math.hypot(turn.azimuth, turn.polar)).toBeLessThan(0.08);
        azimuth += turn.azimuth;
        polar += turn.polar;
        distance = next;
        look(distance, azimuth, polar);
        const seen = spot.clone().project(camera);
        expect(seen.x).toBeCloseTo(x, 6);
        expect(seen.y).toBeCloseTo(y, 6);
      }
    }
  });

  it('turns nothing when the distance does not change', () => {
    const turn = holdTurn(rayAt(0.3, 0.2), 2, 2, 1, 1.2)!;
    expect(turn.azimuth).toBeCloseTo(0);
    expect(turn.polar).toBeCloseTo(0);
  });

  it('holds nothing off the globe, near its edge or at a pole', () => {
    expect(holdTurn(rayAt(0.9, 0.9), 3.15, 3, 0, 1.25)).toBeNull();
    const edge = Math.asin(0.99 / 3.15);
    expect(holdTurn(new THREE.Vector3(Math.sin(edge), 0, -Math.cos(edge)), 3.15, 3, 0, 1.25)).toBeNull();
    expect(holdTurn(rayAt(0, 0), 3.15, 3, 0, 0.05)).toBeNull();
  });
});

describe('zoomScale', () => {
  it('takes an even share off the height for the same pinch, near and far', () => {
    const pinch = (d: number) => d * 0.95 ** (4 * PINCH_SPEED * zoomScale(d));
    const shares = [3.15, 2, 1.5, 1.2, 1.1].map((d) => (pinch(d) - 1) / (d - 1));
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThan(0.06);
  });
});
