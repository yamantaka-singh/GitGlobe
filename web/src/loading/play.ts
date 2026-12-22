import { BLOWS, breakGlass, type Glass, LOOSE_SECONDS } from './glass';
import { mayStrike, RAISED } from './hammer';
import { type Ctx, paintCracks, paintFall, paintWhole, prepareFall } from './paint';

/** What the glass has to know about the page. */
export interface Signals {
  /** How much of the map is here, 0 to 1. */
  progress: number;
  /** The page wants to make the planet, or is at it. Both need the graphics chip, so no blow falls now. */
  isBusy: boolean;
  /** The whole map is here, the planet is made, and the page is calm again. */
  isHere: boolean;
  /** The load has failed, so the pane stays as it is. */
  hasFailed: boolean;
}

/** The size of the pane in CSS pixels, and canvas pixels for each of them. */
export interface Size {
  width: number;
  height: number;
  ratio: number;
}

/** `still`: the page is busy and nothing on the glass moves. `loose`: the first piece falls, so the first screen may come in. `gone`: the last one has fallen. */
export type News = 'still' | 'loose' | 'gone';

export interface Player {
  tell: (signals: Partial<Signals>) => void;
  resize: (size: Size) => void;
  stop: () => void;
}

/** While something moves, a longer frame counts as this many seconds, or a blow would be over unseen. */
const MAX_STEP = 0.034;
const LAST = BLOWS - 1;

/**
 * Plays the four blows on a canvas. It runs in a worker where that is possible, so it
 * uses nothing of the page. It draws only while something moves.
 */
export function play(canvas: HTMLCanvasElement | OffscreenCanvas, first: Size, isStill: boolean, onNews: (news: News) => void): Player {
  const ctx = canvas.getContext('2d') as Ctx | null;
  if (!ctx) throw new Error('No canvas to draw the glass on');
  let signals: Signals = { progress: 0, isBusy: false, isHere: false, hasFailed: false };
  let hammer = RAISED;
  let isMoving = false;
  let isLoose = false;
  let hasSaidStill = false;
  let glass: Glass | null = null;
  let size: Size | null = null;
  let last: number | null = null;
  let raf = 0;

  /** False once nothing moves any more. */
  const draw = (): boolean => {
    const { blow, since } = hammer;
    if (!glass) return false;
    if (blow < 0) {
      paintWhole(ctx, glass);
      return false;
    }
    if (blow === LAST && since > LOOSE_SECONDS) return paintFall(ctx, glass, since);
    return paintCracks(ctx, glass, blow, since) || blow === LAST;
  };

  const resize = (next: Size) => {
    const { width, height, ratio } = next;
    // Pieces in the air keep their shape. The canvas stretches for that second.
    if (hammer.blow === LAST) return;
    // The page tells the size once more as soon as it watches it.
    if (size && size.width === width && size.height === height && size.ratio === ratio) return;
    size = next;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
    glass = breakGlass(width, height);
    draw();
  };

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const delta = (now - (last ?? now)) / 1000;
    last = now;
    hammer = { ...hammer, since: hammer.since + (isMoving ? Math.min(delta, MAX_STEP) : delta) };
    if (signals.isBusy && !isMoving && !hasSaidStill) {
      hasSaidStill = true;
      onNews('still');
      // The one moment in which it can take its time.
      if (glass) prepareFall(ctx, glass);
    }
    if (!signals.hasFailed && !signals.isBusy && mayStrike(hammer, signals.progress, signals.isHere, isStill)) {
      // Without motion a crack is just there.
      hammer = { blow: hammer.blow + 1, since: isStill ? Infinity : 0 };
      isMoving = true;
    }
    if (isMoving) isMoving = draw();
    if (hammer.blow !== LAST) return;
    if (!isLoose && (!isMoving || hammer.since >= LOOSE_SECONDS)) {
      isLoose = true;
      onNews('loose');
    }
    if (isMoving) return;
    cancelAnimationFrame(raf);
    onNews('gone');
  };

  resize(first);
  raf = requestAnimationFrame(tick);
  return {
    tell: (change) => (signals = { ...signals, ...change }),
    resize,
    stop: () => {
      cancelAnimationFrame(raf);
      canvas.width = 0; // phones hold on to the memory of a canvas for a while
    },
  };
}
