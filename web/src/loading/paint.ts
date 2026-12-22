import { GLOBE, SPACE } from '../globe/palette';
import { type Crack, type Glass, HOLD, type Point, type Pose, type Shard, shardPose } from './glass';

/**
 * Draws the glass of `glass.ts` on a transparent canvas over the planet. Both
 * painters clear the pane first and expect a context scaled to CSS pixels.
 *
 * What makes it read as glass: every crack shows the thickness of the pane, as a
 * band toward the middle of the view, with one lit edge and one dark one. Each
 * piece tips a little as it comes free, so it catches the light differently.
 */

/** Light on glass: a cold white, so the embers stay the only warm thing. */
const LIGHT = '#dce9e4';
/** Unit vector toward the light, above the top left corner. */
const SUN = { x: -0.55, y: -0.835 };
/** How far the back of the pane is shifted toward the middle of the view. */
const DEPTH = 0.016;
/** Progress over which a new piece starts to catch the light. */
const SETTLE = 0.07;
/** Progress a crack takes to cool once it has stopped. */
const COOL = 0.09;
/** Length of the glow behind a running tip, in pixels. */
const TAIL = 34;
/** Thickness of a loose piece seen from the side, in pixels. */
const SLAB = 5;
/** Seconds over which fire runs along the sides of a piece as it lets go. */
const FLARE = 0.32;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Lines are thinner on a small pane, or they would crowd it. */
const lineScale = ({ width, height }: Glass) => Math.min(1, Math.max(0.65, Math.min(width, height) / 700));

/** A line where glass ends: a crack, or one side of a shard. */
interface Side {
  a: Point;
  b: Point;
  /** The same line on the back of the pane. */
  backA: Point;
  backB: Point;
  /** Unit normal: toward the light for a crack, outward for a side of a shard. */
  nx: number;
  ny: number;
  /** 0 to 1: how squarely it faces the light. */
  glint: number;
  width: number;
}

interface Piece {
  shard: Shard;
  sides: readonly (Side & { lit: boolean; thick: boolean; onRim: boolean })[];
  flaws: readonly Side[];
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
  film: CanvasGradient;
  seams: readonly { crack: Crack; side: Side }[];
  /** Farthest first, so the pieces that fall first pass in front. */
  pieces: readonly Piece[];
}

/** Worked out once for each pane, so a frame only draws. */
const looks = new WeakMap<Glass, Look>();
const pose: Pose = { x: 0, y: 0, turn: 0, squash: 1, alpha: 1 };

function lookOf(ctx: CanvasRenderingContext2D, glass: Glass): Look {
  const known = looks.get(glass);
  if (known) return known;
  const look = {
    film: filmOf(ctx, glass),
    seams: glass.cracks.map((crack) => ({ crack, side: seamOf(crack, glass) })),
    pieces: [...glass.shards].sort((a, b) => b.distance - a.distance).map((shard) => pieceOf(ctx, shard, glass)),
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

function sideOf(a: Point, b: Point, glass: Glass): Side {
  const { width, height, impact } = glass;
  const back = (p: Point) => ({ x: p.x + (width / 2 - p.x) * DEPTH, y: p.y + (height / 2 - p.y) * DEPTH });
  const length = Math.max(1e-6, Math.hypot(b.x - a.x, b.y - a.y));
  const nx = (b.y - a.y) / length;
  const ny = (a.x - b.x) / length;
  const far = Math.hypot((a.x + b.x) / 2 - impact.x, (a.y + b.y) / 2 - impact.y) / Math.max(width, height);
  return { a, b, backA: back(a), backB: back(b), nx, ny, glint: (nx * SUN.x + ny * SUN.y) ** 2, width: (1.7 - Math.min(0.9, 1.5 * far)) * lineScale(glass) };
}

function seamOf(crack: Crack, glass: Glass): Side {
  const side = sideOf(crack.from, crack.to, glass);
  const toLight = side.nx * SUN.x + side.ny * SUN.y < 0 ? -1 : 1;
  return { ...side, nx: side.nx * toLight, ny: side.ny * toLight, width: crack.fine ? 0.6 : side.width };
}

function pieceOf(ctx: CanvasRenderingContext2D, shard: Shard, glass: Glass): Piece {
  const { corners, centre, lean } = shard;
  const { width, height } = glass;
  const isRim = (a: Point, b: Point) =>
    (a.x === b.x && (a.x === 0 || a.x === width)) || (a.y === b.y && (a.y === 0 || a.y === height));
  const toward = lean.x * SUN.x + lean.y * SUN.y;
  // Shade runs across the piece along the light.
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
  return {
    shard,
    sides: corners.map((a, i) => {
      const b = corners[(i + 1) % corners.length]!;
      const side = sideOf(a, b, glass);
      return {
        ...side,
        lit: side.nx * SUN.x + side.ny * SUN.y > 0,
        thick: side.nx * ((a.x + b.x) / 2 - width / 2) + side.ny * ((a.y + b.y) / 2 - height / 2) > 0,
        onRim: isRim(a, b),
      };
    }),
    flaws: shard.flaws.map((c) => seamOf(c, glass)),
    facet,
    facetAlpha: toward > 0 ? 0.07 + 0.36 * toward : 0.75 * -toward,
    axis: Math.atan2(lean.y, lean.x),
    flash: 0.5 + 0.45 * Math.abs(lean.x),
    radius: Math.max(...corners.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y))),
  };
}

function trace(ctx: CanvasRenderingContext2D, corners: readonly Point[]) {
  ctx.beginPath();
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i]!;
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

/** The thickness of the glass along the first `k` of a side. */
function fillThickness(ctx: CanvasRenderingContext2D, s: Side, k: number) {
  ctx.beginPath();
  ctx.moveTo(s.a.x, s.a.y);
  ctx.lineTo(s.a.x + (s.b.x - s.a.x) * k, s.a.y + (s.b.y - s.a.y) * k);
  ctx.lineTo(s.backA.x + (s.backB.x - s.backA.x) * k, s.backA.y + (s.backB.y - s.backA.y) * k);
  ctx.lineTo(s.backA.x, s.backA.y);
  ctx.fill();
}

/** The part of a side from `j` to `k`, moved `off` pixels along its normal. */
function strokeSide(ctx: CanvasRenderingContext2D, s: Side, j: number, k: number, off: number) {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const ox = s.a.x + s.nx * off;
  const oy = s.a.y + s.ny * off;
  ctx.beginPath();
  ctx.moveTo(ox + dx * j, oy + dy * j);
  ctx.lineTo(ox + dx * k, oy + dy * k);
  ctx.stroke();
}

const thicknessAlpha = (s: Side) => 0.05 + 0.13 * s.glint;
const litAlpha = (s: Side) => 0.18 + 0.72 * s.glint;
const DARK_ALPHA = 0.75;

/** How far a crack has run. It leaps off and slows to a stop. */
const runOf = (c: Crack, shown: number) => 1 - (1 - clamp((shown - c.start) / (c.end - c.start))) ** 2;

/** The pane while the map loads, at `shown` of 1. */
export function paintCracks(ctx: CanvasRenderingContext2D, glass: Glass, shown: number): void {
  const { film, seams, pieces } = lookOf(ctx, glass);
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, glass.width, glass.height);
  ctx.fillStyle = film;
  ctx.fillRect(0, 0, glass.width, glass.height);
  if (!(shown > 0)) return;

  for (const { shard, facet, facetAlpha } of pieces) {
    const free = clamp((shown - shard.loose) / SETTLE + 1);
    if (free === 0) continue;
    ctx.globalAlpha = facetAlpha * free;
    ctx.fillStyle = facet;
    trace(ctx, shard.corners);
    ctx.fill();
  }

  ctx.lineCap = 'round';
  ctx.fillStyle = LIGHT;
  for (const { crack, side } of seams) {
    if (crack.fine || crack.start >= shown) continue;
    ctx.globalAlpha = thicknessAlpha(side);
    fillThickness(ctx, side, runOf(crack, shown));
  }
  ctx.strokeStyle = SPACE;
  ctx.globalAlpha = DARK_ALPHA;
  for (const { crack, side } of seams) {
    if (crack.fine || crack.start >= shown) continue;
    ctx.lineWidth = side.width;
    strokeSide(ctx, side, 0, runOf(crack, shown), 0.7);
  }
  ctx.strokeStyle = LIGHT;
  for (const { crack, side } of seams) {
    if (crack.start >= shown) continue;
    ctx.globalAlpha = litAlpha(side) * (crack.fine ? 0.5 : 1);
    ctx.lineWidth = side.width;
    strokeSide(ctx, side, 0, runOf(crack, shown), -0.5);
  }

  // Everything is cold by the time the pane is whole, so the break starts clean.
  const fire = clamp((1 - shown) / 0.02);
  if (fire > 0) paintTips(ctx, seams, shown, fire, lineScale(glass));
  ctx.globalAlpha = 1;
}

function paintTips(ctx: CanvasRenderingContext2D, seams: Look['seams'], shown: number, fire: number, scale: number) {
  for (const { crack, side } of seams) {
    const heat = clamp(1 - (shown - crack.end) / COOL) * fire * (crack.fine ? 0.45 : 1);
    if (crack.start >= shown || heat === 0) continue;
    const tip = runOf(crack, shown);
    const tail = TAIL / Math.max(TAIL, Math.hypot(side.b.x - side.a.x, side.b.y - side.a.y));
    // The whole crack glows and cools behind the tip.
    ctx.strokeStyle = GLOBE.ember;
    ctx.globalAlpha = 0.5 * heat;
    ctx.lineWidth = side.width;
    strokeSide(ctx, side, 0, tip, 0);
    if (!crack.fine) {
      ctx.globalAlpha = 0.12 * heat;
      ctx.lineWidth = 8 * scale;
      strokeSide(ctx, side, Math.max(0, tip - tail), tip, 0);
    }
    ctx.globalAlpha = 0.4 * heat;
    ctx.lineWidth = 2.8 * scale;
    strokeSide(ctx, side, Math.max(0, tip - tail * 0.7), tip, 0);
    ctx.strokeStyle = GLOBE.heat;
    ctx.globalAlpha = heat;
    ctx.lineWidth = 1.3 * scale;
    strokeSide(ctx, side, Math.max(0, tip - tail * 0.3), tip, 0);
  }
}

/** The pane falling apart, `seconds` after the break. False once every piece is gone, which can be before `BREAK_SECONDS`. */
export function paintShards(ctx: CanvasRenderingContext2D, glass: Glass, seconds: number): boolean {
  const { film, pieces } = lookOf(ctx, glass);
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, glass.width, glass.height);
  ctx.lineCap = 'round';
  let left = false;
  for (const piece of pieces) {
    shardPose(piece.shard, glass, seconds, pose);
    const hasFallen = piece.shard.centre.y + pose.y - piece.radius - SLAB > glass.height;
    if (pose.alpha === 0 || hasFallen) continue;
    left = true;
    ctx.save();
    paintPiece(ctx, piece, film, seconds);
    ctx.restore();
  }
  return left;
}

/** Draws one piece at `pose`. */
function paintPiece(ctx: CanvasRenderingContext2D, piece: Piece, film: CanvasGradient, seconds: number) {
  const { shard, axis } = piece;
  const { centre, corners } = shard;
  const { squash, alpha } = pose;
  const side = Math.sqrt(1 - squash * squash);

  const narrow = () => {
    ctx.rotate(axis);
    ctx.scale(squash, 1);
    ctx.rotate(-axis);
    ctx.translate(-centre.x, -centre.y);
    trace(ctx, corners);
  };

  ctx.translate(centre.x + pose.x, centre.y + pose.y);
  ctx.rotate(pose.turn);
  if (side > 0) {
    // The back of the piece shows past its front as it tips.
    ctx.save();
    ctx.translate(Math.cos(axis) * SLAB * side, Math.sin(axis) * SLAB * side);
    narrow();
    ctx.fillStyle = LIGHT;
    ctx.globalAlpha = 0.34 * side * alpha;
    ctx.fill();
    ctx.restore();
  }
  narrow();
  ctx.fillStyle = film;
  ctx.globalAlpha = alpha;
  ctx.fill();
  ctx.fillStyle = piece.facet;
  ctx.globalAlpha = piece.facetAlpha * alpha;
  ctx.fill();
  const flash = clamp(1 - Math.abs(squash - piece.flash) / 0.12) * clamp(side * 4);
  if (flash > 0) {
    ctx.fillStyle = LIGHT;
    ctx.globalAlpha = 0.5 * flash * alpha;
    ctx.fill();
  }
  paintSides(ctx, piece, alpha, clamp(seconds * 6));
  const loose = seconds - shard.distance * HOLD;
  const flare = clamp(seconds * 12) * clamp(1 + loose / 0.08) * clamp(1 - loose / FLARE) ** 2;
  if (flare > 0) paintFlare(ctx, piece, flare * alpha);
}

/** The planet's fire caught in the fresh edges. */
function paintFlare(ctx: CanvasRenderingContext2D, { sides }: Piece, flare: number) {
  ctx.strokeStyle = GLOBE.ember;
  for (const s of sides) {
    if (s.onRim) continue;
    ctx.globalAlpha = 0.1 * flare;
    ctx.lineWidth = 6;
    strokeSide(ctx, s, 0, 1, 0);
    ctx.globalAlpha = (0.2 + 0.42 * s.glint) * flare;
    ctx.lineWidth = 1.1;
    strokeSide(ctx, s, 0, 1, 0);
  }
}

function paintSides(ctx: CanvasRenderingContext2D, { sides, flaws }: Piece, alpha: number, rim: number) {
  ctx.fillStyle = LIGHT;
  for (const s of sides) {
    const shown = alpha * (s.onRim ? rim : 1);
    if (s.thick && !s.onRim) {
      ctx.globalAlpha = thicknessAlpha(s) * shown;
      fillThickness(ctx, s, 1);
    }
    ctx.strokeStyle = s.lit ? LIGHT : SPACE;
    ctx.globalAlpha = (s.lit ? litAlpha(s) : DARK_ALPHA) * shown;
    ctx.lineWidth = s.width;
    strokeSide(ctx, s, 0, 1, s.lit ? -0.5 : -0.7);
  }
  ctx.strokeStyle = LIGHT;
  for (const s of flaws) {
    ctx.globalAlpha = litAlpha(s) * 0.5 * alpha;
    ctx.lineWidth = s.width;
    strokeSide(ctx, s, 0, 1, -0.5);
  }
}
