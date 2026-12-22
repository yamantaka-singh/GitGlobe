import { useEffect, useRef, useState } from 'react';

import { isReady, useGlobeStore } from '../store/useGlobeStore';
import { breakGlass, easeShown, type Glass, UNCRACKED } from './glass';
import { paintCracks, paintShards } from './paint';

/** After this long, someone who waits deserves a word about it. */
const SLOW_MS = 15_000;
/** Seconds. A longer frame means that the page is still busy with the planet. */
const BUSY_FRAME = 0.05;
/** The cracked pane lets go after this many calm frames in a row. */
const CALM_FRAMES = 3;
/** Or after this many frames of any kind: some devices have no calm ones. */
const PATIENCE = 12;
/** Seconds from the start of the break until pieces come loose and gaps open. */
const LOOSE_SECONDS = 0.4;
/** A longer frame counts as this many seconds, or the break would be over unseen. */
const MAX_BREAK_STEP = 0.05;
/** Canvas pixels for each CSS pixel. A phone gets fewer: it draws the planet as well. */
const MAX_RATIO = 2;
const MAX_RATIO_TOUCH = 1.5;

/**
 * The glass that cracks as the map arrives. The cracks alone show how far it is;
 * the percentage is for screen readers only. "Try again" puts in a new pane.
 */
export function LoadingScreen() {
  const attempt = useGlobeStore((s) => s.loadAttempt);
  return <Pane key={attempt} isFirst={attempt === 0} />;
}

function Pane({ isFirst }: { isFirst: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const failed = useGlobeStore((s) => s.loadError !== null);
  const broken = useGlobeStore((s) => s.shattered);
  const [percent, setPercent] = useState(0);
  const [gone, setGone] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(
    () => (canvas.current ? runPane(canvas.current, setPercent, () => setGone(true)) : undefined),
    [],
  );

  useEffect(() => {
    const timer = window.setTimeout(setSlow, SLOW_MS, true);
    return () => window.clearTimeout(timer);
  }, []);

  if (gone) return null;
  const state = failed ? 'loading--failed' : broken ? 'loading--broken' : isFirst ? 'loading--first' : '';
  return (
    <div className={`loading ${state}`}>
      <canvas ref={canvas} aria-hidden="true" />
      {!failed && (
        <div className="loading__tag" aria-hidden={broken}>
          <p role="progressbar" aria-label="Loading the map" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            Loading the map
          </p>
          <p role="status">{slow && !broken && 'The connection is slow. The map is still on its way.'}</p>
        </div>
      )}
    </div>
  );
}

/**
 * Draws one pane until its last piece has fallen. Returns what stops it early.
 *
 * Nothing in here may keep a visitor out: without a canvas to draw on, or after an
 * error, the words stay up until the map is here, and a plain cut follows.
 */
function runPane(canvas: HTMLCanvasElement, onPercent: (percent: number) => void, onGone: () => void): () => void {
  const seed = Math.floor(Math.random() * 2 ** 31);
  const maxRatio = window.matchMedia('(pointer: coarse)').matches ? MAX_RATIO_TOUCH : MAX_RATIO;
  let pace = UNCRACKED;
  /** Seconds since the break began, or null while the pane holds. */
  let broken: number | null = null;
  /** Frames since the pane was cracked all through, and calm ones in a row. */
  let waited = 0;
  let calm = 0;
  let ctx: CanvasRenderingContext2D | null = null;
  let glass: Glass | null = null;
  let last = performance.now();
  let raf = 0;

  try {
    ctx = canvas.getContext('2d');
  } catch {
    // Some privacy tools throw here. Same as no canvas.
  }

  const giveUp = (error: unknown) => {
    console.error('The loading screen could not be drawn.', error);
    ctx = null;
    canvas.width = 0;
  };

  /** False once there is nothing left to see. */
  const draw = (): boolean => {
    if (!ctx || !glass) return broken === null;
    try {
      if (broken !== null) return paintShards(ctx, glass, broken);
      paintCracks(ctx, glass, pace.shown);
      return true;
    } catch (error) {
      giveUp(error);
      return broken === null;
    }
  };

  const fit = () => {
    // Pieces in the air keep their shape. The canvas stretches for that second.
    if (!ctx || broken !== null) return;
    try {
      const { clientWidth, clientHeight } = canvas;
      const ratio = Math.min(window.devicePixelRatio, maxRatio);
      canvas.width = Math.round(clientWidth * ratio);
      canvas.height = Math.round(clientHeight * ratio);
      ctx.scale(ratio, ratio);
      glass = breakGlass(clientWidth, clientHeight, seed);
    } catch (error) {
      giveUp(error);
    }
    draw();
  };

  /** Moves the cracks on. True once the pane may let go. */
  const spread = (delta: number, isStill: boolean): boolean => {
    const store = useGlobeStore.getState();
    const ready = isReady(store);
    const target = ready ? 1 : store.loadProgress;
    const before = pace.shown;
    pace = isStill ? { ...pace, shown: Math.max(before, target) } : easeShown(pace, target, delta);
    if (pace.shown !== before) {
      onPercent(Math.round(pace.shown * 100));
      draw();
    }
    if (!ready || pace.shown < 1) return false;
    if (!store.cracked) {
      // The planet is made now, while nothing on the glass moves.
      store.setCracked(true);
      return false;
    }
    waited++;
    calm = delta < BUSY_FRAME ? calm + 1 : 0;
    return calm >= CALM_FRAMES || waited >= PATIENCE;
  };

  const tick = (now: number) => {
    const { loadError, reducedMotion, shattered, setShattered } = useGlobeStore.getState();
    const delta = (now - last) / 1000;
    last = now;
    if (broken !== null) broken += Math.min(delta, MAX_BREAK_STEP);
    else if (loadError === null && spread(delta, reducedMotion || !ctx)) broken = 0;

    if (broken !== null) {
      // Without motion or a picture there is nothing to wait for.
      const isOver = reducedMotion || !draw();
      if (!shattered && (isOver || broken >= LOOSE_SECONDS)) setShattered(true);
      if (isOver) {
        onGone();
        return;
      }
    }
    raf = requestAnimationFrame(tick);
  };

  const resize = new ResizeObserver(fit);
  resize.observe(canvas);
  raf = requestAnimationFrame(tick);
  return () => {
    resize.disconnect();
    cancelAnimationFrame(raf);
    canvas.width = 0; // phones hold on to the memory of a canvas for a while
  };
}
