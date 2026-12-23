/** Where something is on the screen, in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How much of the map has to be here for the second and the third letter. The first is there at once. */
const MARKS = [0.3, 0.65];

/** How many of the four letters stand. The last one completes the word when the map can be shown. */
export function lettersUp(progress: number, isReady: boolean): number {
  return isReady ? 4 : 1 + MARKS.filter((mark) => progress >= mark).length;
}

/**
 * Where each letter ends as a star, as shares of the screen. They go round the planet the
 * way the hands of a clock do, into sky that it does not cover before they are gone, and
 * clear of the words of the first screen.
 */
export const STARS: Record<'wide' | 'tall', readonly (readonly [x: number, y: number])[]> = {
  wide: [[0.2, 0.08], [0.43, 0.07], [0.86, 0.93], [0.97, 0.66]],
  tall: [[0.9, 0.05], [0.94, 0.31], [0.06, 0.5], [0.1, 0.92]],
};

/** The size of a star, in CSS pixels. */
const STAR_SIZE = 3.5;
/** How far a letter swings out on its way, as a share of the distance. */
const SWING = 0.3;
/** Degrees it turns. */
const TURN = 40;
/** It shines until this share of the way, and then goes out. */
const SHINES = 0.78;
const FRAMES = 24;

const softly = (t: number): number => (1 - Math.cos(Math.PI * t)) / 2;
const round = (n: number, by = 100): number => Math.round(n * by) / by;

/** The way of a letter into the sky, for `element.animate`: a wide curve on which it shrinks to a star. */
export function flight(from: Box, letter: number, screen: { width: number; height: number }): Keyframe[] {
  const [starX, starY] = STARS[screen.width > screen.height ? 'wide' : 'tall'][letter]!;
  const x = from.x + from.width / 2;
  const y = from.y + from.height / 2;
  const dx = starX * screen.width - x;
  const dy = starY * screen.height - y;
  // Out to the left of its way, so that it goes round the planet and not across it.
  const within = (at: number, size: number) => Math.min(size, Math.max(0, at));
  const viaX = within(x + dx / 2 + dy * SWING, screen.width) - x;
  const viaY = within(y + dy / 2 - dx * SWING, screen.height) - y;
  const star = STAR_SIZE / from.height;
  return Array.from({ length: FRAMES + 1 }, (_, i) => {
    const time = i / FRAMES;
    const way = softly(time);
    const left = 2 * way * (1 - way);
    const moveX = left * viaX + way * way * dx;
    const moveY = left * viaY + way * way * dy;
    return {
      transform: `translate(${round(moveX)}px, ${round(moveY)}px) rotate(${round(TURN * way)}deg) scale(${round(star ** way, 1e5)})`,
      opacity: time <= SHINES ? 1 : round((1 - time) / (1 - SHINES)),
    };
  });
}
