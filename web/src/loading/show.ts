import { ARRIVAL_SECONDS, arrivalView, firstScreen, inTheWord, type View } from '../globe/opening';
import { BUILD_UP_MS, buildUp } from './buildUp';
import { layBurst } from './burst';
import { flight } from './flight';
import { FLICKER_MS, flicker } from './light';
import type { Poster } from './poster';
import type { Word } from './word';

/**
 * All that happens once GLOBE is lit: the O flickers, shakes, falls in on itself and bursts,
 * the planet shoots out and comes forward, and the letters drift off.
 *
 * Every move is handed to the browser at the start, in one go and with its own delay. After
 * that nothing depends on the page, which is busy unpacking the map meanwhile.
 */

/** The whole word is seen for this long before the O starts to flicker. */
const HOLD_MS = 100;
/** The O is quiet again for this long. Without it the flicker runs into the shaking, and nobody sees either. */
const BEAT_MS = 200;
const FLICKER_AT = HOLD_MS;
const SHAKE_AT = FLICKER_AT + FLICKER_MS + BEAT_MS;
/** When the O bursts, in milliseconds from the start. */
export const BANG_MS = SHAKE_AT + BUILD_UP_MS;
/** When the planet stands. */
export const SHOW_MS = BANG_MS + ARRIVAL_SECONDS * 1000;

/** How long a letter is on its way into the sky, and how long after the one before it leaves. */
const FLIGHT_MS = 2000;
const FOLLOWS_MS = 25;
const SKY_MS = 160;
/** Fire opens the rifts first, then the lands come up: [after the bang, for this long]. */
const RIFTS = [450, 900] as const;
const LANDS = [1050, 1150] as const;

/** The planet leaves the O like a shot, so the first moment needs more steps. Seconds. */
const FAST_SECONDS = 0.36;
const FAST_STEP = 0.015;
const SLOW_STEP = 0.05;

const round = (n: number, by: number): number => Math.round(n * by) / by;

/** The way of the planet out of the O into its place, for `element.animate`. The picture lies where it ends. */
export function planetWay(w: number, h: number): Keyframe[] {
  const from: View = inTheWord(w, h);
  const to = firstScreen(w, h);
  const times: number[] = [];
  for (let t = 0; t < ARRIVAL_SECONDS; t += t < FAST_SECONDS ? FAST_STEP : SLOW_STEP) times.push(t);
  return [...times, ARRIVAL_SECONDS].map((seconds) => {
    const share = seconds / ARRIVAL_SECONDS;
    const at = share === 1 ? to : arrivalView(from, to, share, w / h);
    return {
      transform: `translate(${round((at.cx - to.cx) * w, 100)}px, ${round((at.cy - to.cy) * h, 100)}px) scale(${round(at.size / to.size, 1e5)})`,
      opacity: 1,
      offset: share,
    };
  });
}

/** Starts it. Returns what takes all of it back. */
export function play(word: Word, poster: Poster | null): () => void {
  const { letters, o } = word;
  const screen = { width: window.innerWidth, height: window.innerHeight };
  const moves: Animation[] = [];
  const clearUp: (() => void)[] = [];
  const move = (el: HTMLElement, frames: Keyframe[], delay: number, duration: number, easing = 'linear') =>
    moves.push(el.animate(frames, { delay, duration, easing, fill: 'forwards' }));

  if (o) {
    moves.push(flicker(o, FLICKER_AT));
    clearUp.push(buildUp(word, SHAKE_AT), layBurst(o, BANG_MS));
  }
  letters.filter((letter) => letter !== o).forEach((letter, i) => {
    const { x, y, width, height } = letter.getBoundingClientRect();
    if (!height) return; // a browser too old for the sizes in `index.html` shows no letters
    move(letter, flight({ x, y, width, height }, i, screen), BANG_MS + i * FOLLOWS_MS, FLIGHT_MS);
  });
  if (poster) {
    const comeUp = [{ opacity: 0 }, { opacity: 1 }];
    move(poster.sky, comeUp, BANG_MS, SKY_MS, 'ease-out');
    move(poster.planet, planetWay(screen.width, screen.height), BANG_MS, ARRIVAL_SECONDS * 1000);
    move(poster.rifts, comeUp, BANG_MS + RIFTS[0], RIFTS[1], 'ease-in-out');
    move(poster.full, comeUp, BANG_MS + LANDS[0], LANDS[1], 'ease-in-out');
  }
  return () => {
    for (const one of moves) one.cancel();
    for (const clear of clearUp) clear();
  };
}
