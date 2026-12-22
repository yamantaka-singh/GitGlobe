import { SPACE } from '../globe/palette';
import { pack } from './atlas';
import {
  BLOWS,
  CHIP_SECONDS,
  CRACK_SECONDS,
  type Crumb,
  type Edge,
  type Glass,
  type Hit,
  LOOSE_SECONDS,
  type Point,
  type Pose,
  type Shard,
  shardPose,
} from './glass';

/**
 * Draws the glass of `glass.ts` on a transparent canvas over the planet, and expects a
 * context scaled to CSS pixels.
 *
 * What makes it read as glass: a crack is a gap you can see through, with one bright
 * edge, one dark edge, and beside it the thickness of the pane, which catches the light
 * here and there. Where the hammer hit, the glass is crushed white.
 */

/** Light on glass: a cold white, so the embers stay the only warm thing. */
const LIGHT = '#e6f1ec';
/** The cut side of a pane is green. */
const CUT_SIDE = '#b9d6ca';
/** Unit vector toward the light, above the top left corner. */
const SUN = { x: -0.55, y: -0.835 };
/** Thickness of a loose piece seen from the side, in pixels. */
const SLAB = 5;
/** Lines are drawn in this many strengths of light, each in one go. */
const TONES = 4;
const TONE_ALPHA = [0.26, 0.46, 0.72, 1];
const TONE_WIDTH = [0.6, 0.8, 1.05, 1.5];
/** How the pane jumps when it is hit, in pixels, at even steps of this many seconds. */
const JOLT = [0, 5, -3, 1.5, 0];
const JOLT_STEP = 0.033;
/** Pieces smaller than this are drawn in one stroke as they fall, in pixels. */
const SMALL = 9;
/** Room around a piece on the sheet for the lines on its border, in pixels. */
const MARGIN = 3;
/** Width of the sheet, in canvas pixels. */
const SHEET_WIDTH = 2048;
/** A pane with more canvas pixels than this gets no sheet. It would take too much memory, and such a screen has a computer behind it. */
const MOST_PIXELS = 3_500_000;

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** An edge, ready to be drawn. */
interface Line {
  edge: Edge;
  a: Point;
  b: Point;
  /** Unit vector across it, toward the light. */
  nx: number;
  ny: number;
  /** Half its width at each end. */
  gapA: number;
  gapB: number;
  /** How far the cut side of the glass shows at each end. */
  sideA: number;
  sideB: number;
  tone: number;
}

interface Piece {
  shard: Shard;
  /** The lines round it, and whether it lies on their bright side. */
  sides: readonly { line: Line; isLit: boolean }[];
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
  /** The lines of each blow. */
  lines: readonly (readonly Line[])[];
  /** The pane as the blows before the present one left it, so a blow draws only its own cracks. */
  settled: Ctx;
  blows: number;
  /** Every piece as it lies in the pane, painted once, and `backs` pixels further down its back. */
  sheet: { canvas: Ctx['canvas']; prints: ReadonlyMap<Piece, Print>; backs: number } | null;
}

/** Where a piece is on the sheet, in canvas pixels, and where that belongs in the pane, in CSS pixels. */
interface Print {
  x: number;
  y: number;
  width: number;
  height: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Worked out once for each pane. */
const looks = new WeakMap<Glass, Look>();
const pose: Pose = { x: 0, y: 0, turn: 0, squash: 1, scale: 1, alpha: 1 };

function lookOf(ctx: Ctx, glass: Glass): Look {
  const known = looks.get(glass);
  if (known) return known;
  // Lines are thinner on a small pane, or they would crowd it.
  const scale = Math.min(1.15, Math.max(0.72, Math.min(glass.width, glass.height) / 760));
  const all = glass.edges.map((edge) => lineOf(edge, glass, scale));
  const keyOf = (a: number, b: number) => (a < b ? a * glass.nodes.length + b : b * glass.nodes.length + a);
  const lineAt = new Map(all.map((line) => [keyOf(line.edge.from, line.edge.to), line]));
  const pieces = [...glass.shards].sort((a, b) => b.order - a.order).map((shard) => {
    const sides = shard.ring.flatMap((n, i) => {
      const line = lineAt.get(keyOf(n, shard.ring[(i + 1) % shard.ring.length]!));
      if (!line) return [];
      const p = shard.corners[i]!;
      const q = shard.corners[(i + 1) % shard.corners.length]!;
      // The inside of a piece is on the left of its border, seen with y pointing down.
      return [{ line, isLit: -(q.y - p.y) * line.nx + (q.x - p.x) * line.ny > 0 }];
    });
    return pieceOf(ctx, shard, sides);
  });
  const { width, height } = ctx.canvas;
  const settled = canvasOf(width, height);
  settled.scale(width / glass.width, height / glass.height);
  const look: Look = {
    glass,
    scale,
    film: filmOf(ctx, glass),
    pieces,
    lines: Array.from({ length: BLOWS }, (_, blow) => all.filter((l) => l.edge.blow === blow)),
    settled,
    blows: 0,
    sheet: null,
  };
  start(settled, glass);
  settled.fillStyle = look.film;
  settled.fillRect(0, 0, glass.width, glass.height);
  looks.set(glass, look);
  return look;
}

function canvasOf(width: number, height: number): Ctx {
  const canvas =
    typeof OffscreenCanvas === 'undefined'
      ? Object.assign(document.createElement('canvas'), { width, height })
      : new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d') as Ctx | null;
  if (!ctx) throw new Error('No second canvas for the glass');
  return ctx;
}

/** Dark glass with a wide, faint reflection across it. */
function filmOf(ctx: Ctx, { width, height }: Glass) {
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

function lineOf(edge: Edge, { nodes }: Glass, scale: number): Line {
  const a = nodes[edge.from]!;
  const b = nodes[edge.to]!;
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const toward = Math.sign((b.y - a.y) * SUN.x - (b.x - a.x) * SUN.y) || 1;
  const nx = (toward * (b.y - a.y)) / length;
  const ny = (-toward * (b.x - a.x)) / length;
  const facing = nx * SUN.x + ny * SUN.y;
  const force = (edge.force + edge.forceTo) / 2;
  const gapOf = (f: number) => scale * (0.3 + 0.95 * f * f);
  // The cut side shows best where the crack is wide open, and only where it is turned to the light.
  const sideOf = (f: number, share: number) => scale * (0.4 + 8 * f * edge.glint ** 1.6 * share);
  // It runs out toward one end.
  const lean = (edge.glint * 97) % 1;
  const bright = 0.5 * force + 0.28 * facing + 0.45 * (edge.glint - 0.35);
  return {
    edge,
    a,
    b,
    nx,
    ny,
    gapA: gapOf(edge.force),
    gapB: gapOf(edge.forceTo),
    sideA: sideOf(edge.force, lean < 0.5 ? 1 : 0.1),
    sideB: sideOf(edge.forceTo, lean < 0.5 ? 0.1 : 1),
    tone: Math.min(TONES - 1, Math.floor(clamp(bright) * TONES)),
  };
}

function pieceOf(ctx: Ctx, shard: Shard, sides: Piece['sides']): Piece {
  const { corners, centre, lean, crushed } = shard;
  const toward = lean.x * SUN.x + lean.y * SUN.y;
  return {
    shard,
    sides,
    facet: facetOf(ctx, shard, toward),
    // Near a blow the glass is full of cracks too fine to draw, which makes it milky.
    facetAlpha: (toward > 0 ? 0.05 + 0.32 * toward : 0.6 * -toward) * (1 - 0.3 * crushed) + 0.1 * crushed ** 2,
    axis: Math.atan2(lean.y, lean.x),
    flash: 0.5 + 0.45 * Math.abs(lean.x),
    radius: Math.max(...corners.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y))),
  };
}

/** The light on a tipped piece. It runs across the piece, away from the sun. */
function facetOf(ctx: Ctx, { corners, centre, lean }: Shard, toward: number) {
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

// ------------------------------------------------------------------- drawing

function start(ctx: Ctx, { width, height }: Glass) {
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function trace(ctx: Ctx, corners: readonly Point[], x = 0, y = 0) {
  corners.forEach((p, i) => (i === 0 ? ctx.moveTo(x + p.x, y + p.y) : ctx.lineTo(x + p.x, y + p.y)));
  ctx.closePath();
}

/** Adds a band beside a line to the path, from `inA` to `outA` pixels toward the light at its first end. */
function addBand(ctx: Ctx, { a, b, nx, ny }: Line, k: number, inA: number, outA: number, inB: number, outB: number) {
  // A running crack is a point at its tip.
  const taper = k < 1 ? 0 : 1;
  const x = a.x + (b.x - a.x) * k;
  const y = a.y + (b.y - a.y) * k;
  ctx.moveTo(a.x + nx * inA, a.y + ny * inA);
  ctx.lineTo(x + nx * inB * taper, y + ny * inB * taper);
  ctx.lineTo(x + nx * outB * taper, y + ny * outB * taper);
  ctx.lineTo(a.x + nx * outA, a.y + ny * outA);
  ctx.closePath();
}

/** Adds the edge of a crack to the path: `way` is 1 for the side toward the light, -1 for the other. */
function addEdge(ctx: Ctx, { a, b, nx, ny, gapA, gapB }: Line, k: number, way: number) {
  const open = k < 1 ? 0 : gapB * way;
  ctx.moveTo(a.x + nx * gapA * way, a.y + ny * gapA * way);
  ctx.lineTo(a.x + (b.x - a.x) * k + nx * open, a.y + (b.y - a.y) * k + ny * open);
}

const runOf = ({ edge }: Line, seconds: number) => clamp((seconds - edge.start) / (edge.end - edge.start));

/** The bright side of cracks: the thickness of the glass, and the edge in front of it. */
function paintLit(ctx: Ctx, lines: readonly Line[], seconds: number, scale: number, alpha: number) {
  ctx.fillStyle = CUT_SIDE;
  ctx.strokeStyle = LIGHT;
  for (let tone = 0; tone < TONES; tone++) {
    const own = lines.filter((l) => l.tone === tone && runOf(l, seconds) > 0);
    if (own.length === 0) continue;
    ctx.beginPath();
    for (const l of own) addBand(ctx, l, runOf(l, seconds), l.gapA, l.gapA + l.sideA, l.gapB, l.gapB + l.sideB);
    ctx.globalAlpha = (0.1 + 0.42 * TONE_ALPHA[tone]!) * alpha;
    ctx.fill();
    ctx.beginPath();
    for (const l of own) addEdge(ctx, l, runOf(l, seconds), 1);
    ctx.globalAlpha = TONE_ALPHA[tone]! * alpha;
    ctx.lineWidth = TONE_WIDTH[tone]! * scale;
    ctx.stroke();
  }
}

function paintShade(ctx: Ctx, lines: readonly Line[], seconds: number, scale: number, alpha: number) {
  ctx.beginPath();
  for (const l of lines) if (runOf(l, seconds) > 0) addEdge(ctx, l, runOf(l, seconds), -1);
  ctx.strokeStyle = SPACE;
  ctx.globalAlpha = 0.75 * alpha;
  ctx.lineWidth = scale;
  ctx.stroke();
}

/** Adds what one blow does to the pane, `seconds` after it. */
function paintBlow(ctx: Ctx, look: Look, blow: number, seconds: number) {
  const { glass, scale } = look;
  const lines = look.lines[blow]!;
  for (const { shard, facet, facetAlpha } of look.pieces) {
    const free = shard.blow === blow ? clamp((seconds - shard.cutAt) / 0.05) : 0;
    if (free === 0) continue;
    ctx.globalAlpha = facetAlpha * free;
    ctx.fillStyle = facet;
    ctx.beginPath();
    trace(ctx, shard.corners);
    ctx.fill();
  }
  // Small batches: one path with every crack in it takes ten times as long.
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < lines.length; i += 24) {
    ctx.beginPath();
    for (const l of lines.slice(i, i + 24)) {
      const k = runOf(l, seconds);
      if (k > 0) addBand(ctx, l, k, -l.gapA, l.gapA, -l.gapB, l.gapB);
    }
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  paintShade(ctx, lines, seconds, scale, 1);
  paintHairs(ctx, look, blow, seconds);
  paintLit(ctx, lines, seconds, scale, 1);
  paintCrumbs(ctx, glass.hits[blow]!, clamp(seconds / 0.03));
  ctx.globalAlpha = 1;
}

/** Fine cracks get finer toward their end, so each step is a line of its own. */
function paintHairs(ctx: Ctx, { glass, scale }: Look, blow: number, seconds: number) {
  ctx.strokeStyle = LIGHT;
  for (const { points, start: begins, end, force, blow: own } of glass.hairs) {
    if (own !== blow) continue;
    const shown = clamp((seconds - begins) / (end - begins)) * (points.length - 1);
    for (let i = 0; i < shown; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const k = Math.min(1, shown - i);
      const left = 1 - i / (points.length - 1);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
      ctx.globalAlpha = (0.12 + 0.88 * left) * force * 1.5;
      ctx.lineWidth = (0.4 + 0.6 * left) * scale;
      ctx.stroke();
    }
  }
}

/** The crushed glass where the hammer hit. */
function paintCrumbs(ctx: Ctx, { x, y, crumbs }: Hit, alpha: number) {
  ctx.fillStyle = LIGHT;
  for (const { at, corners, light } of crumbs) paintCrumb(ctx, { at, corners, light: light * alpha }, x, y);
}

function paintCrumb(ctx: Ctx, { at, corners, light }: Crumb, x: number, y: number) {
  ctx.globalAlpha = clamp(light);
  ctx.beginPath();
  trace(ctx, corners, x + at.x, y + at.y);
  ctx.fill();
}

/** The grains that a blow knocks out. They fly up and fall. */
function paintChips(ctx: Ctx, { height, hits }: Glass, blow: number, seconds: number) {
  const { x, y, chips } = hits[blow]!;
  const left = clamp((CHIP_SECONDS - seconds) / (0.4 * CHIP_SECONDS));
  if (left === 0) return;
  ctx.fillStyle = LIGHT;
  for (const { corners, light, speed, spin } of chips) {
    // The air holds them back.
    const gone = (1 - Math.exp(-3 * seconds)) / 3;
    const turn = spin * seconds;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const at = { x: speed.x * gone, y: speed.y * gone + 0.9 * height * seconds * seconds };
    const turned = corners.map((p) => ({ x: (p.x * cos - p.y * sin) * Math.cos(turn * 0.7), y: p.x * sin + p.y * cos }));
    paintCrumb(ctx, { at, corners: turned, light: light * left }, x, y);
  }
  ctx.globalAlpha = 1;
}

function joltAt(seconds: number) {
  const step = seconds / JOLT_STEP;
  const i = Math.floor(step);
  if (i >= JOLT.length - 1) return 0;
  return JOLT[i]! + (JOLT[i + 1]! - JOLT[i]!) * (step - i);
}

/** The pane before the first blow. */
export function paintWhole(ctx: Ctx, glass: Glass): void {
  start(ctx, glass);
  ctx.fillStyle = lookOf(ctx, glass).film;
  ctx.fillRect(0, 0, glass.width, glass.height);
}

/**
 * The pane `seconds` after a blow, with all that the blows before it did. False once
 * nothing moves any more, so there is nothing to draw until the next one.
 */
export function paintCracks(ctx: Ctx, glass: Glass, blow: number, seconds: number): boolean {
  const look = lookOf(ctx, glass);
  for (; look.blows < blow; look.blows++) paintBlow(look.settled, look, look.blows, Infinity);
  start(ctx, glass);
  const jump = joltAt(seconds) * (blow === BLOWS - 1 ? 1.8 : 1);
  ctx.save();
  ctx.translate(0.6 * jump, jump);
  ctx.drawImage(look.settled.canvas, 0, 0, glass.width, glass.height);
  paintBlow(ctx, look, blow, seconds);
  ctx.restore();
  paintChips(ctx, glass, blow, seconds);
  return seconds < Math.max(CHIP_SECONDS, CRACK_SECONDS[blow]!);
}

/** The fall, `seconds` after the last blow. False once every piece is gone, which can be before `BREAK_SECONDS`. */
export function paintFall(ctx: Ctx, glass: Glass, seconds: number): boolean {
  const look = lookOf(ctx, glass);
  start(ctx, glass);
  let isLeft = false;
  for (const piece of look.pieces) {
    shardPose(piece.shard, glass, seconds, pose);
    const hasFallen = piece.shard.centre.y + pose.y - piece.radius - SLAB > glass.height;
    if (pose.alpha === 0 || hasFallen) continue;
    isLeft = true;
    ctx.save();
    paintPiece(ctx, look, piece);
    ctx.restore();
  }
  const hold = clamp((LOOSE_SECONDS + 0.12 - seconds) / 0.12);
  if (hold > 0) for (const hit of glass.hits) paintCrumbs(ctx, hit, hold);
  paintChips(ctx, glass, BLOWS - 1, seconds);
  return isLeft;
}

/**
 * Paints every piece once, on a sheet, so that the fall only has to move pictures.
 *
 * A piece takes about nine strokes and fills, and there are over 300. A computer does that
 * for every frame; a phone manages some fourteen frames a second. This takes as long as one
 * such frame, so call it while nothing moves. Without it the fall looks the same.
 */
export function prepareFall(ctx: Ctx, glass: Glass): void {
  const look = lookOf(ctx, glass);
  if (look.sheet || ctx.canvas.width * ctx.canvas.height > MOST_PIXELS) return;
  const ratio = ctx.canvas.width / glass.width;
  const boxes = look.pieces.map(({ shard: { corners } }) => {
    // On whole canvas pixels, or a piece that has not moved yet would be blurred.
    const left = Math.floor((Math.min(...corners.map((p) => p.x)) - MARGIN) * ratio);
    const top = Math.floor((Math.min(...corners.map((p) => p.y)) - MARGIN) * ratio);
    const right = Math.ceil((Math.max(...corners.map((p) => p.x)) + MARGIN) * ratio);
    const bottom = Math.ceil((Math.max(...corners.map((p) => p.y)) + MARGIN) * ratio);
    return { left, top, width: right - left, height: bottom - top };
  });
  const { width, height, places } = pack(boxes, SHEET_WIDTH);
  const sheet = canvasOf(width, 2 * height);
  sheet.lineCap = 'round';
  sheet.lineJoin = 'round';
  const prints = new Map<Piece, Print>();
  look.pieces.forEach((piece, i) => {
    const box = boxes[i]!;
    const { x, y } = places[i]!;
    sheet.save();
    sheet.beginPath();
    sheet.rect(x, y, box.width, box.height);
    sheet.clip();
    sheet.setTransform(ratio, 0, 0, ratio, x - box.left, y - box.top);
    sheet.beginPath();
    trace(sheet, piece.shard.corners);
    paintFront(sheet, look, piece, 1);
    paintSides(sheet, look, piece, 1);
    sheet.restore();
    sheet.save();
    sheet.setTransform(ratio, 0, 0, ratio, x - box.left, height + y - box.top);
    sheet.beginPath();
    trace(sheet, piece.shard.corners);
    sheet.fillStyle = CUT_SIDE;
    sheet.fill();
    sheet.restore();
    prints.set(piece, {
      x,
      y,
      width: box.width,
      height: box.height,
      left: box.left / ratio,
      top: box.top / ratio,
      right: (box.left + box.width) / ratio,
      bottom: (box.top + box.height) / ratio,
    });
  });
  look.sheet = { canvas: sheet.canvas, prints, backs: height };
}

/** Fills the outline that has just been traced with the glass and the light on it. */
function paintFront(ctx: Ctx, look: Look, piece: Piece, alpha: number) {
  ctx.fillStyle = look.film;
  ctx.globalAlpha = alpha;
  ctx.fill();
  ctx.fillStyle = piece.facet;
  ctx.globalAlpha = piece.facetAlpha * alpha;
  ctx.fill();
}

/** The lines round a piece. */
function paintSides(ctx: Ctx, look: Look, { sides, radius }: Piece, alpha: number) {
  if (radius >= SMALL) paintShade(ctx, sides.filter((s) => !s.isLit).map((s) => s.line), Infinity, look.scale, alpha);
  paintLit(ctx, sides.filter((s) => s.isLit).map((s) => s.line), Infinity, look.scale, alpha);
}

/** Draws one piece at `pose`. */
function paintPiece(ctx: Ctx, look: Look, piece: Piece) {
  const { centre } = piece.shard;
  const { squash, alpha, scale } = pose;
  const tipped = Math.sqrt(1 - squash * squash);
  ctx.translate(centre.x + pose.x, centre.y + pose.y);
  ctx.rotate(pose.turn);
  ctx.scale(scale, scale);
  const { sheet } = look;
  const print = sheet?.prints.get(piece);
  if (tipped > 0 && piece.radius >= SMALL) {
    // The back of the piece shows past its front as it tips.
    ctx.save();
    ctx.translate(Math.cos(piece.axis) * SLAB * tipped, Math.sin(piece.axis) * SLAB * tipped);
    ctx.globalAlpha = 0.34 * tipped * alpha;
    if (sheet && print) {
      turnTo(ctx, piece, squash);
      stamp(ctx, sheet.canvas, print, sheet.backs);
    } else {
      narrow(ctx, piece, squash);
      ctx.fillStyle = CUT_SIDE;
      ctx.fill();
    }
    ctx.restore();
  }
  const flash = clamp(1 - Math.abs(squash - piece.flash) / 0.12) * clamp(tipped * 4);
  if (sheet && print) {
    turnTo(ctx, piece, squash);
    ctx.globalAlpha = alpha;
    stamp(ctx, sheet.canvas, print, 0);
    if (flash === 0) return;
    ctx.beginPath();
    trace(ctx, piece.shard.corners);
    paintFlash(ctx, flash * alpha);
    return;
  }
  narrow(ctx, piece, squash);
  paintFront(ctx, look, piece, alpha);
  if (flash > 0) paintFlash(ctx, flash * alpha);
  paintSides(ctx, look, piece, alpha);
}

/** Puts a piece where it was in the pane, from `down` pixels further down the sheet. */
function stamp(ctx: Ctx, canvas: Ctx['canvas'], { x, y, width, height, left, top, right, bottom }: Print, down: number) {
  ctx.drawImage(canvas, x, y + down, width, height, left, top, right - left, bottom - top);
}

function paintFlash(ctx: Ctx, light: number) {
  ctx.fillStyle = LIGHT;
  ctx.globalAlpha = 0.45 * light;
  ctx.fill();
}

/** Turns the context to a piece that has tipped. */
function turnTo(ctx: Ctx, { shard, axis }: Piece, squash: number) {
  ctx.rotate(axis);
  ctx.scale(squash, 1);
  ctx.rotate(-axis);
  ctx.translate(-shard.centre.x, -shard.centre.y);
}

/** Turns the context to a piece that has tipped, and traces its outline. */
function narrow(ctx: Ctx, piece: Piece, squash: number) {
  turnTo(ctx, piece, squash);
  ctx.beginPath();
  trace(ctx, piece.shard.corners);
}
