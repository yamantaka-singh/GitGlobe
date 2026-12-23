import { seeded } from '../globe/seeded';
import { CRACKS, crackLine, HEAVY, between, pathOf, SQUEEZED } from './burst';
import type { Word } from './word';

/**
 * The O before it bursts: it shakes, cracks, and falls in on itself. The shaking comes in
 * fits. A small tremor, a lull, a jolt, a shorter lull, and then it does not stop any more.
 * An even one would be a machine that hums.
 *
 * Like the burst, it only moves small drawings that are painted once.
 */

/** How hard it shakes, 0 to 1. [milliseconds, strength] */
const FITS = [
  [0, 0], [50, 0.2], [125, 0.24], [165, 0.03], [230, 0.03], [265, 0.42], [350, 0.5],
  [385, 0.08], [435, 0.1], [475, 0.6], [570, 0.8], [600, 0.55], [640, 0.9], [710, 1],
] as const;
/** The whole word shakes along from here, as the ground does. */
const ALL_FROM_MS = 430;
export const SHAKE_MS = FITS[FITS.length - 1]![0];
/** It falls in on itself: slowly for a moment, and then all at once. */
const IMPLODE_MS = 130;
export const BUILD_UP_MS = SHAKE_MS + IMPLODE_MS;

/** The furthest it is thrown, in heights of the letter, and turned, in degrees. */
const REACH = 0.06;
const TURN = 7;
/** The pressure makes it a little larger. */
const SWELLS = 0.07;
const REACH_OF_ALL = 0.02;

/** When the cracks open, by how near they are to the heavy side. */
const OPENS = [[45, 265], [100, 475], [180, 610]] as const;

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
const round = (n: number): number => Math.round(n * 1000) / 1000;

export function strengthAt(ms: number): number {
  const i = FITS.findIndex(([at]) => at >= ms);
  if (i <= 0) return i === 0 ? FITS[0][1] : 1;
  const [[from, a], [to, b]] = [FITS[i - 1]!, FITS[i]!];
  return mix(a, b, (ms - from) / (to - from));
}

interface Jolt {
  at: number;
  x: number;
  y: number;
  turn: number;
  strength: number;
}

/** Jolts at uneven times and in any direction, though never twice the same way. */
export function jolts(seed: number, from: number, shortest: number, longest: number): Jolt[] {
  const random = seeded(seed);
  const list: Jolt[] = [];
  let way = random() * 2 * Math.PI;
  for (let at = from; at < SHAKE_MS - shortest; at += mix(shortest, longest, random() ** 1.4)) {
    way += Math.PI + mix(-1.2, 1.2, random());
    const strength = strengthAt(at) * mix(0.45, 1, random());
    list.push({ at, x: Math.cos(way) * strength, y: Math.sin(way) * strength, turn: mix(-1, 1, random()) * strength, strength });
  }
  return list;
}

/** The O stands on its middle: `.word__letter[data-letter='O']` in `index.html`. */
const ON_ITS_MIDDLE = 'translate(-50%, -50%)';

/** The way of the O, for `element.animate`. `height`: of the letter, in CSS pixels. */
export function shakeOf(height: number): Keyframe[] {
  const still = `${ON_ITS_MIDDLE} translate(0px, 0px) rotate(0deg)`;
  const by = REACH * height;
  return [
    { transform: `${still} scale(1)`, offset: 0 },
    ...jolts(7, 12, 15, 34).map(({ at, x, y, turn, strength }) => ({
      transform: `${ON_ITS_MIDDLE} translate(${round(x * by)}px, ${round(y * by)}px) rotate(${round(turn * TURN)}deg) scale(${round(1 + SWELLS * strength)})`,
      offset: at / BUILD_UP_MS,
    })),
    { transform: `${still} scale(${1 + SWELLS})`, offset: SHAKE_MS / BUILD_UP_MS, easing: 'cubic-bezier(0.7, 0, 0.9, 0.35)' },
    { transform: `${still} scale(${SQUEEZED})`, offset: 1 },
  ];
}

/** The way of the whole word. The letters lean in when the O falls in on itself. */
export function shakeOfAll(height: number): Keyframe[] {
  const by = REACH_OF_ALL * height;
  return [
    { transform: 'translate(0px, 0px) scale(1)', offset: 0 },
    { transform: 'translate(0px, 0px) scale(1)', offset: ALL_FROM_MS / BUILD_UP_MS },
    ...jolts(19, ALL_FROM_MS + 20, 24, 48).map(({ at, x, y }) => ({
      transform: `translate(${round(x * by)}px, ${round(y * by)}px) scale(1)`,
      offset: at / BUILD_UP_MS,
    })),
    { transform: 'translate(0px, 0px) scale(1)', offset: SHAKE_MS / BUILD_UP_MS, easing: 'cubic-bezier(0.7, 0, 0.9, 0.35)' },
    { transform: 'translate(0px, 0px) scale(0.965)', offset: 1 },
  ];
}

/** Starts it after `delay` milliseconds, and `BUILD_UP_MS` later the O is squeezed together. Returns what takes it all back. */
export function buildUp({ o }: Word, delay: number): () => void {
  const height = o?.offsetHeight;
  const word = o?.parentElement;
  if (!o || !height || !word) return () => {};
  const cracks = OPENS.map(([within, opens], i) => {
    const closer = OPENS[i - 1]?.[0] ?? -1;
    const box = document.createElement('div');
    box.className = 'word__crack';
    const lines = CRACKS.flatMap((at, crack) => {
      const far = between(at, HEAVY);
      return far > closer && far <= within ? [`<path d="${pathOf({ points: crackLine(crack), fill: '' })}"/>`] : [];
    });
    box.innerHTML = `<svg viewBox="-50 -50 100 100">${lines.join('')}</svg>`;
    o.append(box);
    box.animate([{ opacity: 0 }, { opacity: 1 }], { delay: delay + opens, duration: 50, fill: 'both' });
    return box;
  });
  // It lets go at the end: the burst takes over in that moment, and the letters leave from where they belong.
  const timing: KeyframeAnimationOptions = { delay, duration: BUILD_UP_MS };
  const shakes = [o.animate(shakeOf(height), timing), word.animate(shakeOfAll(height), timing)];
  return () => {
    for (const shake of shakes) shake.cancel();
    for (const box of cracks) box.remove();
  };
}
