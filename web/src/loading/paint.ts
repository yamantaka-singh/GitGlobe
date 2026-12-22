import { GLOBE, SPACE } from '../globe/palette';
import {
  type Crack,
  gapAt,
  type Glass,
  LOOSE_SECONDS,
  type Point,
  type Pose,
  rushOf,
  type Shard,
  shardPose,
  tipOf,
} from './glass';

/**
 * Draws the glass of `glass.ts` on a transparent canvas over the planet. Both
 * painters clear the pane first and expect a context scaled to CSS pixels.
 *
 * What makes it read as glass: a crack is a gap you can see through, with the
 * thickness of the pane on both sides of it, one lit and one dark. Each piece
 * tips a little as it is cut free, so it catches the light differently.
 */

/** Light on glass: a cold white, so the embers stay the only warm thing. */
const LIGHT = '#dce9e4';
/** Unit vector toward the light, above the top left corner. */
const SUN = { x: -0.55, y: -0.835 };
/** Half the gap that opens along every crack once the pane has given way, in pixels. */
const LAST_GAP = 1.1;
/** Seconds that gap takes to open. */
const OPENING = 0.16;
/** How far the cut side of the glass reaches into a piece, in gaps. */
const WALL = 1.7;
/** Length of the glow behind a running tip, in pixels. */
const TAIL = 46;
/** Thickness of a loose piece seen from the side, in pixels. */
const SLAB = 5;
/** Lines are drawn in this many strengths of light, each in one go. */
const TONES = 3;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Lines are thinner on a small pane, or they would crowd it. */
const lineScale = ({ width, height }: Glass) => Math.min(1, Math.max(0.65, Math.min(width, height) / 700));

/** A corner of a piece. It backs away from the crack as the gap there opens. */
interface Corner {
  node: number;
  /** Move for each pixel of gap: along the first cracks only, and along all of them. */
  first: Point;
  all: Point;
  /** Where the front edge is now, and the far edge of the cut side. */
  x: number;
  y: number;
  wallX: number;
  wallY: number;
}

/** One side of a piece, along a crack. */
interface Side {
  /** In the direction in which the crack runs. */
  from: Corner;
  to: Corner;
  /** True if that is also the way round the piece. */
  isAhead: boolean;
  /** Place in `Glass.joins`, or -1 on the edge of the pane. */
  join: number;
  isLit: boolean;
  /** 0 to `TONES` - 1: how squarely it faces the light. */
  tone: number;
}

interface Piece {
  shard: Shard;
  corners: readonly Corner[];
  sides: readonly Side[];
  facet: CanvasGradient;
  facetAlpha: number;
  /** Direction in which it narrows as it tumbles. */
  axis: number;
  /** The width at which it flashes in the light. */
  flash: number;
  /** From its centre to its farthest corner. */
  radius: number;
}

interface Look {
  glass: Glass;
  scale: number;
  film: CanvasGradient;
  /** Last to fall first, so the pieces that fall first pass in front. */
  pieces: readonly Piece[];
  /** The place in `Glass.joins` of each step of each first crack. */
  steps: readonly { crack: Crack; joins: readonly number[] }[];
  /** Now: half the gap at each node, from the first cracks and from the break. */
  firstGap: Float64Array;
  lastGap: Float64Array;
  /** Now: how much of each join has cracked, 0 to 1. */
  run: Float64Array;
}

/** Worked out once for each pane, so a frame only draws. */
const looks = new WeakMap<Glass, Look>();
const pose: Pose = { x: 0, y: 0, turn: 0, squash: 1, alpha: 1 };

const joinKey = (a: number, b: number) => (a < b ? `${a} ${b}` : `${b} ${a}`);

function lookOf(ctx: CanvasRenderingContext2D, glass: Glass): Look {
  const known = looks.get(glass);
  if (known) return known;
  const places = new Map(glass.joins.map((j, i) => [joinKey(j.from, j.to), i]));
  const borders = bordersOf(glass);
  const slants = slantsOf(glass, places);
  const pieces = [...glass.shards]
    .sort((a, b) => b.order - a.order)
    .map((shard) => pieceOf(ctx, shard, glass, places, borders, slants));
  const look = {
    glass,
    scale: lineScale(glass),
    film: filmOf(ctx, glass),
    pieces,
    steps: glass.cracks.map((crack) => ({
      crack,
      joins: crack.path.slice(1).map((n, i) => places.get(joinKey(crack.path[i]!, n))!),
    })),
    firstGap: new Float64Array(glass.nodes.length),
    lastGap: new Float64Array(glass.nodes.length),
    run: new Float64Array(glass.joins.length),
  };
  looks.set(glass, look);
  return look;
}

/** Dark glass with a wide, faint reflection across it. */
function filmOf(ctx: CanvasRenderingContext2D, { width, height }: Glass) {
  const film = ctx.createLinearGradient(0, 0, width * 0.62 + height * 0.2, height * 0.62 + width * 0.2);
  film.addColorStop(0, 'rgb(96 116 109 / 0.3)');
  film.addColorStop(0.2, 'rgb(30 39 36 / 0.36)');
  film.addColorStop(0.34, 'rgb(13 18 17 / 0.42)');
  film.addColorStop(0.35, 'rgb(74 92 86 / 0.27)');
  film.addColorStop(0.52, 'rgb(40 52 48 / 0.32)');
  film.addColorStop(0.53, 'rgb(12 17 16 / 0.42)');
  film.addColorStop(1, 'rgb(7 10 9 / 0.5)');
  return film;
}

const isRim = ({ width, height }: Glass, a: Point, b: Point) =>
  (a.x === b.x && (a.x === 0 || a.x === width)) || (a.y === b.y && (a.y === 0 || a.y === height));

/** A line that leaves a node. The edge of the pane never opens. */
interface Border {
  angle: number;
  opens: number;
}

/** For each node, the first cracks and the edges of the pane that leave it. */
function bordersOf(glass: Glass): readonly Border[][] {
  const borders: Border[][] = glass.nodes.map(() => []);
  const add = (a: number, b: number, opens: number) => {
    const p = glass.nodes[a]!;
    const q = glass.nodes[b]!;
    borders[a]!.push({ angle: Math.atan2(q.y - p.y, q.x - p.x), opens });
    borders[b]!.push({ angle: Math.atan2(p.y - q.y, p.x - q.x), opens });
  };
  for (const { from, to, isEarly } of glass.joins) if (isEarly) add(from, to, 1);
  for (const { ring, corners } of glass.shards) {
    ring.forEach((n, i) => {
      const next = (i + 1) % ring.length;
      if (isRim(glass, corners[i]!, corners[next]!)) add(n, ring[next]!, 0);
    });
  }
  return borders;
}

/** How squarely the line from `a` to `b` faces the light, -1 to 1, on its left side. */
const facingOf = (a: Point, b: Point) => ((b.y - a.y) * SUN.x - (b.x - a.x) * SUN.y) / Math.hypot(b.x - a.x, b.y - a.y);

/** For each join of a first crack, how the whole crack faces the light. One side of it stays lit through every bend. */
function slantsOf(glass: Glass, places: ReadonlyMap<string, number>) {
  const slants = new Map<number, number>();
  for (const { path } of glass.cracks) {
    const whole = facingOf(glass.nodes[path[0]!]!, glass.nodes[path[path.length - 1]!]!);
    path.slice(1).forEach((n, i) => slants.set(places.get(joinKey(path[i]!, n))!, whole));
  }
  return slants;
}

/** How a corner moves for each pixel its two borders open. It lies between them, turning from `low` to `high`. */
function moveOf(low: Border, high: Border): Point {
  const a = { x: -Math.sin(low.angle), y: Math.cos(low.angle) };
  const b = { x: Math.sin(high.angle), y: -Math.cos(high.angle) };
  const cross = a.x * b.y - a.y * b.x;
  const move =
    Math.abs(cross) < 0.2
      ? { x: (a.x * low.opens + b.x * high.opens) / 2, y: (a.y * low.opens + b.y * high.opens) / 2 }
      : { x: (low.opens * b.y - high.opens * a.y) / cross, y: (high.opens * a.x - low.opens * b.x) / cross };
  const length = Math.hypot(move.x, move.y);
  return length > 2 ? { x: (move.x / length) * 2, y: (move.y / length) * 2 } : move;
}

/** The turn from one angle to another, 0 up to a whole turn. */
const turnTo = (from: number, to: number) => (((to - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

function pieceOf(
  ctx: CanvasRenderingContext2D,
  shard: Shard,
  glass: Glass,
  places: ReadonlyMap<string, number>,
  borders: readonly Border[][],
  slants: ReadonlyMap<number, number>,
): Piece {
  const { ring, corners: points, centre, lean } = shard;
  const n = ring.length;
  const corners = points.map((p, i) => {
    const next = points[(i + 1) % n]!;
    const before = points[(i + n - 1) % n]!;
    const low = { angle: Math.atan2(next.y - p.y, next.x - p.x), opens: isRim(glass, p, next) ? 0 : 1 };
    const high = { angle: Math.atan2(before.y - p.y, before.x - p.x), opens: isRim(glass, before, p) ? 0 : 1 };
    const around = borders[ring[i]!]!;
    const firstLow = around.reduce<Border | null>(
      (best, b) => (!best || turnTo(b.angle, low.angle + 1e-9) < turnTo(best.angle, low.angle + 1e-9) ? b : best),
      null,
    );
    const firstHigh = around.reduce<Border | null>(
      (best, b) => (!best || turnTo(high.angle - 1e-9, b.angle) < turnTo(high.angle - 1e-9, best.angle) ? b : best),
      null,
    );
    return {
      node: ring[i]!,
      first: firstLow && firstHigh ? moveOf(firstLow, firstHigh) : { x: 0, y: 0 },
      all: moveOf(low, high),
      x: p.x,
      y: p.y,
      wallX: p.x,
      wallY: p.y,
    };
  });
  const sides = points.map((p, i) => {
    const q = points[(i + 1) % n]!;
    const facing = facingOf(p, q);
    const join = places.get(joinKey(ring[i]!, ring[(i + 1) % n]!)) ?? -1;
    const isAhead = join < 0 || glass.joins[join]!.from === ring[i]!;
    const [from, to] = isAhead ? [corners[i]!, corners[(i + 1) % n]!] : [corners[(i + 1) % n]!, corners[i]!];
    const slant = slants.get(join);
    const isLit = slant === undefined ? facing > 0 : slant > 0 === isAhead;
    return { from, to, isAhead, join, isLit, tone: Math.min(TONES - 1, Math.floor(Math.abs(facing) * TONES)) };
  });
  const toward = lean.x * SUN.x + lean.y * SUN.y;
  return {
    shard,
    corners,
    sides,
    facet: facetOf(ctx, shard, toward),
    facetAlpha: toward > 0 ? 0.06 + 0.36 * toward : 0.7 * -toward,
    axis: Math.atan2(lean.y, lean.x),
    flash: 0.5 + 0.45 * Math.abs(lean.x),
    radius: Math.max(...points.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y))),
  };
}

/** The light on a tipped piece. It runs across the piece, away from the sun. */
function facetOf(ctx: CanvasRenderingContext2D, { corners, centre, lean }: Shard, toward: number) {
  const reach = Math.max(...corners.map((p) => Math.abs((p.x - centre.x) * SUN.x + (p.y - centre.y) * SUN.y)));
  const facet = ctx.createLinearGradient(
    centre.x + SUN.x * reach,
    centre.y + SUN.y * reach,
    centre.x - SUN.x * reach,
    centre.y - SUN.y * reach,
  );
  if (toward > 0) {
    // Each piece holds its own bit of the reflection, with a clean edge.
    const cut = 0.3 + 0.4 * Math.abs(lean.x);
    facet.addColorStop(0, 'rgb(212 230 223 / 0.75)');
    facet.addColorStop(cut, 'rgb(176 198 190 / 1)');
    facet.addColorStop(cut + 0.015, 'rgb(150 174 165 / 0.38)');
    facet.addColorStop(1, 'rgb(150 174 165 / 0.12)');
  } else {
    facet.addColorStop(0, 'rgb(5 7 6 / 0.4)');
    facet.addColorStop(1, 'rgb(5 7 6 / 1)');
  }
  return facet;
}

// ------------------------------------------------------- how far it has cracked

/** Opens the first cracks as far as they are at `shown` of 1. */
function openFirst({ glass, steps, firstGap, run }: Look, shown: number) {
  firstGap.fill(0);
  run.fill(0);
  for (const { crack, joins } of steps) {
    const { path, reach } = crack;
    const tip = tipOf(glass, crack, shown);
    for (let i = 0; i < path.length; i++) {
      const at = reach[i]!;
      if (at >= tip) break;
      firstGap[path[i]!] = Math.max(firstGap[path[i]!]!, gapAt(crack, at, tip));
      if (i < joins.length) run[joins[i]!] = Math.min(1, (tip - at) / (reach[i + 1]! - at));
    }
  }
}

/** Opens the others as far as they are `seconds` into the break. */
function openRest({ glass, scale, lastGap, run }: Look, seconds: number) {
  lastGap.fill(0);
  glass.joins.forEach((join, i) => {
    if (!join.isEarly) run[i] = clamp((seconds - join.start) / (join.end - join.start));
    lastGap[join.from] = Math.max(lastGap[join.from]!, LAST_GAP * scale * clamp((seconds - join.start) / OPENING));
    lastGap[join.to] = Math.max(lastGap[join.to]!, LAST_GAP * scale * clamp((seconds - join.end) / OPENING));
  });
}

/** Moves every corner to where the gaps leave it. */
function placeCorners({ glass, pieces, firstGap, lastGap }: Look) {
  for (const { corners } of pieces) {
    for (const corner of corners) {
      const p = glass.nodes[corner.node]!;
      const first = firstGap[corner.node]!;
      const last = lastGap[corner.node]!;
      const dx = corner.first.x * first + corner.all.x * last;
      const dy = corner.first.y * first + corner.all.y * last;
      corner.x = p.x + dx;
      corner.y = p.y + dy;
      corner.wallX = corner.x + dx * WALL;
      corner.wallY = corner.y + dy * WALL;
    }
  }
}

// ------------------------------------------------------------------- drawing

function trace(ctx: CanvasRenderingContext2D, corners: readonly Corner[]) {
  ctx.beginPath();
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i]!;
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

const GAP = 0;
const CUT_SIDE = 1;
const LINE = 2;

/** Adds one side to the path, as far as it has cracked: the open gap, the cut side of the glass, or the edge itself. */
function addSide(ctx: CanvasRenderingContext2D, { nodes }: Glass, s: Side, k: number, part: number) {
  const { from, to } = s;
  const a = nodes[from.node]!;
  const b = nodes[to.node]!;
  // The tip is a point: both sides of the crack meet there.
  const isWhole = k >= 1;
  const tipX = a.x + (b.x - a.x) * k;
  const tipY = a.y + (b.y - a.y) * k;
  const toX = isWhole ? to.x : tipX;
  const toY = isWhole ? to.y : tipY;
  if (part === LINE) {
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(toX, toY);
    return;
  }
  const farX = part === GAP ? a.x : from.wallX;
  const farY = part === GAP ? a.y : from.wallY;
  const farToX = part === GAP || !isWhole ? tipX : to.wallX;
  const farToY = part === GAP || !isWhole ? tipY : to.wallY;
  // All the same way round, or two that overlap would cancel out.
  if (s.isAhead === (part === GAP)) {
    ctx.moveTo(farX, farY);
    ctx.lineTo(farToX, farToY);
    ctx.lineTo(toX, toY);
    ctx.lineTo(from.x, from.y);
  } else {
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(toX, toY);
    ctx.lineTo(farToX, farToY);
    ctx.lineTo(farX, farY);
  }
  ctx.closePath();
}

/**
 * The cut sides and the edges of the cracks: lit where they face the light, dark
 * where they do not. A free piece shows its edge along the frame as well.
 */
function paintEdges(ctx: CanvasRenderingContext2D, look: Look, sides: readonly Side[], alpha: number, isFree: boolean) {
  const { glass, run, scale } = look;
  for (let pass = 0; pass < 2; pass++) {
    const isLit = pass === 1;
    ctx.beginPath();
    for (const s of sides) if (s.join >= 0 && s.isLit === isLit && run[s.join]! > 0) addSide(ctx, glass, s, run[s.join]!, CUT_SIDE);
    ctx.fillStyle = isLit ? LIGHT : SPACE;
    ctx.globalAlpha = (isLit ? 0.2 : 0.5) * alpha;
    ctx.fill();
    ctx.strokeStyle = isLit ? LIGHT : SPACE;
    for (let tone = 0; tone < TONES; tone++) {
      ctx.beginPath();
      for (const s of sides) {
        const k = s.join < 0 ? Number(isFree) : run[s.join]!;
        if (s.isLit === isLit && s.tone === tone && k > 0) addSide(ctx, glass, s, k, LINE);
      }
      ctx.globalAlpha = (isLit ? 0.28 + (0.6 * tone) / (TONES - 1) : 0.8) * alpha;
      ctx.lineWidth = (isLit ? 0.9 + (0.4 * tone) / (TONES - 1) : 1) * scale;
      ctx.stroke();
    }
  }
}

/** The pane in one piece, with its cracks cut clear. */
function paintPane(ctx: CanvasRenderingContext2D, look: Look, seconds: number) {
  const { glass, pieces, run } = look;
  ctx.fillStyle = look.film;
  ctx.fillRect(0, 0, glass.width, glass.height);
  for (const { shard, facet, facetAlpha, corners } of pieces) {
    const free = facetOpacity(shard, seconds);
    if (free === 0) continue;
    ctx.globalAlpha = facetAlpha * free;
    ctx.fillStyle = facet;
    trace(ctx, corners);
    ctx.fill();
  }
  // Piece by piece: one path with every crack in it takes ten times as long.
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-out';
  for (const { sides } of pieces) {
    ctx.beginPath();
    for (const s of sides) if (s.join >= 0 && run[s.join]! > 0) addSide(ctx, glass, s, run[s.join]!, GAP);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  for (const { sides } of pieces) paintEdges(ctx, look, sides, 1, false);
}

/** A piece starts to catch the light on its own as the last crack round it closes. */
const facetOpacity = (shard: Shard, seconds: number) => clamp((seconds - shard.cutAt + 0.1) / 0.16) * clamp(seconds / 0.1);

function start(ctx: CanvasRenderingContext2D, { width, height }: Glass) {
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

/** The pane while the map loads, at `shown` of 1. */
export function paintCracks(ctx: CanvasRenderingContext2D, glass: Glass, shown: number): void {
  const look = lookOf(ctx, glass);
  start(ctx, glass);
  if (!(shown > 0)) {
    ctx.fillStyle = look.film;
    ctx.fillRect(0, 0, glass.width, glass.height);
    return;
  }
  openFirst(look, shown);
  look.lastGap.fill(0);
  placeCorners(look);
  paintPane(ctx, look, 0);
  for (const { crack } of look.steps) {
    const heat = rushOf(glass, crack, shown);
    if (heat > 0) paintTip(ctx, look, crack, tipOf(glass, crack, shown), heat * (crack.isFork ? 0.7 : 1));
  }
  ctx.globalAlpha = 1;
}

/** Fire at the tip of a running crack: a small hot core and a wider, faint glow. */
function paintTip(ctx: CanvasRenderingContext2D, look: Look, crack: Crack, tip: number, heat: number) {
  const tail = Math.min(TAIL * look.scale, tip);
  ctx.strokeStyle = GLOBE.ember;
  strokeAlong(ctx, look.glass, crack, tip - tail, tip, 7 * look.scale, 0.12 * heat);
  strokeAlong(ctx, look.glass, crack, tip - tail * 0.6, tip, 2.8 * look.scale, 0.42 * heat);
  ctx.strokeStyle = GLOBE.heat;
  strokeAlong(ctx, look.glass, crack, tip - tail * 0.28, tip, 1.4 * look.scale, heat);
}

/** The part of a crack from `begin` to `end` pixels along it. */
function strokeAlong(
  ctx: CanvasRenderingContext2D,
  { nodes }: Glass,
  { path, reach }: Crack,
  begin: number,
  end: number,
  width: number,
  alpha: number,
) {
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.beginPath();
  let isDrawing = false;
  for (let i = 0; i < path.length - 1 && reach[i]! < end; i++) {
    if (reach[i + 1]! <= begin) continue;
    const a = nodes[path[i]!]!;
    const b = nodes[path[i + 1]!]!;
    const length = reach[i + 1]! - reach[i]!;
    const j = clamp((begin - reach[i]!) / length);
    const k = clamp((end - reach[i]!) / length);
    if (!isDrawing) ctx.moveTo(a.x + (b.x - a.x) * j, a.y + (b.y - a.y) * j);
    ctx.lineTo(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
    isDrawing = true;
  }
  ctx.stroke();
}

/**
 * The break, `seconds` after it starts. Until `LOOSE_SECONDS` the other cracks race
 * across the pane. Then the pieces fall. False once every piece is gone, which can
 * be before `BREAK_SECONDS`.
 */
export function paintShards(ctx: CanvasRenderingContext2D, glass: Glass, seconds: number): boolean {
  const look = lookOf(ctx, glass);
  start(ctx, glass);
  openFirst(look, 1);
  openRest(look, seconds);
  placeCorners(look);
  if (seconds <= LOOSE_SECONDS) {
    paintPane(ctx, look, seconds);
    ctx.globalAlpha = 1;
    return true;
  }
  let isLeft = false;
  for (const piece of look.pieces) {
    shardPose(piece.shard, glass, seconds, pose);
    const hasFallen = piece.shard.centre.y + pose.y - piece.radius - SLAB > glass.height;
    if (pose.alpha === 0 || hasFallen) continue;
    isLeft = true;
    ctx.save();
    paintPiece(ctx, look, piece, seconds);
    ctx.restore();
  }
  return isLeft;
}

/** Draws one piece at `pose`. */
function paintPiece(ctx: CanvasRenderingContext2D, look: Look, piece: Piece, seconds: number) {
  const { centre } = piece.shard;
  const { squash, alpha } = pose;
  const tipped = Math.sqrt(1 - squash * squash);
  ctx.translate(centre.x + pose.x, centre.y + pose.y);
  ctx.rotate(pose.turn);
  if (tipped > 0) {
    // The back of the piece shows past its front as it tips.
    ctx.save();
    ctx.translate(Math.cos(piece.axis) * SLAB * tipped, Math.sin(piece.axis) * SLAB * tipped);
    narrow(ctx, piece, squash);
    ctx.fillStyle = LIGHT;
    ctx.globalAlpha = 0.34 * tipped * alpha;
    ctx.fill();
    ctx.restore();
  }
  narrow(ctx, piece, squash);
  ctx.fillStyle = look.film;
  ctx.globalAlpha = alpha;
  ctx.fill();
  ctx.fillStyle = piece.facet;
  ctx.globalAlpha = piece.facetAlpha * facetOpacity(piece.shard, seconds) * alpha;
  ctx.fill();
  const flash = clamp(1 - Math.abs(squash - piece.flash) / 0.12) * clamp(tipped * 4);
  if (flash > 0) {
    ctx.fillStyle = LIGHT;
    ctx.globalAlpha = 0.45 * flash * alpha;
    ctx.fill();
  }
  paintEdges(ctx, look, piece.sides, alpha, pose.y > 0);
}

/** Turns the context to a piece that has tipped, and traces its outline. */
function narrow(ctx: CanvasRenderingContext2D, { shard, axis, corners }: Piece, squash: number) {
  ctx.rotate(axis);
  ctx.scale(squash, 1);
  ctx.rotate(-axis);
  ctx.translate(-shard.centre.x, -shard.centre.y);
  trace(ctx, corners);
}
