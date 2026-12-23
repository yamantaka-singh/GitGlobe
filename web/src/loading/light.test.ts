import { describe, expect, it } from 'vitest';

import { expectedWait, light, lightAll } from './light';

/** A letter that keeps what it is told to do. */
function letter() {
  const changes: { frames: Keyframe[]; delay: number; duration: number; rate: number; currentTime: number; isCancelled: boolean }[] = [];
  return {
    changes,
    animate: (frames: Keyframe[], { delay = 0, duration = 0 }: { delay?: number; duration?: number }) => {
      const change = {
        frames, delay, duration, rate: 1, currentTime: 0, isCancelled: false,
        effect: { getComputedTiming: () => ({ endTime: delay + duration }) },
        updatePlaybackRate(rate: number) { change.rate = rate; },
        cancel() { change.isCancelled = true; },
      };
      changes.push(change);
      return change;
    },
  };
}
const word = () => {
  const letters = [letter(), letter(), letter(), letter()];
  const o = letter();
  return { letters, o, elements: { letters: letters as unknown as HTMLElement[], o: o as unknown as HTMLElement } };
};

describe('expectedWait', () => {
  it('goes by how long the first script took, within bounds', () => {
    expect(expectedWait(1000)).toBeGreaterThan(700);
    expect(expectedWait(2000)).toBeGreaterThan(expectedWait(1000));
    expect(expectedWait(20)).toBeGreaterThanOrEqual(500);
    expect(expectedWait(60_000)).toBeLessThanOrEqual(4000);
  });
});

describe('lightAll', () => {
  it('has the whole word lit at once', () => {
    const { letters, o, elements } = word();
    lightAll(elements).complete();
    expect([...letters, o].map((l) => l.changes.map((change) => change.duration))).toEqual([[0], [0], [0], [0], [0]]);
  });
});

describe('light', () => {
  const [, l, b, e] = [0, 1, 2, 3];

  it('spreads L, B and E over the wait, each starting before the last one is lit', () => {
    const { letters, o, elements } = word();
    light(elements, 2000);
    expect(letters.map((letter) => letter.changes.length)).toEqual([0, 1, 1, 1]); // the page lights the G
    const starts = [l!, b!, e!].map((i) => letters[i]!.changes[0]!);
    expect(starts[0]!.delay).toBe(0);
    for (let i = 1; i < starts.length; i++) {
      expect(starts[i]!.delay).toBeGreaterThan(starts[i - 1]!.delay);
      expect(starts[i]!.delay).toBeLessThan(starts[i - 1]!.delay + starts[i - 1]!.duration);
    }
    expect(starts[2]!.delay + starts[2]!.duration).toBeCloseTo(2000);
    expect(o.changes).toHaveLength(0);
  });

  it('lights the O last, when the map is here, however much was left to light', () => {
    const { letters, o, elements } = word();
    const lights = light(elements, 4000);
    letters[3]!.changes[0]!.currentTime = 1000;
    lights.complete();
    const last = letters[3]!.changes[0]!;
    expect((4000 - 1000) / last.rate).toBeLessThanOrEqual(o.changes[0]!.delay + o.changes[0]!.duration);
    expect(o.changes[0]!.frames.at(-1)).toEqual({ opacity: 1 });
  });

  it('lets the O go for the planet, and takes all of it back when it is stopped', () => {
    const { letters, o, elements } = word();
    const lights = light(elements, 900);
    lights.complete();
    lights.makeWay();
    expect(o.changes.at(-1)!.frames.at(-1)).toEqual({ opacity: 0 });
    lights.stop();
    for (const { changes } of [...letters, o]) for (const change of changes) expect(change.isCancelled).toBe(true);
  });

  it('changes nothing but the light, so that a missing picture is not seen', () => {
    const { letters, o, elements } = word();
    const lights = light(elements, 900);
    lights.complete();
    lights.makeWay();
    for (const { changes } of [...letters, o])
      for (const { frames } of changes) for (const frame of frames) expect(Object.keys(frame)).toEqual(['opacity']);
  });
});
