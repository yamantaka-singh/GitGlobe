import { describe, expect, it } from 'vitest';

import { flicker, FLICKER_MS, light, lightingTime } from './light';
import type { Word } from './word';

interface Change {
  frames: Keyframe[];
  delay: number;
  duration: number;
  rate: number;
  currentTime: number;
  isCancelled: boolean;
}

/** A letter that keeps what it is told to do. `running`: what the page itself has started on it. */
function letter(running: { end: number; at: number } | null = null) {
  const changes: Change[] = [];
  const make = (frames: Keyframe[], delay: number, duration: number, currentTime: number) => {
    const change = {
      frames, delay, duration, currentTime, rate: 1, isCancelled: false,
      effect: { getComputedTiming: () => ({ endTime: delay + duration }) },
      updatePlaybackRate(rate: number) { change.rate = rate; },
      cancel() { change.isCancelled = true; },
    };
    return change;
  };
  const own = running ? [make([], 0, running.end, running.at)] : [];
  return {
    changes,
    own,
    getAnimations: () => own,
    animate: (frames: Keyframe[], { delay = 0, duration = 0 }: { delay?: number; duration?: number }) => {
      const change = make(frames, delay, duration, 0);
      changes.push(change);
      return change;
    },
  };
}

/** GLOBE, of which the page has started to light the G: it needs `gNeeds` more milliseconds. */
function word(gNeeds = 0) {
  const all = [letter({ end: 900, at: 900 - gNeeds }), letter(), letter(), letter(), letter()];
  const elements = { letters: all, o: all[2] } as unknown as Word;
  return { all, o: all[2]!, elements };
}

/** When each letter is fully lit, in milliseconds from now. */
const litAt = (all: ReturnType<typeof word>['all']): number[] =>
  all.map(({ own, changes }) => {
    const [first] = [...own, ...changes];
    return (first!.delay + first!.duration - first!.currentTime) / first!.rate;
  });
const isInOrder = (times: number[]): boolean => times.every((time, i) => i === 0 || time > times[i - 1]!);

describe('lightingTime', () => {
  it('goes by how long the first script took, within bounds', () => {
    expect(lightingTime(2000)).toBeGreaterThan(lightingTime(1500));
    expect(lightingTime(20)).toBeGreaterThanOrEqual(500);
    expect(lightingTime(60_000)).toBeLessThanOrEqual(1600);
  });
});

describe('light', () => {
  it.each([0, 300, 899])('has the letters lit in the order of the word, with %d ms left for the G, and says when', (gNeeds) => {
    for (const wait of [650, 1000, 1600]) {
      const { all, elements } = word(gNeeds);
      const { lasts } = light(elements, wait);
      const times = litAt(all);
      expect(isInOrder(times)).toBe(true);
      expect(lasts).toBeCloseTo(times.at(-1)!, 6);
    }
  });

  it('changes nothing but the light, and takes all of it back when it is stopped', () => {
    const { all, elements } = word();
    light(elements, 900).stop();
    for (const { changes } of all)
      for (const change of changes) {
        expect(change.isCancelled).toBe(true);
        for (const frame of change.frames) expect(Object.keys(frame)).toEqual(['opacity']);
      }
  });
});

describe('flicker', () => {
  const { o } = word();
  flicker(o as unknown as HTMLElement, 100);
  const { frames, delay, duration } = o.changes[0]!;
  const glow = (frame: Keyframe) => Number(frame.opacity) ** 2.2;
  /** When the O flashes, in milliseconds: each time its light falls by a tenth or more. */
  const falls = frames.flatMap((frame, i) => (i > 0 && glow(frames[i - 1]!) - glow(frame) >= 0.1 ? [Number(frame.offset) * duration] : []));

  it('comes after the word is lit, is uneven, and leaves the O lit', () => {
    expect([delay, duration]).toEqual([100, FLICKER_MS]);
    expect([frames[0]!.opacity, frames.at(-1)!.opacity]).toEqual([1, 1]);
    const gaps = falls.slice(1).map((at, i) => at - falls[i]!);
    expect(Math.max(...gaps)).toBeGreaterThan(3 * Math.min(...gaps));
  });

  it('has a dark moment that is long enough to be seen', () => {
    const dark = frames.filter((frame) => Number(frame.opacity) <= 0.1).map((frame) => Number(frame.offset) * duration);
    expect(dark.at(-1)! - dark.at(-2)!).toBeGreaterThan(150);
  });

  it('never flashes more than three times in a second, which is the most that is safe for everyone', () => {
    expect(falls.length).toBeGreaterThanOrEqual(3);
    for (const at of falls) expect(falls.filter((other) => other >= at && other < at + 1000).length).toBeLessThanOrEqual(3);
  });
});
