import { seeded } from '../globe/seeded';
import { ahead, along, angleOf, between, type Cut, type End, firstHit, holds, measure, Pane, type Point } from './pane';

export type { Point } from './pane';

/**
 * The pane of glass in front of the planet while the map loads, and four blows of a
 * hammer: low on the left, at the top, at the right, and in the middle. Pure numbers,
 * in CSS pixels. `paint.ts` draws it.
 *
 * Drawn from photographs of struck windows. Each blow leaves a crushed white spot, many
 * uneven rays, and broken rings between them that get wider apart. A crack stops where
 * it meets an older one. Only the last blow runs through the whole pane, and then
 * nothing holds it any more.
 */

export const BLOWS = 4;
const LAST = BLOWS - 1;

/** The cracks of a blow need this long to get to the far end. */
export const CRACK_SECONDS = [0.24, 0.24, 0.24, 0.3] as const;
/** They leave at full speed and slow down on the way: 1 would be an even pace. */
const SLOWING = 1.8;
/** How long the grains knocked out by a blow are in the air: less than from one blow to the next. */
export const CHIP_SECONDS = 0.45;
/** After the last blow, the broken pane holds until this moment. Then the first piece falls. */
export const LOOSE_SECONDS = 0.4;
export const BREAK_SECONDS = 2;

/** A crumb of crushed glass: three corners around its place. */
export interface Crumb {
  at: Point;
  corners: readonly Point[];
  /** 0 to 1. */
  light: number;
}

/** A grain in the air. */
export interface Chip extends Crumb {
  /** Pixels a second. */
  speed: Point;
  /** Radians a second. */
  spin: number;
}

export interface Hit extends Point {
  /** How far its rings reach. */
  size: number;
  crumbs: readonly Crumb[];
  chips: readonly Chip[];
}

/** A crack between two pieces. */
export interface Edge {
  /** Places in `Glass.nodes`, the one nearer to the blow first. */
  from: number;
  to: number;
  blow: number;
  /** Seconds after the blow. */
  start: number;
  end: number;
  /** How wide open it is at each end, 0 to 1. */
  force: number;
  forceTo: number;
  /** How much light it catches, 0 to 1. */
  glint: number;
}

/** A fine crack that ends in the middle of the glass. */
export interface Hair {
  points: readonly Point[];
  blow: number;
  start: number;
  end: number;
  force: number;
}

export interface Shard {
  corners: readonly Point[];
  /** The same corners as places in `Glass.nodes`. */
  ring: readonly number[];
  centre: Point;
  /** The blow that cuts it free on every side, and how many seconds after. */
  blow: number;
  cutAt: number;
  /** 0 for the first piece to come loose, 1 for the last. */
  order: number;
  /** How it tips once it is loose, -1 to 1 each way. Small pieces tip further. */
  lean: Point;
  /** 1 at the heart of a blow, 0 outside its rings. */
  crushed: number;
}

export interface Glass {
  width: number;
  height: number;
  hits: readonly Hit[];
  nodes: readonly Point[];
  edges: readonly Edge[];
  hairs: readonly Hair[];
  shards: readonly Shard[];
}

type Random = () => number;

const TURN = 2 * Math.PI;
const SEED = 7;

/** Where the hammer lands, as shares of the pane, on a wide and on an upright screen. The last one is the planet. */
const PLACES = {
  wide: [
    [0.21, 0.69],
    [0.61, 0.17],
    [0.87, 0.6],
    [0.5, 0.44],
  ],
  upright: [
    [0.26, 0.76],
    [0.6, 0.15],
    [0.85, 0.6],
    [0.5, 0.44],
  ],
} as const;
/** How far the rings of each blow reach, as a share of the pane. */
const SIZES = [0.21, 0.18, 0.2, 0.3];
/** Rays that run on until something stops them, and all rays. */
const LONG_RAYS = [5, 5, 5, 9];
const RAYS = [19, 17, 18, 26];
/** Where the rings are, as shares of the size. Uneven, and closer together near the blow. */
const RINGS = [0.1, 0.19, 0.31, 0.47, 0.7];
/** The rings of the last blow go on across the pane. */
const WIDE_RINGS = [1.45, 2.1, 2.9];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** The turn from one angle to another, -π to π. */
const turnTo = (from: number, to: number) => ((((to - from + Math.PI) % TURN) + TURN) % TURN) - Math.PI;

/** What is known about a cut besides its line. */
interface Crack {
  line: Point[];
  blow: number;
  isRing: boolean;
}

export function breakGlass(width: number, height: number, seed = SEED): Glass {
  // A window can be measured before it has a size.
  const w = Number.isFinite(width) ? Math.max(1, width) : 1;
  const h = Number.isFinite(height) ? Math.max(1, height) : 1;
  const random = seeded(seed);
  const unit = 0.8 * Math.sqrt(w * h);
  const places = PLACES[w > h ? 'wide' : 'upright'];
  const spots = places.map(([x, y], i) => ({ x: x * w, y: y * h, size: SIZES[i]! * unit }));

  const work = new Work(new Pane(w, h), spots, unit, random);
  for (let blow = 0; blow < BLOWS; blow++) work.strike(blow);
  work.fill();

  const hits = spots.map((spot, blow) => ({ ...spot, ...debrisOf(spot, blow, random) }));
  return assemble(work, hits, w, h, random);
}

// ------------------------------------------------------------------ the blows

class Work {
  readonly cracks: Crack[] = [];
  readonly hairs: Hair[] = [];

  constructor(
    readonly pane: Pane,
    readonly spots: readonly (Point & { size: number })[],
    readonly unit: number,
    readonly random: Random,
  ) {}

  private cut(cut: Cut | null, blow: number, isRing: boolean, leastSide = 0): boolean {
    const line = cut && this.pane.make(cut, leastSide);
    if (line) this.cracks.push({ line, blow, isRing });
    return Boolean(line);
  }

  strike(blow: number) {
    const { random, pane } = this;
    const spot = this.spots[blow]!;
    // Fewer rays on a small screen, or they would run together.
    const count = Math.round(RAYS[blow]! * Math.min(1, Math.max(0.7, spot.size / 150)));
    const phase = random() * TURN;
    const headings = Array.from({ length: count }, (_, i) => phase + ((i + 0.8 * (random() - 0.5)) / count) * TURN);
    const long = this.chooseLong(blow, headings);

    this.openHeart(blow, long);
    const heart = () => pane.pieces.filter((p) => p.includes(this.heart!));
    if (blow === LAST) for (const reach of [...WIDE_RINGS].reverse()) for (const piece of heart()) this.addRing(piece, blow, reach, 0.12);
    // No two sides break equally far out, or it would look like a spider's web.
    for (const piece of heart()) this.addRing(piece, blow, 0.72 + 0.5 * random(), 0.3);
    for (const heading of headings) if (!long.includes(heading)) this.addShortRay(blow, heading);
    for (const piece of heart()) this.addRings(piece, blow);
    for (let i = 0; i < 1.3 * count; i++) this.addSplinter(blow);
  }

  /** The corner that all the pieces round the present blow share. */
  private heart: Point | null = null;

  /** Rays that keep clear of the places where the hammer still has to land, spread all round. */
  private chooseLong(blow: number, headings: readonly number[]): number[] {
    const spot = this.spots[blow]!;
    const roomOf = (heading: number) =>
      Math.min(
        1,
        ...this.spots.slice(blow + 1).map((later) => {
          const off = turnTo(angleOf(spot, later), heading);
          if (Math.abs(off) > TURN / 4) return 1;
          return (between(spot, later) * Math.abs(Math.sin(off))) / (1.15 * later.size);
        }),
      );
    const chosen: number[] = [];
    while (chosen.length < Math.min(LONG_RAYS[blow]!, headings.length)) {
      const worth = (heading: number) =>
        roomOf(heading) * 1.4 + Math.min(1.1, ...chosen.map((other) => Math.abs(turnTo(other, heading)))) + 0.15 * this.random();
      const open = headings.filter((heading) => !chosen.includes(heading)).map((heading) => ({ heading, worth: worth(heading) }));
      chosen.push(open.reduce((a, b) => (b.worth > a.worth ? b : a)).heading);
    }
    return chosen;
  }

  /** The first two rays make one cut through the place of the blow. The others start from there. */
  private openHeart(blow: number, long: readonly number[]) {
    const { x, y, size } = this.spots[blow]!;
    const heart = { x, y };
    this.heart = heart;
    const piece = this.pane.pieces.find((p) => holds(p, heart));
    if (!piece) return;
    // Two rays can end on the same side of a piece, which cuts nothing. Then another two have to do.
    for (const first of long) {
      const others = long.filter((heading) => heading !== first);
      const facing = others.reduce((a, b) => (Math.abs(turnTo(first, b)) > Math.abs(turnTo(first, a)) ? b : a));
      const there = this.run(piece, heart, first, size);
      const back = this.run(piece, heart, facing, size);
      if (!there || !back) continue;
      const inner = [...[...back.points].reverse(), heart, ...there.points];
      if (!this.cut({ piece, start: back.end, inner, end: there.end }, blow, false)) continue;
      this.goOn(blow, there);
      this.goOn(blow, back);
      for (const heading of others) if (heading !== facing) this.addRay(blow, heart, heading);
      return;
    }
  }

  private addRay(blow: number, from: Point, heading: number): boolean {
    const piece = this.pane.pieceAhead(from, heading);
    const side = piece ? piece.indexOf(from) : -1;
    const run = piece && side >= 0 && this.run(piece, from, heading, this.spots[blow]!.size);
    if (!run) return false;
    const isMade = this.cut({ piece, start: { point: from, side, isCorner: true }, inner: run.points, end: run.end }, blow, false, 1);
    if (isMade) this.goOn(blow, run);
    return isMade;
  }

  /** The last blow goes through the whole pane: its rays start again behind each older crack. */
  private goOn(blow: number, { end, heading }: Run) {
    const { x, y } = end.point;
    if (blow !== LAST || x <= 0 || y <= 0 || x >= this.pane.width || y >= this.pane.height) return;
    this.addRay(blow, end.point, heading + 0.3 * (this.random() - 0.5));
  }

  /** A line from a point in or on a piece until it leaves the piece: long, slightly bent steps. */
  private run(piece: readonly Point[], from: Point, heading: number, size: number): Run | null {
    const { random } = this;
    const bend = 0.5 * (random() - 0.5);
    const points: Point[] = [];
    let at = from;
    let turn = heading;
    for (let i = 0; i < 80; i++) {
      const length = size * (0.12 + 0.16 * random()) * Math.min(2, 1 + 0.25 * i);
      turn += (bend * length) / this.unit + 0.1 * (random() - 0.5);
      const next = ahead(at, turn, length);
      const end = firstHit(piece, at, next);
      if (end) return { points, end, heading: turn };
      points.push(next);
      at = next;
    }
    return null;
  }

  /** A ray to the outer ring. Most go on behind it as a fine crack that ends in the glass. */
  private addShortRay(blow: number, heading: number) {
    const heart = this.heart!;
    const piece = this.pane.pieceAhead(heart, heading);
    const side = piece ? piece.indexOf(heart) : -1;
    const run = piece && side >= 0 && this.run(piece, heart, heading, this.spots[blow]!.size);
    if (!run || !this.cut({ piece, start: { point: heart, side, isCorner: true }, inner: run.points, end: run.end }, blow, false, 1)) return;
    if (this.random() < 0.8) this.addHair(blow, run.end.point, run.heading);
  }

  /** A fine straight crack close to the blow, between the rays. */
  private addSplinter(blow: number) {
    const { random } = this;
    const { size, ...spot } = this.spots[blow]!;
    const heading = random() * TURN;
    const from = size * (0.06 + 0.3 * random());
    const to = from + size * (0.12 + 0.55 * random() ** 1.6);
    const points = [0, 0.5, 1].map((k) => ahead(spot, heading + 0.05 * k * (random() - 0.5), from + (to - from) * k));
    this.hairs.push({ points, blow, start: 0, end: 0, force: 0.3 + 0.4 * random() });
  }

  private addHair(blow: number, from: Point, heading: number) {
    const { random } = this;
    const spot = this.spots[blow]!;
    const piece = this.pane.pieceAhead(from, heading);
    if (!piece) return;
    const wanted = spot.size * (0.2 + 2 * random() ** 2);
    const bend = 0.06 * (random() - 0.5);
    const points = [from];
    let at = from;
    let turn = heading;
    for (let done = 0; done < wanted; ) {
      const length = spot.size * (0.1 + 0.1 * random());
      turn += bend + 0.07 * (random() - 0.5);
      const next = ahead(at, turn, length);
      const end = firstHit(piece, at, next);
      if (end) {
        points.push(end.point);
        break;
      }
      // The hammer still has to land there.
      if (this.spots.some((later, i) => i > blow && between(later, next) < 1.1 * later.size)) break;
      points.push(next);
      at = next;
      done += length;
    }
    if (points.length < 2) return;
    this.hairs.push({ points, blow, start: 0, end: 0, force: 0.25 + 0.3 * random() });
  }

  // ---------------------------------------------------------------- the rings

  private addRings(sector: Point[], blow: number) {
    const heart = this.heart!;
    const shares = [...RINGS].reverse();
    let piece = sector;
    for (const share of shares) {
      const reach = share * this.spots[blow]!.size;
      // Closer than this, two rings are one thick line.
      if (reach < 9 || this.random() < 0.34) continue;
      if (!this.addRing(piece, blow, share, 0.24)) continue;
      piece = this.pane.pieces.slice(-2).find((p) => p.includes(heart)) ?? piece;
    }
  }

  /** Joins the two rays beside a piece, `share` of the size away from the blow. */
  private addRing(piece: Point[], blow: number, share: number, jitter: number): boolean {
    const { random } = this;
    const heart = this.heart!;
    const spot = this.spots[blow]!;
    const at = piece.indexOf(heart);
    if (at < 0) return false;
    for (let reach = share * spot.size; reach > 0.7 * share * spot.size; reach *= 0.88) {
      const some = () => reach * (1 + 2 * jitter * (random() - 0.5));
      const start = pointAt(piece, at, 1, some());
      const end = pointAt(piece, at, -1, some());
      if (!start || !end) continue;
      const from = angleOf(heart, start.point);
      // The piece lies between its two rays, on the side its corners turn to.
      const width = (turnTo(from, angleOf(heart, end.point)) + TURN) % TURN;
      const steps = Math.max(1, Math.round(width / 0.42));
      const inner = Array.from({ length: steps - 1 }, (_, i) =>
        ahead(heart, from + (width * (i + 1 + 0.5 * (random() - 0.5))) / steps, some()),
      );
      if (!isClear(piece, [start.point, ...inner, end.point])) continue;
      if (this.cut({ piece, start, inner, end }, blow, true, 0.8)) return true;
    }
    return false;
  }

  // ------------------------------------------------------- the rest of the pane

  /** The last blow also breaks every plate that is still large. */
  fill() {
    const { pane, unit, random } = this;
    const middle = this.spots[LAST]!;
    const finished = new Set<Point[]>();
    const excessOf = (piece: Point[]) => {
      const { area, centre } = measure(piece);
      return area / (0.085 * unit + 0.075 * between(centre, middle)) ** 2;
    };
    for (let i = 0; i < 160; i++) {
      const open = pane.pieces.filter((p) => !finished.has(p)).map((piece) => ({ piece, excess: excessOf(piece) }));
      if (open.length === 0) return;
      const { piece, excess } = open.reduce((a, b) => (b.excess > a.excess ? b : a));
      if (excess < 1) return;
      let isCut = false;
      for (let attempt = 0; attempt < 5 && !isCut; attempt++) isCut = this.cut(this.halve(piece, random), LAST, false, 0.006 * unit);
      if (!isCut) finished.add(piece);
    }
  }

  /** A cut across the long way of a piece, off the middle and at a slant. */
  private halve(piece: Point[], random: Random): Cut | null {
    let ends: [Point, Point] = [piece[0]!, piece[1]!];
    for (const a of piece) for (const b of piece) if (between(a, b) > between(...ends)) ends = [a, b];
    for (let attempt = 0; attempt < 16; attempt++) {
      const middle = along(...ends, 0.5 + 0.36 * (random() - 0.5));
      if (!holds(piece, middle)) continue;
      const heading = angleOf(...ends) + TURN / 4 + (random() < 0.5 ? -1 : 1) * (0.2 + 0.6 * random());
      const there = this.run(piece, middle, heading, 0.3 * this.unit);
      const back = this.run(piece, middle, heading + TURN / 2, 0.3 * this.unit);
      if (!there || !back) continue;
      const cut = { piece, start: back.end, inner: [...back.points.reverse(), middle, ...there.points], end: there.end };
      if (cut.start.side !== cut.end.side) return cut;
    }
    return null;
  }
}

interface Run {
  points: Point[];
  end: End;
  /** The direction in which it was going at the end. */
  heading: number;
}

/** The place on the border of a piece `reach` away from its corner `at`, following one of the two rays there. */
function pointAt(piece: readonly Point[], at: number, way: 1 | -1, reach: number): End | null {
  const n = piece.length;
  const heart = piece[at]!;
  const first = angleOf(heart, piece[(at + way + n) % n]!);
  for (let i = 1; i < n; i++) {
    const a = (at + way * (i - 1) + n * i) % n;
    const b = (at + way * i + n * i) % n;
    const p = piece[a]!;
    const q = piece[b]!;
    // A border that turns away is not the ray any more.
    if (Math.abs(turnTo(first, angleOf(heart, q))) > 0.3 || between(heart, q) < between(heart, p)) return null;
    const far = between(heart, q);
    if (far < reach) continue;
    const near = between(heart, p);
    const k = (reach - near) / (far - near);
    // A ring goes on from the end of its neighbour if that is close enough.
    if (far - reach < 0.07 * reach) return { point: q, side: b, isCorner: true };
    if (p !== heart && reach - near < 0.07 * reach) return { point: p, side: a, isCorner: true };
    return { point: along(p, q, k), side: way === 1 ? a : b, isCorner: false };
  }
  return null;
}

/** Whether a line between two borders of a piece stays inside. */
function isClear(piece: readonly Point[], line: readonly Point[]) {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const from = i === 1 ? along(a, b, 0.02) : a;
    const to = i === line.length - 1 ? along(a, b, 0.98) : b;
    if (!holds(piece, from) || !holds(piece, to) || firstHit(piece, from, to)) return false;
  }
  return true;
}

// ----------------------------------------------------------------- the debris

function debrisOf({ size }: { size: number }, blow: number, random: Random): Pick<Hit, 'crumbs' | 'chips'> {
  const triangle = (radius: number) => {
    const turn = random() * TURN;
    return [0, 1, 2].map((i) => ahead({ x: 0, y: 0 }, turn + ((i + 0.7 * (random() - 0.5)) / 3) * TURN, radius * (0.6 + 0.8 * random())));
  };
  // More of it on one side: a hammer never lands quite flat.
  const side = random() * TURN;
  const crumbs = Array.from({ length: blow === LAST ? 230 : 170 }, () => {
    const far = random() ** 1.5;
    const way = side + (random() + random() - 1) * 0.5 * TURN;
    const place = ahead({ x: 0, y: 0 }, way, 0.3 * size * far);
    const radius = size * (0.007 + 0.024 * random() ** 2) * (1.25 - 0.8 * far);
    return { at: place, corners: triangle(radius), light: (1 - 0.8 * far) * (0.25 + 0.75 * random()) };
  });
  const chips = Array.from({ length: blow === LAST ? 34 : 16 }, () => {
    const pace = size * (0.7 + 3 * random() ** 1.5);
    const speed = ahead({ x: 0, y: -0.5 * size }, random() * TURN, pace);
    return { at: { x: 0, y: 0 }, corners: triangle(size * (0.012 + 0.03 * random() ** 2)), light: 0.5 + 0.5 * random(), speed, spin: 24 * (random() - 0.5) };
  });
  return { crumbs, chips };
}

// -------------------------------------------------------------- the finished pane

function assemble({ pane, cracks, hairs, unit }: Work, hits: readonly Hit[], width: number, height: number, random: Random): Glass {
  const nodes = [...new Set(pane.pieces.flat())];
  const placeOf = new Map(nodes.map((p, i) => [p, i]));
  const middle = hits[LAST]!;
  const farthest = hits.map((hit) => Math.max(...nodes.map((p) => between(p, hit))));
  /** When the cracks of a blow get this far away from it. */
  const timeAt = (blow: number, distance: number) => (distance / farthest[blow]!) ** SLOWING * CRACK_SECONDS[blow]!;

  const edges = cracks.flatMap(({ line, blow, isRing }) =>
    line.slice(1).map((b, i): Edge => {
      const hit = hits[blow]!;
      const a = line[i]!;
      const [from, to] = between(a, hit) <= between(b, hit) ? [a, b] : [b, a];
      const forceAt = (p: Point) => {
        const far = between(p, hit) / hit.size;
        return isRing ? 0.08 + 0.6 * clamp(1 - 0.85 * far) : 0.22 + 0.78 * clamp(1.05 - 0.42 * far) ** 1.5;
      };
      const start = timeAt(blow, between(from, hit)) + (isRing ? 0.02 * random() : 0);
      const end = Math.max(start + 0.016, timeAt(blow, between(to, hit)));
      return { from: placeOf.get(from)!, to: placeOf.get(to)!, blow, start, end, force: forceAt(from), forceTo: forceAt(to), glint: random() };
    }),
  );

  const timed = hairs.map((hair) => {
    const hit = hits[hair.blow]!;
    const start = timeAt(hair.blow, between(hair.points[0]!, hit));
    return { ...hair, start, end: start + 0.05 + 0.1 * random() };
  });

  const around = new Map<number, Edge[]>();
  for (const edge of edges) for (const n of [edge.from, edge.to]) around.set(n, [...(around.get(n) ?? []), edge]);
  const shards = pane.pieces.map((corners): Shard => {
    const { area, centre } = measure(corners);
    const ring = corners.map((p) => placeOf.get(p)!);
    const own = new Set(ring);
    const sides = ring.flatMap((n) => around.get(n) ?? []).filter((e) => own.has(e.from) && own.has(e.to));
    const blow = Math.max(0, ...sides.map((e) => e.blow));
    const way = random() * TURN;
    const tip = Math.min(1, 0.3 + (0.05 * unit) / Math.sqrt(area)) * (0.45 + 0.55 * random());
    return {
      corners: corners.map(({ x, y }) => ({ x, y })),
      ring,
      centre,
      blow,
      cutAt: Math.max(0, ...sides.filter((e) => e.blow === blow).map((e) => e.end)),
      order: clamp(0.72 * (between(centre, middle) / farthest[LAST]!) + 0.28 * random()),
      lean: { x: Math.cos(way) * tip, y: Math.sin(way) * tip },
      crushed: Math.max(...hits.map((hit) => clamp(1 - between(centre, hit) / hit.size))),
    };
  });

  return { width, height, hits, nodes: nodes.map(({ x, y }) => ({ x, y })), edges, hairs: timed, shards };
}

// ---------------------------------------------------------------- the fall

/** The last piece holds on this long after the first one lets go. */
const HOLD = 0.42;
const FADE_FROM = 1.5;

export interface Pose {
  /** Distance moved from its place in the pane, in pixels. */
  x: number;
  y: number;
  /** Turn in the plane of the screen, in radians. */
  turn: number;
  /** How wide it looks as it tumbles in depth: 1 is face on, 0 edge on, negative shows its back. */
  squash: number;
  /** The hammer knocks the middle pieces away from the visitor, so they get smaller. */
  scale: number;
  alpha: number;
}

/**
 * Where a piece is, `seconds` after the last blow. Pass `into` to reuse an object: a
 * frame asks for every piece.
 */
export function shardPose(shard: Shard, glass: Glass, seconds: number, into: Pose = { x: 0, y: 0, turn: 0, squash: 1, scale: 1, alpha: 1 }): Pose {
  const t = Math.max(0, seconds - LOOSE_SECONDS - shard.order * HOLD);
  const { lean, centre } = shard;
  const { width, height } = glass;
  const middle = glass.hits[LAST]!;
  const far = between(centre, middle);
  const near = clamp(1 - far / (1.6 * middle.size));
  // Pushed out from the blow, which the air soon stops. Then only weight.
  const push = Math.min(width, height) * (1 - Math.exp(-4 * t));
  into.x = push * (0.08 * lean.x + (0.16 * near * (centre.x - middle.x)) / (far || 1));
  into.y = push * (0.03 * lean.y + (0.12 * near * (centre.y - middle.y)) / (far || 1)) + 1.05 * height * t * t;
  into.turn = lean.x * 1.1 * t;
  into.squash = Math.cos(Math.hypot(lean.x, lean.y) * 3.4 * t);
  into.scale = 1 / (1 + (0.25 + 1.1 * near) * t);
  into.alpha = clamp((BREAK_SECONDS - seconds) / (BREAK_SECONDS - FADE_FROM));
  return into;
}
