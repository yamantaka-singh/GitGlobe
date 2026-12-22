import { BLOWS } from './glass';

/** Where the hammer is: the last blow, or -1 before the first, and the seconds since then. */
export interface Hammer {
  readonly blow: number;
  readonly since: number;
}

export const RAISED: Hammer = { blow: -1, since: 0 };

/** Seconds of whole glass, so the first blow has something to break. */
const REST = 0.4;
/** Seconds from one blow to the next, and before the last one: that takes a bigger swing. */
const BEAT = 0.46;
const LAST_BEAT = 0.6;
/** How much of the map has to be here for each blow but the last, which waits for all of it. */
const MARKS = [0, 0.4, 0.75];

/** Whether the hammer comes down now. `isHere`: see `Signals`. Without motion there is no swing to wait for. */
export function mayStrike({ blow, since }: Hammer, progress: number, isHere: boolean, isStill: boolean): boolean {
  const next = blow + 1;
  if (next >= BLOWS) return false;
  const beat = next === 0 ? REST : next === BLOWS - 1 ? LAST_BEAT : BEAT;
  if (!isStill && since < beat) return false;
  return isHere || (next < BLOWS - 1 && progress >= MARKS[next]!);
}
