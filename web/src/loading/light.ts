/** How bright a letter is before its turn: `.word__letter` in `index.html`. */
const UNLIT = 0.16;
const LIGHT: Keyframe[] = [{ opacity: UNLIT }, { opacity: 1 }];

/** The wait for the data after the first script, as a share of the time until that, measured from 1.6 to 40 Mbit/s. */
const SHARE_OF_SCRIPT = 0.95;
const SHORTEST_MS = 650;
const LONGEST_MS = 4000;
/** L, O, B and E light up over the wait. Each takes this share of it, and the next one starts half-way through. */
const EACH = 0.4;
/** Whatever is still dark when the map is here lights up within this time. */
const FINISH_MS = 520;
/**
 * The O of a sign that is about to fail: two quick dips, a while of nothing, and then a long
 * dark moment out of which it comes back in two steps. [milliseconds, light]
 *
 * Nowhere do more than three flashes fall into one second: more is not safe for everyone
 * (WCAG 2.3.1).
 */
const FLICKER = [
  [0, 1], [45, 0.4], [85, 0.95], [140, 0.15], [190, 0.2], [230, 1], [600, 1],
  [620, 0.06], [830, 0.1], [870, 0.6], [930, 0.55], [965, 1], [1040, 1],
] as const;
/** It draws breath, and is bright again at the moment it bursts: `burst.ts`. */
const CHARGE = [[0, 1], [60, 0.2], [130, 0.2], [170, 1]] as const;

const lastOf = (steps: readonly (readonly [number, number])[]): number => steps[steps.length - 1]![0];
/** How long the O flickers before it is lit again. */
export const FLICKER_MS = lastOf(FLICKER);
export const CHARGE_MS = lastOf(CHARGE);

/** Milliseconds until the data is here, by the milliseconds until the first script ran: a slow line is slow for both. */
export function expectedWait(untilScript: number): number {
  return Math.min(LONGEST_MS, Math.max(SHORTEST_MS, untilScript * SHARE_OF_SCRIPT));
}

/** GLOBE in `index.html`, its letters in order, and the O once more: `wordOf` in `word.ts`. */
export interface Word {
  letters: readonly HTMLElement[];
  o: HTMLElement | null;
}

export interface Lights {
  /** The map is here: what is still dark lights up now. Returns how many milliseconds that takes. */
  complete: () => number;
  /** The O flickers, and is lit again after `FLICKER_MS`. */
  flicker: () => void;
  /** The O draws breath for `CHARGE_MS`, before it bursts. */
  charge: () => void;
  stop: () => void;
}

const leftOf = (change: Animation): number =>
  Math.max(0, Number(change.effect?.getComputedTiming().endTime ?? 0) - Number(change.currentTime ?? 0));

/**
 * Lights the letters in the order of the word, over the whole wait. The page itself lights
 * the G, before any script, and the others follow it: they share one clock, so that no
 * letter overtakes another.
 *
 * The word stands still: the page is at its busiest now, and a letter that moved would
 * stutter. Nobody sees a missing picture in a change of light.
 */
export function light({ letters, o }: Word, wait: number): Lights {
  const changes: Animation[] = [];
  const change = (letter: HTMLElement | null, frames: Keyframe[], delay: number, duration: number, easing: string) => {
    if (letter) changes.push(letter.animate(frames, { delay, duration, easing, fill: 'both' }));
  };
  const play = (steps: readonly (readonly [number, number])[]): void => {
    const whole = lastOf(steps);
    change(o, steps.map(([at, opacity]) => ({ opacity, offset: at / whole })), 0, whole, 'linear');
  };
  const first = letters[0]?.getAnimations()[0];
  const each = wait * EACH;
  // The L starts when the G has half of its time to go, as every other pair does.
  const start = Math.max(0, (first ? leftOf(first) : 0) - each / 2);
  letters.slice(1).forEach((letter, i) => change(letter, LIGHT, start + (i * each) / 2, each, 'ease-in-out'));

  return {
    complete() {
      const running = first ? [first, ...changes] : changes;
      const left = Math.max(0, ...running.map(leftOf));
      // The same for all, or a later letter could be done before an earlier one.
      const rate = Math.max(1, left / FINISH_MS);
      if (rate > 1) for (const one of running) if (leftOf(one) > 0) one.updatePlaybackRate(rate);
      return left / rate;
    },
    flicker: () => play(FLICKER),
    charge: () => play(CHARGE),
    stop() {
      for (const one of changes) one.cancel();
    },
  };
}

/** The whole word lit, without a change that anyone sees. */
export function lightAll({ letters }: Word): Lights {
  const changes = letters.map((letter) => letter.animate(LIGHT, { duration: 0, fill: 'both' }));
  return {
    complete: () => 0,
    flicker: () => {},
    charge: () => {},
    stop: () => {
      for (const one of changes) one.cancel();
    },
  };
}
