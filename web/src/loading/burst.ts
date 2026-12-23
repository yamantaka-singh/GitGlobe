import { GALAXY, GLOBE, MARK } from '../globe/palette';
import { seeded } from '../globe/seeded';

/**
 * The O bursts like stone, and nothing about it is even. What real explosions have in common,
 * and a growing circle has not: they lean to one side, the shell splinters there and stays in
 * one piece on the other, small things run ahead and large ones hardly move, there are gaps,
 * and not all of it goes off at once.
 *
 * It is quiet: stone and dust in the colours of the planet and the sky. Fire is only a thin
 * line where something breaks, as in the rifts.
 *
 * All sizes are in heights of the letter, from the middle of the O, y down. Angles are in
 * degrees from the right, the way the hands of a clock go.
 */
type Point = readonly [x: number, y: number];

interface Shape {
  points: readonly Point[];
  fill: string;
  /** With soft corners, as fire has them. Splinters have hard ones. */
  isSoft?: boolean;
}

/** One drawing that only moves, turns, changes size and fades. */
export interface Bit {
  shapes: readonly Shape[];
  /** It turns and changes size around this. */
  pivot: Point;
  /** Where it flies, and how far. */
  towards: number;
  flies: number;
  /** Where it starts, if not where it is drawn. */
  from?: Point;
  /** Degrees it tumbles. */
  turns: number;
  /** Its size at the start and in the end, along it and across it. */
  grows: readonly [from: number, to: number];
  thins?: readonly [from: number, to: number];
  /** Degrees it is turned from the start: a tongue is drawn pointing to the right. */
  tilt?: number;
  /** How hard the way brakes it: the more, the faster it starts and the sooner it hangs. */
  drag: number;
  delay: number;
  lasts: number;
  /** It begins to fade at this share of its time. */
  fades: number;
  /** It is seen before its turn, as the parts of the O are. */
  isThere?: boolean;
}

/** The burst leans up and to the right, where no letter stands, on a wide screen and on an upright one. */
export const HEAVY = 318;
/** The ring of the O in `index.html`. */
const OUTER = 0.5;
const INNER = 0.33;

const rad = (degrees: number): number => (degrees * Math.PI) / 180;
const spot = (degrees: number, far: number): Point => [Math.cos(rad(degrees)) * far, Math.sin(rad(degrees)) * far];
const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
const round = (n: number): number => Math.round(n * 1000) / 1000;
/** Degrees between two directions, 0 to 180. */
export const between = (a: number, b: number): number => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

/** The O has fallen in on itself by this much when it bursts: `buildUp.ts`. */
export const SQUEEZED = 0.74;

/** Where the ring breaks. Splinters on the heavy side, one great piece across from it. */
export const CRACKS = [6, 24, 71, 86, 124, 199, 211, 254, 279, 291, 306, 315, 329, 340] as const;

/** A thin line of fire along a crack, on the side of the piece that ends there. */
const EDGE = 0.014;
/** How wide a crack is that has opened. */
const CRACK = 0.02;
const edgeOf = (crack: readonly Point[], middle: number, side: 1 | -1): Point[] => {
  const [x, y] = spot(middle + 90, side * EDGE);
  return [...crack, ...[...crack].reverse().map(([a, b]): Point => [a + x, b + y])];
};

const bends = seeded(11);
/** Each crack runs slanting through the ring, with one bend. */
const LINES: readonly (readonly Point[])[] = CRACKS.map((at) =>
  [OUTER, mix(0.37, 0.46, bends()), INNER].map((far, i) => spot(at + (i === 1 ? 1 : -1) * mix(-6, 6, bends()), far)),
);

/** A crack that has opened and not yet given way, as a thin shape. */
export function crackLine(crack: number): Point[] {
  const [x, y] = spot(CRACKS[crack]! + 90, CRACK / 2);
  const line = LINES[crack]!;
  return [...line.map(([a, b]): Point => [a + x, b + y]), ...[...line].reverse().map(([a, b]): Point => [a - x, b - y])];
}

/** The ring in pieces that fit each other: two neighbours have the same ragged edge. */
function shell(): Bit[] {
  const random = seeded(12);
  return CRACKS.map((from, i) => {
    const to = CRACKS[i + 1] ?? CRACKS[0] + 360;
    const wide = to - from;
    const middle = (from + to) / 2;
    const near = 1 - between(middle, HEAVY) / 180;
    const small = Math.min(1, 12 / wide);
    const arc = (far: number): Point[] => {
      const steps = Math.max(1, Math.round((wide - 10) / 5));
      return Array.from({ length: steps + 1 }, (_, k) => spot(mix(from + 5, to - 5, k / steps), far));
    };
    const [start, end] = [LINES[i]!, LINES[(i + 1) % LINES.length]!];
    const points = [...(wide > 14 ? arc(OUTER) : []), ...end, ...(wide > 14 ? arc(INNER).reverse() : []), ...[...start].reverse()];
    return {
      shapes: [{ points, fill: MARK }, { points: edgeOf(start, middle, 1), fill: GLOBE.ember }, { points: edgeOf(end, middle, -1), fill: GLOBE.ember }],
      pivot: spot(middle, (OUTER + INNER) / 2),
      from: spot(middle, ((OUTER + INNER) / 2) * (SQUEEZED - 1)),
      towards: middle + mix(-24, 24, random()),
      flies: mix(0.55, 1.1, near) + small * mix(0.5, 2.3, near * random()),
      turns: (random() < 0.5 ? -1 : 1) * mix(35, 420, small * random()),
      grows: [SQUEEZED, mix(0.8, 0.35, small)],
      drag: mix(2.4, 5.5, small),
      // The crack runs round the ring from the heavy side.
      delay: (1 - near) * 50,
      lasts: mix(1250, 620, small * random()),
      fades: 0.45,
      isThere: true,
    };
  });
}

/** A ragged lump, wider on one side than on the other. */
function lump(seed: number, size: number, [x, y]: Point): Point[] {
  const random = seeded(seed);
  const [a, b, c] = [random() * 6.28, random() * 6.28, random() * 6.28];
  const count = 18;
  return Array.from({ length: count }, (_, i) => {
    const turn = (i / count) * 2 * Math.PI;
    const far = 1 + 0.24 * Math.sin(turn + a) + 0.17 * Math.sin(2 * turn + b) + 0.15 * Math.sin(5 * turn + c) + mix(-0.14, 0.14, random());
    return [x + (Math.cos(turn) * far * size) / 2.6, y + (Math.sin(turn) * far * size) / 2.6];
  });
}

/** Lobes piled up on each other: what makes dust look like dust, and not like a ball. */
function pile(seed: number, at: number, size: number, count: number, fill: string): Shape[] {
  const random = seeded(seed);
  return Array.from({ length: count }, () => {
    // Drawn out along its way, as a plume is.
    const [along, across] = [size * mix(-0.4, 0.5, random()), size * mix(-0.24, 0.24, random())];
    const [a, b] = [spot(at, along), spot(at + 90, across)];
    return { points: lump(Math.floor(random() * 1e6), size * mix(0.45, 0.95, random()), [a[0] + b[0], a[1] + b[1]]), fill, isSoft: true };
  });
}

const cloud = (seed: number, fill: string, at: number, far: number, size: number, delay: number, lasts: number): Bit => ({
  shapes: pile(seed, at, size, 9, fill),
  pivot: [0, 0], towards: at, from: spot(at, 0.3), flies: far, turns: (seed % 2 ? 1 : -1) * (24 + (seed % 30)), grows: [0.2, 1.15], drag: 3.6, delay, lasts, fades: 0.12,
});
const DUST: Bit[] = [
  cloud(83, 'url(#burst-sand)', 322, 1.2, 1.1, 0, 1150),
  cloud(47, 'url(#burst-teal)', 281, 1.05, 0.62, 35, 850),
  cloud(92, 'url(#burst-teal)', 158, 1.02, 0.66, 70, 1000),
  // It goes off once more, late and on the other side.
  cloud(78, 'url(#burst-sand)', 64, 1.0, 0.38, 150, 700),
];

/** The light in the first moment, small and off the middle. It is gone before anyone can look at it. */
const LIGHT: Bit = {
  shapes: [
    { points: lump(90, 1.5, [0, 0]), fill: 'url(#burst-light)', isSoft: true },
    { points: lump(97, 0.8, spot(HEAVY, 0.42)), fill: 'url(#burst-light)', isSoft: true },
  ],
  pivot: [0, 0], towards: HEAVY, flies: 0.3, turns: 12, grows: [0.45, 1.1], drag: 4, delay: 0, lasts: 115, fades: 0.25,
};

/** A streak, thin as a rift, drawn pointing to the right. */
function streak(seed: number, at: number, long: number, wide: number, delay: number, lasts: number): Bit {
  const random = seeded(seed);
  const side = (sign: number): Point[] =>
    [0, 0.2, 0.45, 0.7, 1].map((along) => [along * long, (sign * wide * Math.sin(Math.PI * along ** 0.6) * mix(0.6, 1.1, random())) / 2]);
  return {
    shapes: [{ points: [...side(-1), ...side(1).reverse()], fill: 'url(#burst-streak)' }],
    pivot: [0, 0], towards: at, from: spot(at, 0.3), flies: 0.3 + long * 0.75, tilt: at, turns: 0, grows: [0.15, 1], thins: [1, 0.3], drag: 5, delay, lasts, fades: 0.2,
  };
}
const STREAKS: Bit[] = [
  streak(3, 319, 1.2, 0.05, 0, 380),
  streak(8, 296, 0.6, 0.035, 25, 300),
  streak(13, 343, 0.75, 0.03, 45, 320),
  streak(23, 149, 0.7, 0.04, 55, 340),
];

/** Specks thrown out together. As they share one drawing, the far ones are the fast ones, as in any explosion. */
function specks(seed: number, at: number, spread: number, reach: number, count: number, delay: number, lasts: number): Bit {
  const random = seeded(seed);
  return {
    shapes: Array.from({ length: count }, () => {
      const far = reach * mix(0.25, 1, random() ** 0.8);
      const middle = spot(at + spread * (random() - 0.5) * (1.4 - far / reach), far);
      const size = mix(0.014, 0.062, random() ** 2.4);
      return { points: lump(Math.floor(random() * 1e6), size, middle).filter((_, i) => i % 4 === 0), fill: random() < 0.65 ? MARK : random() < 0.5 ? GLOBE.heat : GLOBE.ember };
    }),
    pivot: [0, 0], towards: at, flies: 0.1, turns: 0, grows: [0.12, 1], drag: 4, delay, lasts, fades: 0.35,
  };
}
const SPECKS: Bit[] = [specks(5, 318, 95, 2.5, 22, 0, 900), specks(6, 150, 80, 1.5, 9, 60, 800)];

/** In the order in which they lie over each other. */
export const BITS: readonly Bit[] = [...DUST, LIGHT, ...STREAKS, ...SPECKS, ...shell()];

/** The box round a drawing. It is no larger than that, so that the graphics chip has little to paint. */
export function boxOf({ shapes }: Bit): { x: number; y: number; width: number; height: number } {
  const all = shapes.flatMap(({ points }) => points);
  const [x, y] = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1]))];
  return { x, y, width: Math.max(...all.map((p) => p[0])) - x, height: Math.max(...all.map((p) => p[1])) - y };
}

const FRAMES = 10;

/** The way of a bit, for `element.animate`. `height`: of the letter, in CSS pixels. */
export function wayOf(bit: Bit, height: number): Keyframe[] {
  const { towards, from = [0, 0], flies, turns, grows, thins = grows, tilt = 0, drag, fades } = bit;
  return Array.from({ length: FRAMES + 1 }, (_, i) => {
    const time = i / FRAMES;
    const way = (1 - Math.exp(-drag * time)) / (1 - Math.exp(-drag));
    const [toX, toY] = spot(towards, flies);
    const [x, y] = [mix(from[0], toX, way) * height, mix(from[1], toY, way) * height];
    return {
      transform: `translate(${round(x)}px, ${round(y)}px) rotate(${round(tilt + turns * way)}deg) scale(${round(mix(...grows, way))}, ${round(mix(...thins, thins === grows ? way : time))})`,
      opacity: time <= fades ? 1 : round((1 - time) / (1 - fades)),
      offset: time,
    };
  });
}

export function pathOf({ points, isSoft }: Shape): string {
  const at = ([x, y]: Point) => `${round(x * 100)} ${round(y * 100)}`;
  if (!isSoft) return `M${points.map(at).join('L')}Z`;
  const halfway = (i: number): Point => {
    const [a, b] = [points[i % points.length]!, points[(i + 1) % points.length]!];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  return `M${at(halfway(0))}${points.map((_, i) => `Q${at(points[(i + 1) % points.length]!)} ${at(halfway(i + 1))}`).join('')}Z`;
}

const stops = (list: readonly (readonly [offset: number, color: string, opacity?: number])[]): string =>
  list.map(([offset, color, opacity = 1]) => `<stop offset="${offset}" stop-color="${color}" stop-opacity="${opacity}"/>`).join('');

/** Dust in the colours of the sky, light and streaks in the ones of the rifts. Painted once: nothing glows, and nothing is blurred. */
const COLOURS = `<svg width="0" height="0"><defs>
<radialGradient id="burst-sand">${stops([[0, '#8d7a62', 0.42], [0.6, '#5c4d3f', 0.26], [1, GALAXY.rose, 0]])}</radialGradient>
<radialGradient id="burst-teal">${stops([[0, '#6f8a84', 0.36], [0.6, GALAXY.cool, 0.26], [1, GALAXY.cool, 0]])}</radialGradient>
<radialGradient id="burst-light">${stops([[0, MARK], [0.3, '#ffe9c4', 0.85], [0.65, GLOBE.heat, 0.28], [1, GLOBE.ember, 0]])}</radialGradient>
<linearGradient id="burst-streak">${stops([[0, GLOBE.ember, 0], [0.5, GLOBE.ember], [1, GLOBE.heat]])}</linearGradient>
</defs></svg>`;

function draw(bit: Bit, height: number, left: number, top: number): HTMLElement {
  const { x, y, width, height: high } = boxOf(bit);
  const box = document.createElement('div');
  box.className = 'word__bit';
  Object.assign(box.style, {
    left: `${left + x * height}px`,
    top: `${top + y * height}px`,
    width: `${width * height}px`,
    height: `${high * height}px`,
    transformOrigin: `${(bit.pivot[0] - x) * height}px ${(bit.pivot[1] - y) * height}px`,
  });
  const paths = bit.shapes.map((shape) => `<path fill="${shape.fill}" d="${pathOf(shape)}"/>`).join('');
  box.innerHTML = `<svg viewBox="${[x, y, width, high].map((n) => round(n * 100)).join(' ')}">${paths}</svg>`;
  return box;
}

export interface Burst {
  go: () => void;
  /** Takes it all away, and brings back the O. */
  clear: () => void;
}

/**
 * Lays the burst out unseen, while the O still shakes. At the bang the drawings only have to
 * set off: making them then would cost a slow phone a tenth of a second, in the worst moment.
 */
export function layBurst(o: HTMLElement): Burst {
  const colours = document.createElement('div');
  colours.innerHTML = COLOURS;
  o.after(colours);
  let height = 0;
  let left = 0;
  let top = 0;
  let boxes: HTMLElement[] = [];
  let gone: Animation | undefined;
  /** Again only if the O has moved since, as when a phone is turned. */
  const lay = () => {
    if (o.offsetHeight === height && o.offsetLeft === left && o.offsetTop === top) return;
    // The O stands on its middle: `.word__letter[data-letter='O']` in `index.html`.
    [height, left, top] = [o.offsetHeight, o.offsetLeft, o.offsetTop];
    for (const box of boxes) box.remove();
    boxes = height ? BITS.map((bit) => draw(bit, height, left, top)) : [];
    colours.after(...boxes);
  };
  lay();
  return {
    go() {
      lay();
      gone = o.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: 'forwards' });
      boxes.forEach((box, i) => {
        const { delay, lasts, isThere } = BITS[i]!;
        // The parts of the O wait squeezed together. Everything else is not seen before its turn.
        box.animate(wayOf(BITS[i]!, height), { duration: lasts, delay, fill: isThere ? 'both' : 'forwards' });
      });
    },
    clear() {
      gone?.cancel();
      for (const box of [colours, ...boxes]) box.remove();
    },
  };
}
