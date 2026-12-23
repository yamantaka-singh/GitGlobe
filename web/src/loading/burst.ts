/** A piece of the ring, in degrees from the right, the way the hands of a clock go. */
interface Piece {
  from: number;
  to: number;
  /** How far it flies, in heights of the letter. */
  flies: number;
  /** Degrees it tumbles. */
  turns: number;
}

/** Uneven on purpose: a ring that breaks into equal parts looks like a machine. */
export const PIECES: readonly Piece[] = [
  { from: 0, to: 34, flies: 1.7, turns: 160 },
  { from: 34, to: 92, flies: 1.15, turns: -90 },
  { from: 92, to: 121, flies: 2.1, turns: 240 },
  { from: 121, to: 170, flies: 1.35, turns: -130 },
  { from: 170, to: 215, flies: 1.9, turns: 110 },
  { from: 215, to: 243, flies: 1.5, turns: -260 },
  { from: 243, to: 306, flies: 1.25, turns: 80 },
  { from: 306, to: 360, flies: 1.8, turns: -150 },
];

/** The circle of the O in `index.html`. */
const MIDDLE = 50;
const RADIUS = 41.5;

const PIECE_MS = 950;
const FIRE_MS = 620;
/** Off like a shot, and slower and slower. */
const EASING = 'cubic-bezier(0.05, 0.75, 0.25, 1)';

const spot = (degrees: number): [number, number] => {
  const angle = (degrees * Math.PI) / 180;
  return [MIDDLE + RADIUS * Math.cos(angle), MIDDLE + RADIUS * Math.sin(angle)];
};
const round = (n: number): number => Math.round(n * 100) / 100;

export function pathOf({ from, to }: Piece): string {
  const [x, y] = spot(from).map(round);
  const [toX, toY] = spot(to).map(round);
  return `M${x} ${y}A${RADIUS} ${RADIUS} 0 0 1 ${toX} ${toY}`;
}

/** The way of a piece, for `element.animate`. `height`: of the letter, in CSS pixels. */
export function wayOf({ from, to, flies, turns }: Piece, height: number): Keyframe[] {
  const angle = (((from + to) / 2) * Math.PI) / 180;
  const at = (share: number): string =>
    `translate(${round(Math.cos(angle) * flies * height * share)}px, ${round(Math.sin(angle) * flies * height * share)}px) rotate(${round(turns * share)}deg) scale(${round(1 - 0.55 * share)})`;
  return [
    { transform: at(0), opacity: 1, offset: 0 },
    { transform: at(0.8), opacity: 1, offset: 0.55 },
    { transform: at(1), opacity: 0, offset: 1 },
  ];
}

const SVG = 'http://www.w3.org/2000/svg';

function draw(tag: 'path' | 'circle', attributes: Record<string, string>): HTMLElement {
  const box = document.createElement('div');
  box.className = 'word__piece';
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  const line = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) line.setAttribute(name, value);
  svg.append(line);
  box.append(svg);
  return box;
}

/**
 * Breaks the O into pieces that fly off, with a ring of fire running out between them.
 * Each is a small drawing that only moves and fades. Returns what clears it all away.
 */
export function burst(o: HTMLElement): () => void {
  const height = o.offsetHeight;
  if (!height) return () => {};
  const { offsetLeft, offsetTop } = o;
  const place = (box: HTMLElement) => {
    // The O stands on its middle: `.word__letter[data-letter='O']` in `index.html`.
    box.style.left = `${offsetLeft - height / 2}px`;
    box.style.top = `${offsetTop - height / 2}px`;
    box.style.width = box.style.height = `${height}px`;
    return box;
  };

  const pieces = PIECES.map((piece) => {
    const box = place(draw('path', { d: pathOf(piece) }));
    const [x, y] = spot((piece.from + piece.to) / 2);
    box.style.transformOrigin = `${x}% ${y}%`;
    return box;
  });
  const fire = place(draw('circle', { cx: '50', cy: '50', r: '48', class: 'word__fire' }));
  o.after(fire, ...pieces);
  const gone = o.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: 'forwards' });
  fire.animate(
    [{ transform: 'scale(1)', opacity: 0.95 }, { transform: 'scale(3.4)', opacity: 0 }],
    { duration: FIRE_MS, easing: EASING, fill: 'both' },
  );
  pieces.forEach((box, i) => box.animate(wayOf(PIECES[i]!, height), { duration: PIECE_MS, easing: EASING, fill: 'both' }));
  return () => {
    gone.cancel();
    for (const box of [fire, ...pieces]) box.remove();
  };
}
