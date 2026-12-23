/** How bright a letter is before its turn: `.word__letter` in `index.html`. */
const UNLIT = 0.16;
const LIGHT: Keyframe[] = [{ opacity: UNLIT }, { opacity: 1 }];

/** The wait for the data after the first script, as a share of the time until that, measured from 1.6 to 40 Mbit/s. */
const SHARE_OF_SCRIPT = 0.95;
const SHORTEST_MS = 650;
const LONGEST_MS = 4000;
/** L, B and E light up over the wait. Each takes this share of it, and the next one starts half-way through. */
const EACH = 0.5;
/** The O, and whatever is still dark when the map is here. */
const ONE_MS = 300;
/** How long the O takes to make way for the planet, and how long it waits until that can be seen. */
const WAY_MS = 500;
const WAY_AFTER_MS = 180;

/** Milliseconds until the data is here, by the milliseconds until the first script ran: a slow line is slow for both. */
export function expectedWait(untilScript: number): number {
  return Math.min(LONGEST_MS, Math.max(SHORTEST_MS, untilScript * SHARE_OF_SCRIPT));
}

/** The letters without the O, and the O: `wordOf` in `word.ts`. */
export interface Word {
  letters: readonly HTMLElement[];
  o: HTMLElement | null;
}

export interface Lights {
  /** The map is here: the O lights up and completes the word. */
  complete: () => void;
  /** The O goes, and the planet is in its place. */
  makeWay: () => void;
  stop: () => void;
}

/**
 * Lights L, B and E one after the other over the whole wait, and the O at the end. The page
 * lights the G itself, before any script. The word stands still: the page is at its busiest
 * now, and a letter that moved would stutter. Nobody sees a missing picture in a change of
 * light.
 */
export function light({ letters, o }: Word, wait: number): Lights {
  const changes: Animation[] = [];
  const change = (letter: HTMLElement | null, frames: Keyframe[], delay: number, duration: number) => {
    if (letter) changes.push(letter.animate(frames, { delay, duration, easing: 'ease-in-out', fill: 'both' }));
  };
  letters.slice(1).forEach((letter, i) => change(letter, LIGHT, i * wait * (EACH / 2), wait * EACH));

  return {
    complete() {
      for (const running of changes) {
        const left = Number(running.effect?.getComputedTiming().endTime ?? 0) - Number(running.currentTime ?? 0);
        if (left > ONE_MS / 2) running.updatePlaybackRate(left / (ONE_MS / 2));
      }
      change(o, LIGHT, ONE_MS / 2, ONE_MS);
    },
    makeWay: () => change(o, [{ opacity: 1 }, { opacity: 0 }], WAY_AFTER_MS, WAY_MS),
    stop() {
      for (const running of changes) running.cancel();
    },
  };
}

/** The whole word lit, without a change that anyone sees. */
export function lightAll({ letters, o }: Word): Lights {
  const all = o ? [...letters, o] : letters;
  const changes = all.map((letter) => letter.animate(LIGHT, { duration: 0, fill: 'both' }));
  return {
    complete: () => {},
    makeWay: () => {},
    stop: () => {
      for (const change of changes) change.cancel();
    },
  };
}
