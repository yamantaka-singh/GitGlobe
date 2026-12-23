import type { Word } from './word';

/** How bright a letter is before its turn: `.word__letter` in `index.html`. */
const UNLIT = 0.16;
const LIGHT: Keyframe[] = [{ opacity: UNLIT }, { opacity: 1 }];

/** The letters light up for this share of the time until the first script ran, within bounds. */
const SHARE_OF_SCRIPT = 0.6;
const SHORTEST_MS = 650;
const LONGEST_MS = 1600;
/** L, O, B and E light up over the wait. Each takes this share of it, and the next one starts half-way through. */
const EACH = 0.4;
/**
 * The O of a sign that is about to fail: two quick dips, a while of nothing, and then a long
 * dark moment out of which it comes back in two steps. [milliseconds, light]
 *
 * Nowhere do more than three flashes fall into one second: more is not safe for everyone
 * (WCAG 2.3.1).
 */
const FLICKER = [
  [0, 1], [45, 0.35], [90, 0.95], [145, 0.1], [205, 0.15], [245, 1], [450, 1],
  [470, 0.05], [690, 0.08], [730, 0.6], [780, 0.55], [820, 1],
] as const;
/** How long the O flickers before it is lit again. */
export const FLICKER_MS = FLICKER[FLICKER.length - 1]![0];

/** For how many milliseconds the letters light up, by the milliseconds until the first script ran. */
export function lightingTime(untilScript: number): number {
  return Math.min(LONGEST_MS, Math.max(SHORTEST_MS, untilScript * SHARE_OF_SCRIPT));
}

export interface Lights {
  /** Milliseconds until the whole word is lit. */
  lasts: number;
  stop: () => void;
}

const leftOf = (change: Animation): number =>
  Math.max(0, Number(change.effect?.getComputedTiming().endTime ?? 0) - Number(change.currentTime ?? 0));

/**
 * Lights the letters in the order of the word. The page itself lights the G, before any
 * script, and the others follow it: they share one clock, so that no letter overtakes another.
 */
export function light({ letters }: Word, wait: number): Lights {
  const first = letters[0]?.getAnimations()[0];
  const each = wait * EACH;
  const left = first ? leftOf(first) : 0;
  // The L starts when the G has half of its time to go, as every other pair does.
  const start = Math.max(0, left - each / 2);
  const others = letters.slice(1);
  const changes = others.map((letter, i) =>
    letter.animate(LIGHT, { delay: start + (i * each) / 2, duration: each, easing: 'ease-in-out', fill: 'both' }),
  );
  return {
    lasts: others.length ? start + ((others.length - 1) * each) / 2 + each : left,
    stop() {
      for (const one of changes) one.cancel();
    },
  };
}

/** Has the O flicker after `delay` milliseconds. It is lit before and after. */
export function flicker(o: HTMLElement, delay: number): Animation {
  const frames = FLICKER.map(([at, opacity]) => ({ opacity, offset: at / FLICKER_MS }));
  return o.animate(frames, { delay, duration: FLICKER_MS });
}
