import { seeded } from '../globe/seeded';

/**
 * The pane of glass in front of the planet while the map loads: where it cracks,
 * when each crack runs, and how the pieces fall. Pure numbers, in CSS pixels.
 * `paint.ts` draws it.
 *
 * Cracks run out from one impact point. Some of them fork, and uneven rings join
 * them. Neighbouring shards share their corner points, so they tile the pane.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Crack {
  from: Point;
  to: Point;
  /** Load progress, 0 to 1, over which it runs from one end to the other. */
  start: number;
  end: number;
  /** A hairline that stops inside a shard. */
  fine: boolean;
}

export interface Shard {
  corners: readonly Point[];
  centre: Point;
  /** 0 at the impact, 1 for the farthest shard. */
  distance: number;
  /** How it tips once it is loose, -1 to 1 each way. Small shards tip further. */
  lean: Point;
  /** The progress at which cracks have cut it free on every side. */
  loose: number;
  flaws: readonly Crack[];
}

export interface Glass {
  width: number;
  height: number;
  impact: Point;
  shards: readonly Shard[];
  cracks: readonly Crack[];
}

/** A corner shared by shards, and the progress at which the first crack gets there. */
interface Node extends Point {
  at: number;
  onRim: boolean;
}

/** One node per ring, from the impact outward. Past the rim it repeats its last node. */
type Ray = readonly Node[];

const TURN = 2 * Math.PI;
/** Rings, as a share of the way from the impact to the farthest corner. */
const RINGS = [0.045, 0.12, 0.25, 0.45, 0.7];
/** Rays from the impact, give or take a few. */
const RAYS = 12;
/** A phone paints this many over the planet without trouble. */
const MAX_SHARDS = 80;
/** Cracks longer than this share of the pane bend on the way. */
const BENDS_FROM = 0.07;

const along = (a: Point, b: Point, k: number): Point => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
const between = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

export function breakGlass(width: number, height: number, seed: number): Glass {
  // A window can be measured before it has a size.
  const w = Number.isFinite(width) ? Math.max(1, width) : 1;
  const h = Number.isFinite(height) ? Math.max(1, height) : 1;
  const random = seeded(seed);

  // Off the middle of the planet, and higher, so the longest cracks cross it.
  const impact: Node = { x: w * (0.5 + 0.13 * (random() * 2 - 1)), y: h * (0.29 + 0.11 * random()), at: 0, onRim: false };
  const reach = Math.max(...[0, w].flatMap((x) => [0, h].map((y) => between(impact, { x, y }))));
  // In a very long pane the rays run close together, so they must run straighter.
  const wander = Math.min(1, (2.4 * Math.min(w, h)) / Math.max(w, h)) ** 2;
  const { ends, outlines } = joinRays(castRays(impact, w, h, reach, wander, random), reach, wander, random);
  const shards = outlines.map((corners) => cutShard(corners, ends, impact, reach, random));

  // The last crack is whole at 1, and everything else keeps its order before it.
  // The curve holds some of the early rush back for the second half of the load.
  const cracks = [...ends, ...shards.flatMap((s) => s.flaws)];
  const last = Math.max(...cracks.map((c) => c.end));
  const pace = (at: number) => (at / last) ** 0.75;
  const farthest = Math.max(...shards.map((s) => s.distance));
  const paced = new Map(cracks.map((c) => [c, { ...c, start: pace(c.start), end: pace(c.end) }]));

  return {
    width: w,
    height: h,
    impact: { x: impact.x, y: impact.y },
    cracks: [...paced.values()],
    shards: shards.map((s) => ({
      ...s,
      corners: s.corners.map(({ x, y }) => ({ x, y })),
      distance: s.distance / farthest,
      loose: pace(s.loose),
      flaws: s.flaws.map((c) => paced.get(c)!),
    })),
  };
}

/** Joins neighbouring rays with rings. Gives the cracks, and the outline of each shard between them. */
function joinRays(rays: readonly Ray[], reach: number, wander: number, random: () => number) {
  const ends: Crack[] = [];
  const outlines: Node[][] = [];
  const bends = new Map<Node, Map<Node, Node>>();

  /** Adds a crack from one node to another. `sag` moves its bend sideways, as a share of its length. */
  const run = (from: Node, to: Node, start: number, end: number, sag: number) => {
    if (between(from, to) < BENDS_FROM * reach) {
      ends.push({ from, to, start, end, fine: false });
      return;
    }
    const k = 0.35 + 0.3 * random();
    const p = along(from, to, k);
    const at = start + (end - start) * k;
    const bend = { x: p.x + (from.y - to.y) * sag, y: p.y + (to.x - from.x) * sag, at, onRim: false };
    ends.push({ from, to: bend, start, end: at, fine: false }, { from: bend, to, start: at, end, fine: false });
    for (const [a, b] of [[from, to], [to, from]] as const) bends.set(a, (bends.get(a) ?? new Map()).set(b, bend));
  };

  const runRing = (a: Node, b: Node) => {
    const start = Math.max(a.at, b.at) + 0.03 + 0.16 * random();
    const end = start + 0.05 + 0.3 * (between(a, b) / reach) * (0.6 + 0.8 * random());
    // Rings bulge away from the blow, but not through the edge of the pane.
    const bulge = a.onRim || b.onRim ? 0 : (0.015 + 0.07 * random()) * wander;
    if (random() < 0.5) run(a, b, start, end, -bulge);
    else run(b, a, start, end, bulge);
  };

  rays.forEach((ray, i) => {
    const next = rays[(i + 1) % rays.length]!;
    // Two rays are one line up to the point where they fork.
    let inner = 0;
    while (ray[inner + 1] === next[inner + 1]) inner++;
    for (let ring = inner + 1; ring < ray.length; ring++) {
      const a = ray[ring]!;
      const b = next[ring]!;
      if (ring < ray.length - 1) {
        if (a.onRim && b.onRim) continue;
        // A missing piece of ring leaves one long shard, as real glass does.
        if (ring > 1 && random() < 0.27) continue;
        if (outlines.length + rays.length - i >= MAX_SHARDS) continue;
        runRing(a, b);
      }
      const loop = [...ray.slice(inner, ring + 1), ...next.slice(inner, ring + 1).reverse()];
      outlines.push(loop.filter((p, k) => p !== loop[(k + 1) % loop.length]));
      inner = ring;
    }
  });

  // The rays themselves. Forked rays share their first nodes, so skip repeats.
  const reached = new Set<Node>();
  for (const ray of rays) {
    for (let ring = 1; ring < ray.length; ring++) {
      const from = ray[ring - 1]!;
      const to = ray[ring]!;
      if (reached.has(to)) continue;
      reached.add(to);
      // A crack stops for a moment at each knot, then jumps on.
      run(from, to, from.at + (to.at - from.at) * 0.22, to.at, 0.036 * wander * (random() - 0.5));
    }
  }

  const withBends = (outline: readonly Node[]) =>
    outline.flatMap((p, k) => {
      const bend = bends.get(p)?.get(outline[(k + 1) % outline.length]!);
      return bend ? [p, bend] : [p];
    });
  return { ends, outlines: outlines.map(withBends) };
}

/** `distance` is in pixels and `loose` in raw time here; `breakGlass` brings both to 0-1. */
function cutShard(corners: readonly Node[], ends: readonly Crack[], impact: Point, reach: number, random: () => number) {
  const { area, centre } = measure(corners);
  const size = Math.sqrt(area) / reach;
  const flaws = addFlaws(corners, centre, size, random);
  const tip = Math.min(1, 0.35 + 0.05 / size) * (0.45 + 0.55 * random());
  const way = random() * TURN;
  const edges = ends.filter((c) => corners.includes(c.from as Node) && corners.includes(c.to as Node));
  return {
    corners,
    centre,
    distance: between(impact, centre),
    lean: { x: Math.cos(way) * tip, y: Math.sin(way) * tip },
    loose: Math.max(...edges.map((c) => c.end)),
    flaws,
  };
}

function castRays(impact: Node, w: number, h: number, reach: number, wander: number, random: () => number): Ray[] {
  const corners = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const angleTo = (p: Point) => Math.atan2(p.y - impact.y, p.x - impact.x);

  /** Where a ray leaves the pane. The side's own coordinate is exact. */
  const rimAt = (angle: number): Point => {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const kx = dx === 0 ? Infinity : ((dx > 0 ? w : 0) - impact.x) / dx;
    const ky = dy === 0 ? Infinity : ((dy > 0 ? h : 0) - impact.y) / dy;
    return kx < ky ? { x: dx > 0 ? w : 0, y: impact.y + dy * kx } : { x: impact.x + dx * ky, y: dy > 0 ? h : 0 };
  };

  // One ray to each corner, and between corners as many as fit, unevenly.
  const aims: { angle: number; rim: Point }[] = [];
  corners.forEach((corner, i) => {
    const from = angleTo(corner);
    const gap = (angleTo(corners[(i + 1) % 4]!) - from + TURN) % TURN;
    const parts = Math.max(1, Math.round((gap / TURN) * RAYS));
    aims.push({ angle: from, rim: corner });
    for (let k = 1; k < parts; k++) {
      const angle = from + (gap * (k + 0.56 * (random() - 0.5))) / parts;
      aims.push({ angle, rim: rimAt(angle) });
    }
  });

  /** Nodes from `start` to the rim, close to the rings, wandering a little off the line. */
  const extend = (start: readonly Node[], rim: Point, sway: number): Ray => {
    const base = start[start.length - 1]!;
    const nodes = [...start];
    const speed = 0.6 + 0.75 * random();
    const length = between(base, rim);
    const inner = between(impact, base);
    const total = between(impact, rim);
    let at = base.at + (start.length > 1 ? 0.04 + 0.1 * random() : 0);
    for (let ring = start.length; ring <= RINGS.length + 1; ring++) {
      const before = nodes[nodes.length - 1]!;
      if (before.onRim) {
        nodes.push(before);
        continue;
      }
      const radius = ring > RINGS.length ? Infinity : RINGS[ring - 1]! * reach * (0.82 + 0.38 * random());
      const k = (radius - inner) / (total - inner);
      const onRim = k > 0.8;
      const p = onRim ? rim : along(base, rim, k);
      const off = onRim ? 0 : sway * wander * (random() * 2 - 1);
      const node = {
        x: p.x - ((rim.y - base.y) / length) * off * radius,
        y: p.y + ((rim.x - base.x) / length) * off * radius,
        onRim,
        at: 0,
      };
      if (onRim) Object.assign(node, rim);
      at += (0.02 + 0.62 * (between(before, node) / reach)) / speed;
      nodes.push({ ...node, at });
    }
    return nodes;
  };

  /** The angle from one ray to the next. */
  const gapAfter = (i: number) => (aims[(i + 1) % aims.length]!.angle - aims[i]!.angle + TURN) % TURN;
  // Close neighbours wander less, or they would cross.
  const rays = aims.map(({ rim }, i) => {
    const room = Math.min(gapAfter(i), gapAfter((i + aims.length - 1) % aims.length));
    return extend([impact], rim, Math.min(0.028, room * 0.08));
  });

  // Some rays split in two on the way out.
  return rays.flatMap((ray, i) => {
    const from = aims[i]!.angle;
    const gap = gapAfter(i);
    const ring = random() < 0.6 ? 2 : 3;
    const rim = rimAt(from + gap * (0.42 + 0.2 * random()));
    // A fork needs room: well before the edge, and between rays that part.
    const isTight = between(impact, ray[ring]!) > 0.6 * between(impact, rim) || gap < 0.36;
    if (ray[ring]!.onRim || isTight || random() < 0.4) return [ray];
    return [ray, extend(ray.slice(0, ring + 1), rim, 0.012)];
  });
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

/** Hairlines that leave a corner of the shard, bend once and stop inside it. */
function addFlaws(corners: readonly Node[], centre: Point, size: number, random: () => number): Crack[] {
  // The blow itself leaves a star of them.
  const blow = corners.findIndex((c) => c.at === 0);
  if (blow >= 0) {
    return [0, 0].map(() => {
      const aim = along(corners[(blow + 1) % corners.length]!, corners[(blow + corners.length - 1) % corners.length]!, 0.15 + 0.7 * random());
      const end = 0.02 + 0.1 * random();
      return { from: corners[blow]!, to: along(corners[blow]!, aim, 0.3 + 0.6 * random()), start: 0, end, fine: true };
    });
  }
  const wanted = size > 0.16 ? 2 : size < 0.03 || random() < 0.7 ? 1 : 0;
  const first = Math.floor(random() * corners.length);
  return Array.from({ length: wanted }).flatMap((_, i) => {
    const corner = corners[(first + i * 2) % corners.length]!;
    const beside = corners[(first + i * 2 + 1) % corners.length]!;
    // Halfway to a point between the centre and the next corner stays inside.
    const bend = along(corner, along(centre, beside, 0.35 * random()), 0.3 + 0.2 * random());
    const stop = along(bend, centre, 0.3 + 0.35 * random());
    const start = corner.at + 0.02 + 0.2 * random();
    const middle = start + 0.04 + 0.2 * size;
    return [
      { from: corner, to: bend, start, end: middle, fine: true },
      { from: bend, to: stop, start: middle, end: middle + 0.03 + 0.25 * size, fine: true },
    ];
  });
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

export const BREAK_SECONDS = 1.7;
/** The farthest shard holds on this long after the first one lets go. */
export const HOLD = 0.42;
const FADE_FROM = 1.15;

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
  const t = Math.max(0, seconds - shard.distance * HOLD);
  const { centre, lean } = shard;
  const { impact, height, width } = glass;
  const away = Math.max(1, between(impact, centre));
  // The blow throws the nearest shards hardest, small ones farther than large
  // ones, and the air soon stops that.
  const force = (0.05 + 0.13 * (1 - shard.distance)) * (0.35 + 1.5 * Math.hypot(lean.x, lean.y));
  const thrown = force * Math.min(width, height) * (1 - Math.exp(-3.2 * t));
  into.x = ((centre.x - impact.x) / away) * thrown;
  into.y = ((centre.y - impact.y) / away) * thrown + 0.84 * height * t * t;
  into.turn = lean.x * 1.1 * t;
  into.squash = Math.cos(Math.hypot(lean.x, lean.y) * 3.4 * t);
  into.alpha = Math.min(1, Math.max(0, (BREAK_SECONDS - seconds) / (BREAK_SECONDS - FADE_FROM)));
  return into;
}
