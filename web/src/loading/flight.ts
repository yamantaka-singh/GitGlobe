/** Where something is on the screen, in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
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
const FRAMES = 60;
/** The burst knocks a letter away from the planet: this far, in heights of the letter, and this fast. */
const KNOCK = 0.36;
const KNOCK_SHARE = 0.045;
/** Where the O was, as a share of the height: `.word` in `index.html`. */
const MIDDLE = 0.44;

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
  const awayX = x - screen.width / 2;
  const awayY = y - MIDDLE * screen.height;
  const away = Math.hypot(awayX, awayY) || 1;
  // The same for all, or the inner letters would be thrown into the outer ones.
  const knock = KNOCK * from.height;
  return Array.from({ length: FRAMES + 1 }, (_, i) => {
    const time = i / FRAMES;
    const way = softly(time);
    const left = 2 * way * (1 - way);
    const knocked = knock * (1 - Math.exp(-time / KNOCK_SHARE)) * (1 - way);
    const moveX = within(x + left * viaX + way * way * dx + (knocked * awayX) / away, screen.width) - x;
    const moveY = within(y + left * viaY + way * way * dy + (knocked * awayY) / away, screen.height) - y;
    return {
      transform: `translate(${round(moveX)}px, ${round(moveY)}px) rotate(${round(TURN * way)}deg) scale(${round(star ** way, 1e5)})`,
      opacity: time <= SHINES ? 1 : round((1 - time) / (1 - SHINES)),
    };
  });
}
