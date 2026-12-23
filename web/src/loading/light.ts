/** How bright a letter is before its turn: `.word__letter` in `index.html`. */
const UNLIT = 0.16;
const LIGHT: Keyframe[] = [{ opacity: UNLIT }, { opacity: 1 }];

/** The wait for the data after the first script, as a share of the time until that, measured from 1.6 to 40 Mbit/s. */
const SHARE_OF_SCRIPT = 0.95;
const SHORTEST_MS = 650;
const LONGEST_MS = 4000;
/** The third letter follows after this share of the wait. */
const THIRD_AFTER = 0.4;
/** The last letter, and the first one when it was dark again. */
const ONE_MS = 320;

/** Milliseconds until the data is here, by the milliseconds until the first script ran: a slow line is slow for both. */
export function expectedWait(untilScript: number): number {
  return Math.min(LONGEST_MS, Math.max(SHORTEST_MS, untilScript * SHARE_OF_SCRIPT));
}

export interface Lights {
  /** The map is here: the last letter lights up, and the others are done by then too. */
  complete: () => void;
  stop: () => void;
}

/**
 * Lights the letters one after the other over the whole wait. The word itself stands still:
 * the page is at its busiest now, and a letter that moved would stutter. Nobody sees a
 * missing picture in a change of light.
 */
export function light(letters: readonly HTMLElement[], wait: number, isFirstLit: boolean): Lights {
  const changes: Animation[] = [];
  const turnOn = (letter: HTMLElement | undefined, delay: number, duration: number) => {
    if (letter) changes.push(letter.animate(LIGHT, { delay, duration, easing: 'ease-in-out', fill: 'both' }));
  };
  if (!isFirstLit) turnOn(letters[0], 0, ONE_MS);
  turnOn(letters[1], 0, wait * (1 - THIRD_AFTER));
  turnOn(letters[2], wait * THIRD_AFTER, wait * (1 - THIRD_AFTER));

  return {
    complete() {
      for (const change of changes) {
        const left = Number(change.effect?.getComputedTiming().endTime ?? 0) - Number(change.currentTime ?? 0);
        if (left > ONE_MS) change.updatePlaybackRate(left / ONE_MS);
      }
      turnOn(letters[3], 0, ONE_MS);
    },
    stop() {
      for (const change of changes) change.cancel();
    },
  };
}

/** The whole word lit, without a change that anyone sees. */
export function lightAll(letters: readonly HTMLElement[]): Lights {
  const changes = letters.map((letter) => letter.animate(LIGHT, { duration: 0, fill: 'both' }));
  return {
    complete: () => {},
    stop: () => {
      for (const change of changes) change.cancel();
    },
  };
}
