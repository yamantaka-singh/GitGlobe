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
  return { letters, elements: letters as unknown as HTMLElement[] };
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
    const { letters, elements } = word();
    lightAll(elements).complete();
    expect(letters.map((l) => l.changes.map((change) => change.duration))).toEqual([[0], [0], [0], [0]]);
  });
});

describe('light', () => {
  it('spreads the two letters in the middle over the wait, each starting before the last one is lit', () => {
    const { letters, elements } = word();
    light(elements, 2000, true);
    expect(letters.map((l) => l.changes.length)).toEqual([0, 1, 1, 0]);
    const [l, b] = [letters[1]!.changes[0]!, letters[2]!.changes[0]!];
    expect(l.delay).toBe(0);
    expect(b.delay).toBeGreaterThan(0);
    expect(b.delay).toBeLessThan(l.duration);
    expect(b.delay + b.duration).toBeCloseTo(2000);
  });

  it('changes nothing but the light, so that a missing picture is not seen', () => {
    const { letters, elements } = word();
    light(elements, 900, false).complete();
    for (const { changes } of letters)
      for (const { frames } of changes) for (const frame of frames) expect(Object.keys(frame)).toEqual(['opacity']);
  });

  it('lights the first one too when the word was dark again', () => {
    const { letters, elements } = word();
    light(elements, 900, false);
    expect(letters[0]!.changes).toHaveLength(1);
  });

  it('completes the word when the map is here, however much was left to light', () => {
    const { letters, elements } = word();
    const lights = light(elements, 4000, true);
    letters[2]!.changes[0]!.currentTime = 1000;
    lights.complete();
    const third = letters[2]!.changes[0]!;
    const last = letters[3]!.changes[0]!;
    expect((4000 - 1000) / third.rate).toBeLessThanOrEqual(last.duration + 1);
    lights.stop();
    for (const { changes } of letters) for (const change of changes) expect(change.isCancelled).toBe(true);
  });
});
