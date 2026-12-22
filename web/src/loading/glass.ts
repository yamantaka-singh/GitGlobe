import { seeded } from '../globe/seeded';

/**
 * The pane of glass in front of the planet while the map loads: where it cracks,
 * when each crack runs, and how the pieces fall. Pure numbers, in CSS pixels.
 * `paint.ts` draws it.
 *
 * The pane is cut in two, then each part again, along jagged lines that stop
 * where they meet an older one. That is how glass under pressure breaks: no
 * centre, no rings. The first cuts are the cracks that show while the map loads.
 * All the others race out from them when the pane gives way.
 */

export interface Point {
  x: number;
  y: number;
}

/** A crack that grows while the map loads, along the borders of shards. */
export interface Crack {
  /** Places in `Glass.nodes`, from where it starts to where it stops. */
  path: readonly number[];
  /** The length of the crack up to each of them, in pixels. */
  reach: readonly number[];
  /** Half its width where it starts, once it is whole. */
  gap: number;
  /** When it runs, on the clock of `Glass.clock`. */
  begins: number;
  stops: number;
  isFork: boolean;
}

/** A border between two shards, and the seconds into the break at which it cracks. */
export interface Join {
  from: number;
  to: number;
  start: number;
  end: number;
  /** Already open when the break starts. */
  isEarly: boolean;
}

export interface Shard {
  corners: readonly Point[];
  /** The same corners as places in `Glass.nodes`. */
  ring: readonly number[];
  centre: Point;
  /** 0 for the first piece to come loose, 1 for the last. */
  order: number;
  /** How it tips once it is loose, -1 to 1 each way. Small shards tip further. */
  lean: Point;
  /** Seconds into the break at which it is cut free on every side. */
  cutAt: number;
}

export interface Glass {
  width: number;
  height: number;
  nodes: readonly Point[];
  shards: readonly Shard[];
  cracks: readonly Crack[];
  joins: readonly Join[];
  /** The cracks' own time at even steps of load, so that an even load looks even. */
  clock: readonly number[];
}

type Random = () => number;

const TURN = 2 * Math.PI;
const SHARDS = 78;
/** The other cracks need this long to cross the pane. */
const RACE_SECONDS = 0.38;
/** Every piece holds until this moment of the break. Then the first one falls. */
export const LOOSE_SECONDS = 0.48;
/** A pane that is well composed on wide and on upright screens. */
const SEED = 53;

const along = (a: Point, b: Point, k: number): Point => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
const between = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const angleOf = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (u: number) => u * u * (3 - 2 * u);

export function breakGlass(width: number, height: number, seed = SEED): Glass {
  // A window can be measured before it has a size.
  const w = Number.isFinite(width) ? Math.max(1, width) : 1;
  const h = Number.isFinite(height) ? Math.max(1, height) : 1;
  const random = seeded(seed);
  const unit = 0.8 * Math.sqrt(w * h);

  const pane = new Pane(w, h);
  const strands = addFirstCracks(pane, unit, random);
  fillPane(pane, strands, unit, random);

  const nodes = [...new Set(pane.pieces.flat())];
  const placeOf = new Map(nodes.map((p, i) => [p, i]));
  const cracks = strands.map(({ line, tip, ...crack }) => {
    const points = line.slice(0, line.indexOf(tip) + 1);
    const reach = [0];
    points.slice(1).forEach((p, i) => reach.push(reach[i]! + between(points[i]!, p)));
    return { ...crack, path: points.map((p) => placeOf.get(p)!), reach };
  });
  const joins = raceJoins(pane, nodes, placeOf, cracks, random);
  const open = strands.flatMap(shownOf);
  const shards = pane.pieces.map((corners) => {
    const { area, centre } = measure(corners);
    const tip = Math.min(1, 0.3 + (0.06 * unit) / Math.sqrt(area)) * (0.45 + 0.55 * random());
    const way = random() * TURN;
    const ring = corners.map((p) => placeOf.get(p)!);
    const own = new Set(ring);
    return {
      corners: corners.map(({ x, y }) => ({ x, y })),
      ring,
      centre,
      // Pieces beside the first cracks go first, but not like clockwork.
      order: nearest(centre, open) / unit + 0.35 * random(),
      lean: { x: Math.cos(way) * tip, y: Math.sin(way) * tip },
      cutAt: Math.max(0, ...joins.filter((j) => own.has(j.from) && own.has(j.to)).map((j) => j.end)),
    };
  });
  const orders = shards.map((s) => s.order);
  const first = Math.min(...orders);
  const last = Math.max(...orders);

  return {
    width: w,
    height: h,
    nodes: nodes.map(({ x, y }) => ({ x, y })),
    shards: shards.map((s) => ({ ...s, order: (s.order - first) / (last - first || 1) })),
    cracks,
    joins,
    clock: setClock(cracks),
  };
}

// ------------------------------------------------------------------ cutting

/** Where a cut meets the border of a piece: a new point on side `side`, or its corner there. */
interface End {
  point: Point;
  side: number;
  isCorner: boolean;
}

interface Cut {
  piece: Point[];
  start: End;
  inner: Point[];
  end: End;
}

/** The pane while it is being cut. Neighbouring pieces share their corner points. */
class Pane {
  pieces: Point[][];
  /** Lines to keep complete when a later cut puts a new point on them. */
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

  isRim(a: Point, b: Point) {
    return (a.x === b.x && (a.x === 0 || a.x === this.width)) || (a.y === b.y && (a.y === 0 || a.y === this.height));
  }

  /** Makes the cut and returns it as a line of points. */
  make(cut: Cut): Point[] {
    const { piece, start, inner, end } = cut;
    const halves = halvesOf(cut);
    this.pieces = [...this.pieces.filter((p) => p !== piece), ...halves];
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

/** Runs a line from a point in or on a piece until it leaves the piece. `jag` is how rough it is, up to 1. */
function march(piece: readonly Point[], from: Point, heading: number, step: number, jag: number, random: Random) {
  const points: Point[] = [];
  const bow = 0.5 * (random() - 0.5) * jag;
  let off = 0;
  let at = from;
  for (let i = 0; i < 120; i++) {
    // Mostly small changes of direction, and now and then a sharp one.
    off = 0.4 * off + (random() - 0.5) * (random() < 0.2 ? 1.7 : 0.7) * jag;
    const angle = heading + Math.max(-1.1, Math.min(1.1, off + bow * Math.min(1, i / 12)));
    const length = step * (0.35 + 1.3 * random() ** 1.5);
    const next = { x: at.x + Math.cos(angle) * length, y: at.y + Math.sin(angle) * length };
    if (i === 0 && !holds(piece, along(at, next, 1e-3))) return null;
    const end = firstHit(piece, at, next);
    if (end) return { points, end };
    points.push(next);
    at = next;
  }
  return null;
}

/** The first border of the piece that the way from `a` to `b` meets. */
function firstHit(piece: readonly Point[], a: Point, b: Point): End | null {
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

function holds(corners: readonly Point[], { x, y }: Point) {
  let isInside = false;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) isInside = !isInside;
  }
  return isInside;
}

/** 1 for a circle, near 0 for a splinter. */
function roundness(corners: readonly Point[]) {
  const around = corners.reduce((sum, p, i) => sum + between(p, corners[(i + 1) % corners.length]!), 0);
  return (4 * Math.PI * measure(corners).area) / around ** 2;
}

/** False for a cut that would leave crumbs or splinters. */
function isGood(cut: Cut, leastSide: number, leastRoundness: number) {
  const { piece, start, end } = cut;
  if (!start.isCorner && !end.isCorner && start.side === end.side) return false;
  for (const { point, side, isCorner } of [start, end]) {
    if (isCorner) continue;
    if (Math.min(between(point, piece[side]!), between(point, piece[(side + 1) % piece.length]!)) < leastSide) return false;
  }
  return halvesOf(cut).every((half) => measure(half).area > leastSide ** 2 * 4 && roundness(half) > leastRoundness);
}

function measure(corners: readonly Point[]) {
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

// --------------------------------------------------------- the first cracks

/** A first crack while the pane is being cut. It shows as far as `tip`. */
interface Strand {
  line: Point[];
  tip: Point;
  gap: number;
  begins: number;
  stops: number;
  isFork: boolean;
}

/** The part of a strand that shows while the map loads. */
const shownOf = ({ line, tip }: Strand) => line.slice(0, line.indexOf(tip) + 1);
/** The distance to the nearest of some points, or Infinity if there are none. */
const nearest = (p: Point, points: readonly Point[]) => points.reduce((least, q) => Math.min(least, between(p, q)), Infinity);

/** How long each first crack is, as a share of the pane. The order in which they run. */
const LENGTHS = [0.58, 0.5, 0.4, 0.3];

function addFirstCracks(pane: Pane, unit: number, random: Random): Strand[] {
  const strands: Strand[] = [];
  const count = random() < 0.4 ? 3 : 4;
  const turn = random();
  for (let i = 0; i < count; i++) {
    const begins = (i / count) * 0.8 + 0.05 * random() * Math.min(1, i);
    const isInside = i === 1;
    const spots = strands.flatMap(shownOf);
    for (let attempt = 0; attempt < 400; attempt++) {
      // Late attempts ask for less, so that a cramped pane still gets its cracks.
      const wanted = LENGTHS[i]! * unit * (0.85 + 0.3 * random()) * (1 - attempt / 500);
      const start = isInside
        ? { x: pane.width * (0.25 + 0.5 * random()), y: pane.height * (0.25 + 0.5 * random()) }
        : rimPoint(pane, turn + (i + 0.5 * random()) / count);
      const room = (0.3 - 0.0003 * attempt) * unit;
      if (nearest(start, spots) < room) continue;
      const cut = isInside ? cutThrough(pane, start, random() * TURN, unit * 0.036, 1, random) : cutIn(pane, start, unit, random);
      if (!cut || !isGood(cut, unit * 0.012, 0.05)) continue;
      const tips = tipsOf(cut, start, wanted, random);
      if (!tips || tips.some((tip) => nearest(tip, spots) < 0.1 * unit)) continue;
      const line = pane.make(cut);
      const at = line.indexOf(start);
      const gap = (1.9 + 0.6 * random()) * Math.min(1, Math.max(0.62, Math.min(pane.width, pane.height) / 760));
      const run = 0.4 + 0.16 * random();
      tips.forEach((tip, side) => {
        // A crack inside the pane runs both ways, one way sooner and farther.
        const own = side === 0 ? line.slice(at) : line.slice(0, at + 1).reverse();
        pane.lines.push(own);
        strands.push({ line: own, tip, gap, begins: begins + 0.05 * side, stops: begins + run - 0.06 * side, isFork: false });
      });
      break;
    }
  }
  const forks = strands.flatMap((strand) => addForks(pane, strand, strands.flatMap(shownOf), unit, random));
  return [...strands, ...forks];
}

/** A point on the edge of the pane, `share` of the way round, clear of the corners. */
function rimPoint({ width, height }: Pane, share: number): Point {
  let at = (share % 1) * 2 * (width + height);
  const inset = (v: number, size: number) => Math.min(size * 0.9, Math.max(size * 0.1, v));
  if (at < width) return { x: inset(at, width), y: 0 };
  at -= width;
  if (at < height) return { x: width, y: inset(at, height) };
  at -= height;
  if (at < width) return { x: inset(width - at, width), y: height };
  return { x: 0, y: inset(height - (at - width), height) };
}

/** A cut from a point on the edge of the pane, inward at a slant. */
function cutIn(pane: Pane, start: Point, unit: number, random: Random): Cut | null {
  for (const piece of pane.pieces) {
    const side = piece.findIndex((a, i) => {
      const b = piece[(i + 1) % piece.length]!;
      return pane.isRim(a, b) && Math.abs(between(a, start) + between(start, b) - between(a, b)) < 1e-6;
    });
    if (side < 0) continue;
    const inward = angleOf(piece[side]!, piece[(side + 1) % piece.length]!) + TURN / 4;
    const slant = (random() < 0.5 ? -1 : 1) * (0.15 + 0.65 * random());
    const run = march(piece, start, inward + slant, unit * 0.036, 1, random);
    return run && { piece, start: { point: start, side, isCorner: false }, inner: run.points, end: run.end };
  }
  return null;
}

/** A cut both ways from a point inside a piece. */
function cutThrough(pane: Pane, middle: Point, heading: number, step: number, jag: number, random: Random): Cut | null {
  const piece = pane.pieces.find((p) => holds(p, middle));
  const there = piece && march(piece, middle, heading, step, jag, random);
  const back = there && march(piece, middle, heading + TURN / 2, step, jag, random);
  if (!back) return null;
  return { piece, start: back.end, inner: [...back.points.reverse(), middle, ...there.points], end: there.end };
}

/** Chooses where the visible part of a new crack stops, one way or both. Null if there is no room. */
function tipsOf({ start, inner, end }: Cut, from: Point, wanted: number, random: Random): Point[] | null {
  const line = [start.point, ...inner, end.point];
  const at = line.indexOf(from);
  const ways = at === 0 ? [line] : [line.slice(at), line.slice(0, at + 1).reverse()];
  const share = 0.6 + 0.12 * random();
  const tips = ways.map((way, i) => tipAfter(way, wanted * (at === 0 ? 1 : i === 0 ? share : 1 - share)));
  return tips.every((tip) => tip !== null) ? tips : null;
}

/** The first knot at least `wanted` along a line, if there is still some way to go after it. */
function tipAfter(line: readonly Point[], wanted: number): Point | null {
  let length = 0;
  for (let i = 1; i < line.length - 2; i++) {
    length += between(line[i - 1]!, line[i]!);
    if (length >= wanted) return line[i]!;
  }
  return null;
}

/** Splits a crack here and there. A fork leaves at a slant and is shorter. */
function addForks(pane: Pane, trunk: Strand, spots: readonly Point[], unit: number, random: Random): Strand[] {
  const path = shownOf(trunk);
  const total = lengthOf(path);
  const wanted = total > 0.4 * unit ? 2 : total > 0.16 * unit ? 1 : 0;
  const forks: Strand[] = [];
  for (let attempt = 0; attempt < 40 && forks.length < wanted; attempt++) {
    const i = 1 + Math.floor(random() * (path.length - 2));
    const from = path[i];
    if (!from || i >= path.length - 1) continue;
    const share = lengthOf(path.slice(0, i + 1)) / total;
    if (share < 0.18 || share > 0.85 || forks.some((f) => between(f.line[0]!, from) < 0.12 * unit)) continue;
    const heading = angleOf(path[i - 1]!, path[i + 1]!) + (random() < 0.5 ? -1 : 1) * (0.5 + 0.5 * random());
    const ahead = { x: from.x + Math.cos(heading) * unit * 0.01, y: from.y + Math.sin(heading) * unit * 0.01 };
    const piece = pane.pieces.find((p) => p.includes(from) && holds(p, ahead));
    const run = piece && march(piece, from, heading, unit * 0.028, 1, random);
    if (!run) continue;
    const cut = { piece, start: { point: from, side: piece.indexOf(from), isCorner: true }, inner: run.points, end: run.end };
    const tip = tipAfter([from, ...run.points, run.end.point], unit * (0.07 + 0.13 * random()));
    if (!tip || !isGood(cut, unit * 0.01, 0.05) || nearest(tip, spots) < 0.035 * unit) continue;
    // It sets off just after the crack has passed.
    const passed = trunk.begins + (trunk.stops - trunk.begins) * timeAt(share);
    const line = pane.make(cut);
    forks.push({
      line,
      tip,
      gap: trunk.gap * (0.45 + 0.2 * random()),
      begins: passed + 0.02,
      stops: passed + 0.2 + 0.12 * random(),
      isFork: true,
    });
  }
  return forks;
}

const lengthOf = (line: readonly Point[]) => line.slice(1).reduce((sum, p, i) => sum + between(line[i]!, p), 0);

/** The moment, 0 to 1, at which `smooth` gets to `share`. */
function timeAt(share: number) {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    if (smooth(middle) < share) low = middle;
    else high = middle;
  }
  return high;
}

// ------------------------------------------------------ the rest of the pane

/** Cuts the largest piece for its place until there are enough. Pieces are small near the first cracks. */
function fillPane(pane: Pane, strands: readonly Strand[], unit: number, random: Random) {
  const spots = strands.flatMap(shownOf);
  const finished = new Set<Point[]>();
  const excess = new Map<Point[], number>();
  const excessOf = (piece: Point[]) => {
    const known = excess.get(piece);
    if (known !== undefined) return known;
    const { area, centre } = measure(piece);
    const value = area / (0.07 * unit + 0.47 * nearest(centre, spots)) ** 2;
    excess.set(piece, value);
    return value;
  };
  while (pane.pieces.length < SHARDS) {
    const open = pane.pieces.filter((p) => !finished.has(p));
    if (open.length === 0) return;
    const piece = open.reduce((a, b) => (excessOf(b) > excessOf(a) ? b : a));
    const cut = halve(pane, piece, unit, random);
    if (cut) pane.make(cut);
    else finished.add(piece);
  }
}

/** A cut across the long way of a piece, off the middle and at a slant. */
function halve(pane: Pane, piece: Point[], unit: number, random: Random): Cut | null {
  let ends: [Point, Point] = [piece[0]!, piece[1]!];
  for (const a of piece) for (const b of piece) if (between(a, b) > between(...ends)) ends = [a, b];
  const long = between(...ends);
  for (let attempt = 0; attempt < 24; attempt++) {
    const middle = along(...ends, 0.5 + 0.36 * (random() - 0.5));
    if (!holds(piece, middle)) continue;
    // At a slant: square corners look like streets on a map.
    const slant = (random() < 0.5 ? -1 : 1) * (0.35 + 0.7 * random());
    const heading = angleOf(...ends) + TURN / 4 + slant;
    const cut = cutThrough(pane, middle, heading, Math.max(0.03 * unit, 0.3 * long), 0.5, random);
    if (cut?.piece === piece && isGood(cut, unit * 0.007, 0.17 - 0.003 * attempt)) return cut;
  }
  return null;
}

/** Every border between shards, and when it cracks as the break spreads from the first cracks. */
function raceJoins(
  pane: Pane,
  nodes: readonly Point[],
  placeOf: ReadonlyMap<Point, number>,
  cracks: readonly { path: readonly number[] }[],
  random: Random,
): Join[] {
  const keyOf = (a: number, b: number) => (a < b ? a * nodes.length + b : b * nodes.length + a);
  const early = new Map(cracks.flatMap(({ path }) => path.slice(1).map((to, i) => [keyOf(path[i]!, to), path[i]!] as const)));
  const links = new Map<number, { a: number; b: number; cost: number; isRim: boolean }>();
  for (const piece of pane.pieces) {
    piece.forEach((p, i) => {
      const q = piece[(i + 1) % piece.length]!;
      const a = placeOf.get(p)!;
      const b = placeOf.get(q)!;
      if (links.has(keyOf(a, b))) return;
      links.set(keyOf(a, b), { a, b, cost: between(p, q) * (0.7 + 0.7 * random()), isRim: pane.isRim(p, q) });
    });
  }

  // The shortest way from any first crack to every corner.
  const at = new Float64Array(nodes.length).fill(Infinity);
  for (const { path } of cracks) for (const n of path) at[n] = 0;
  for (let changed = true; changed; ) {
    changed = false;
    for (const { a, b, cost } of links.values()) {
      if (at[a]! + cost < at[b]!) at[b] = at[a]! + cost;
      else if (at[b]! + cost < at[a]!) at[a] = at[b]! + cost;
      else continue;
      changed = true;
    }
  }
  const joins = [...links].filter(([, l]) => !l.isRim);
  const last = Math.max(...joins.map(([, { a, b, cost }]) => Math.min(at[a]!, at[b]!) + cost));
  return joins.map(([key, { a, b, cost }]) => {
    const start = early.get(key);
    if (start !== undefined) return { from: start, to: start === a ? b : a, start: 0, end: 0, isEarly: true };
    const [from, to] = at[a]! <= at[b]! ? [a, b] : [b, a];
    return {
      from,
      to,
      start: (at[from]! / last) * RACE_SECONDS,
      end: ((at[from]! + cost) / last) * RACE_SECONDS,
      isEarly: false,
    };
  });
}

// --------------------------------------------------------------- the load

const TICKS = 256;

const tipAtTime = ({ reach, begins, stops }: Crack, time: number) =>
  reach[reach.length - 1]! * smooth(clamp((time - begins) / (stops - begins)));

/** For each tick of load, the time at which that share of all the cracks has run. */
function setClock(cracks: readonly Crack[]): number[] {
  const ends = Math.max(...cracks.map((c) => c.stops));
  const total = (time: number) => cracks.reduce((sum, c) => sum + tipAtTime(c, time), 0);
  const all = total(ends);
  return Array.from({ length: TICKS + 1 }, (_, tick) => {
    if (tick === TICKS) return ends;
    let low = 0;
    let high = ends;
    for (let i = 0; i < 40; i++) {
      const middle = (low + high) / 2;
      if (total(middle) < (all * tick) / TICKS) low = middle;
      else high = middle;
    }
    return low;
  });
}

const timeOf = ({ clock }: Glass, shown: number) => {
  const tick = clamp(shown) * TICKS;
  const i = Math.min(TICKS - 1, Math.floor(tick));
  return clock[i]! + (clock[i + 1]! - clock[i]!) * (tick - i);
};

/** How far a crack has run at `shown` of 1, in pixels. */
export const tipOf = (glass: Glass, crack: Crack, shown: number) => (shown > 0 ? tipAtTime(crack, timeOf(glass, shown)) : 0);

/** 0 to 1: how fast its tip moves. It leaves and arrives gently. */
export function rushOf(glass: Glass, crack: Crack, shown: number): number {
  const u = clamp((timeOf(glass, shown) - crack.begins) / (crack.stops - crack.begins));
  return Math.sqrt(4 * u * (1 - u));
}

/** Half the width of a crack, `at` pixels from its start, when its tip has got to `tip`. */
export function gapAt(crack: Crack, at: number, tip: number): number {
  if (at >= tip) return 0;
  return crack.gap * Math.sqrt(tip / crack.reach[crack.reach.length - 1]!) * (1 - at / tip) ** 0.6;
}

/** How the shown progress moves. */
export interface Pace {
  /** Progress shown by the cracks, 0 to 1. */
  readonly shown: number;
  /** How fast it grows, in progress a second. */
  readonly speed: number;
  /** Seconds of whole glass still to show, so the crack has something to break. */
  readonly rest: number;
  /** Seconds the last frame counted for. */
  readonly step: number;
}

export const UNCRACKED: Pace = { shown: 0, speed: 0, rest: 0.4, step: 1 / 60 };

/** Top speed, and how gently it gathers and loses it. 0 to 1 takes 2.8 seconds. */
const TOP_SPEED = 0.52;
const GATHER = 0.45;
const SLOW_DOWN = 0.9;
/** One late frame may not show as a jump, so a step grows by no more than this. */
const STEP_GROWTH = 1.25;
/** The longest step, reached where every frame is late. */
const MAX_STEP = 0.1;

/**
 * One frame. Bytes arrive in bursts, so the shown progress chases the real one at
 * a speed of its own: up only, from rest, and slowing down before it stops.
 */
export function easeShown(pace: Pace, target: number, dt: number): Pace {
  const step = Math.min(Math.max(0, dt), MAX_STEP, Math.max(1 / 60, pace.step * STEP_GROWTH));
  if (pace.rest > 0) return { ...pace, step, rest: pace.rest - step };
  const gap = target - pace.shown;
  if (!(gap > 0)) return { ...pace, step, speed: 0 };
  // The speed from which it can still stop at the target.
  const limit = Math.min(TOP_SPEED, Math.sqrt(2 * SLOW_DOWN * gap));
  const speed = Math.min(limit, pace.speed + GATHER * step);
  if (speed * step >= gap) return { ...pace, step, speed: 0, shown: target };
  return { ...pace, step, speed, shown: pace.shown + speed * step };
}

// ---------------------------------------------------------------- the fall

export const BREAK_SECONDS = 2;
/** The last shard holds on this long after the first one lets go. */
const HOLD = 0.4;
const FADE_FROM = 1.5;

export interface Pose {
  /** Distance moved from its place in the pane, in pixels. */
  x: number;
  y: number;
  /** Turn in the plane of the screen, in radians. */
  turn: number;
  /** How wide it looks as it tumbles in depth: 1 is face on, 0 edge on, negative shows its back. */
  squash: number;
  alpha: number;
}

/**
 * Where a shard is, `seconds` after the break. Pass `into` to reuse an object: a
 * frame asks for every shard.
 */
export function shardPose(
  shard: Shard,
  glass: Glass,
  seconds: number,
  into: Pose = { x: 0, y: 0, turn: 0, squash: 1, alpha: 1 },
): Pose {
  const t = Math.max(0, seconds - LOOSE_SECONDS - shard.order * HOLD);
  const { lean } = shard;
  const { width, height } = glass;
  // A push to the side as it tips, which the air soon stops. Then only weight.
  const push = 0.12 * Math.min(width, height) * (1 - Math.exp(-3 * t));
  into.x = lean.x * push;
  into.y = lean.y * push * 0.4 + 0.92 * height * t * t;
  into.turn = lean.x * 0.9 * t;
  into.squash = Math.cos(Math.hypot(lean.x, lean.y) * 3.2 * t);
  into.alpha = clamp((BREAK_SECONDS - seconds) / (BREAK_SECONDS - FADE_FROM));
  return into;
}
