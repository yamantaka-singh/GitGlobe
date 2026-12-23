import { describe, expect, it } from 'vitest';

import { expectedWait, light, lightAll, type Word } from './light';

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
    const { all, elements } = word();
    expect(lightAll(elements).complete()).toBe(0);
    expect(all.map((l) => l.changes.map((change) => change.duration))).toEqual([[0], [0], [0], [0], [0]]);
  });
});

describe('light', () => {
  it.each([0, 300, 899])('has the letters lit in the order of the word, with %d ms left for the G', (gNeeds) => {
    for (const wait of [650, 1000, 4000]) {
      const { all, elements } = word(gNeeds);
      light(elements, wait);
      expect(isInOrder(litAt(all))).toBe(true);
    }
  });

  it.each([0, 200, 899])('keeps that order when the map is here early, and says how long it takes', (gNeeds) => {
    const { all, elements } = word(gNeeds);
    const lights = light(elements, 4000);
    const needs = lights.complete();
    const times = litAt(all);
    expect(isInOrder(times.filter((time) => time > 0))).toBe(true);
    expect(Math.max(...times)).toBeLessThanOrEqual(needs + 1);
    expect(needs).toBeLessThanOrEqual(600);
  });

  it('does not wait when the whole word is lit', () => {
    const { all, elements } = word();
    const lights = light(elements, 1000);
    for (const { changes } of all) for (const change of changes) change.currentTime = 5000;
    expect(lights.complete()).toBe(0);
  });

  /** When the O flashes, in milliseconds: each time its light falls by a tenth or more. */
  function flashes() {
    const { o, elements } = word();
    const lights = light(elements, 900);
    const before = [...o.changes];
    lights.flicker();
    lights.charge();
    const parts = o.changes.slice(before.length);
    const glow = (frame: Keyframe) => Number(frame.opacity) ** 2.2;
    let from = 0;
    const falls: number[] = [];
    for (const { frames, duration } of parts) {
      frames.forEach((frame, i) => {
        if (i > 0 && glow(frames[i - 1]!) - glow(frame) >= 0.1) falls.push(from + Number(frame.offset) * duration);
      });
      from += duration;
    }
    return { falls, parts, whole: from };
  }

  it('flickers the O unevenly, and has it draw breath before it bursts', () => {
    const { falls, parts, whole } = flashes();
    expect(whole).toBeGreaterThan(1100);
    expect(parts[0]!.frames.at(-1)!.opacity).toBe(1); // it stays lit until the planet is there
    expect(Math.min(...parts[1]!.frames.map((frame) => Number(frame.opacity)))).toBeLessThan(0.3);
    expect(parts[1]!.frames.at(-1)!.opacity).toBe(1);
    const gaps = falls.slice(1).map((at, i) => at - falls[i]!);
    expect(Math.max(...gaps)).toBeGreaterThan(3 * Math.min(...gaps));
  });

  it('never flashes more than three times in a second, which is the most that is safe for everyone', () => {
    const { falls } = flashes();
    for (const at of falls) expect(falls.filter((other) => other >= at && other < at + 1000).length).toBeLessThanOrEqual(3);
  });

  it('changes nothing but the light, and takes all of it back when it is stopped', () => {
    const { all, elements } = word();
    const lights = light(elements, 900);
    lights.complete();
    lights.flicker();
    lights.charge();
    lights.stop();
    for (const { changes } of all)
      for (const change of changes) {
        expect(change.isCancelled).toBe(true);
        for (const frame of change.frames) expect(Object.keys(frame).filter((key) => key !== 'offset')).toEqual(['opacity']);
      }
  });
});
