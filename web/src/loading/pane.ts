/**
 * A pane of glass that can be cut into pieces. Pure geometry, in CSS pixels.
 *
 * A cut runs inside one piece, from border to border, so it always stops where it
 * meets an older one. Real cracks do the same. Neighbouring pieces share their corner
 * points, so the pieces always fill the pane exactly.
 */

export interface Point {
  x: number;
  y: number;
}

/** Where a cut meets the border of a piece: a new point on side `side`, or its corner there. */
export interface End {
  point: Point;
  side: number;
  isCorner: boolean;
}

export interface Cut {
  piece: Point[];
  start: End;
  inner: Point[];
  end: End;
}

export const along = (a: Point, b: Point, k: number): Point => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
export const between = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const angleOf = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
export const ahead = (from: Point, heading: number, length: number): Point => ({
  x: from.x + Math.cos(heading) * length,
  y: from.y + Math.sin(heading) * length,
});

export class Pane {
  pieces: Point[][];
  /** Every cut made, each as a line. A later cut that ends on one puts its end into it. */
  readonly lines: Point[][] = [];

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.pieces = [
      [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: width, y: height },
        { x: 0, y: height },
      ],
    ];
  }

  /** Makes the cut and returns it as a line of points, or null if it would leave a splinter. */
  make(cut: Cut, leastSide = 0): Point[] | null {
    const { piece, start, inner, end } = cut;
    if (!isGood(cut, leastSide)) return null;
    this.pieces = [...this.pieces.filter((p) => p !== piece), ...halvesOf(cut)];
    for (const { point, side, isCorner } of [start, end]) {
      if (isCorner) continue;
      const a = piece[side]!;
      const b = piece[(side + 1) % piece.length]!;
      for (const ring of this.pieces) putBetween(ring, a, b, point, true);
      for (const line of this.lines) putBetween(line, a, b, point, false);
    }
    const line = [start.point, ...inner, end.point];
    this.lines.push(line);
    return line;
  }

  /** The piece that a line from `from` enters first. `from` lies in a piece or on its border. */
  pieceAhead(from: Point, heading: number): Point[] | undefined {
    const next = ahead(from, heading, 0.05);
    return this.pieces.find((p) => holds(p, next));
  }
}

function putBetween(line: Point[], a: Point, b: Point, point: Point, isLoop: boolean) {
  const i = line.indexOf(a);
  if (i < 0) return;
  const n = line.length;
  const next = isLoop ? (i + 1) % n : i + 1;
  const before = isLoop ? (i + n - 1) % n : i - 1;
  if (line[next] === b) line.splice(i + 1, 0, point);
  else if (line[before] === b) line.splice(i, 0, point);
}

function halvesOf({ piece, start, inner, end }: Cut): [Point[], Point[]] {
  const ring = piece.flatMap((p, i) => [p, ...[start, end].filter((e) => !e.isCorner && e.side === i).map((e) => e.point)]);
  const i = ring.indexOf(start.point);
  const j = ring.indexOf(end.point);
  const walk = (from: number, to: number) => {
    const points = [];
    for (let k = (from + 1) % ring.length; k !== to; k = (k + 1) % ring.length) points.push(ring[k]!);
    return points;
  };
  return [
    [start.point, ...inner, end.point, ...walk(j, i)],
    [end.point, ...[...inner].reverse(), start.point, ...walk(i, j)],
  ];
}

function isGood(cut: Cut, leastSide: number) {
  const { piece, start, end } = cut;
  if (start.point === end.point) return false;
  if (!start.isCorner && !end.isCorner && start.side === end.side) return false;
  for (const { point, side, isCorner } of [start, end]) {
    if (isCorner) continue;
    if (Math.min(between(point, piece[side]!), between(point, piece[(side + 1) % piece.length]!)) < leastSide) return false;
  }
  return halvesOf(cut).every((half) => half.length > 2 && measure(half).area > leastSide ** 2);
}

/** The first border of the piece that the way from `a` to `b` meets, past `a` itself. */
export function firstHit(piece: readonly Point[], a: Point, b: Point): End | null {
  let best = Infinity;
  let end: End | null = null;
  for (let side = 0; side < piece.length; side++) {
    const p = piece[side]!;
    const q = piece[(side + 1) % piece.length]!;
    const cross = (b.x - a.x) * (q.y - p.y) - (b.y - a.y) * (q.x - p.x);
    if (cross === 0) continue;
    const t = ((p.x - a.x) * (q.y - p.y) - (p.y - a.y) * (q.x - p.x)) / cross;
    const k = ((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / cross;
    if (t < 1e-6 || t > 1 || k < 0 || k > 1 || t >= best) continue;
    best = t;
    end = { point: along(p, q, k), side, isCorner: false };
  }
  return end;
}

export function holds(corners: readonly Point[], { x, y }: Point): boolean {
  let isInside = false;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) isInside = !isInside;
  }
  return isInside;
}

export function measure(corners: readonly Point[]): { area: number; centre: Point } {
  let area = 0;
  let x = 0;
  let y = 0;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    const cross = a.x * b.y - b.x * a.y;
    area += cross / 2;
    x += ((a.x + b.x) * cross) / 6;
    y += ((a.y + b.y) * cross) / 6;
  });
  return { area, centre: { x: x / area, y: y / area } };
}
