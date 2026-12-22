import { useEffect, useRef, useState } from 'react';

import { useGlobeStore } from '../store/useGlobeStore';
import type { News, Player, Signals, Size } from './play';
import type { Order } from './worker';

/** After this long, someone who waits deserves a word about it. */
const SLOW_MS = 15_000;
/** Seconds. A longer frame means that the page is still busy with the planet. */
const BUSY_FRAME = 0.05;
/** The page is calm after this many good frames in a row. */
const CALM_FRAMES = 3;
/** Or after this many frames of any kind: some devices have no good ones. */
const PATIENCE = 12;
/** The graphics chip has this long to finish the planet. The glass stands still meanwhile, so that it breaks without a stutter. */
const MAKE_MS = 8000;
/** A phone that needs longer than this for the planet gets a lighter one while the pieces fall. */
const SLOW_PHONE_MS = 700;
/** The planet waits this long for the glass to stand still. */
const STILL_MS = 1000;
/** The glass has this long to break once the map is here. Then the first screen comes in without it. */
const OVERDUE_MS = 6000;
/** Canvas pixels for each CSS pixel. A phone gets fewer: it draws the planet as well. */
const MAX_RATIO = 2;
const MAX_RATIO_TOUCH = 1.5;

/**
 * The glass that a hammer breaks as the map arrives. The blows alone show how far it is;
 * the percentage is for screen readers only. "Try again" puts in a new pane.
 */
export function LoadingScreen() {
  const attempt = useGlobeStore((s) => s.loadAttempt);
  return <Pane key={attempt} isFirst={attempt === 0} />;
}

function Pane({ isFirst }: { isFirst: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const failed = useGlobeStore((s) => s.loadError !== null);
  const broken = useGlobeStore((s) => s.shattered);
  const percent = useGlobeStore((s) => Math.round(s.loadProgress * 100));
  const [gone, setGone] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => (box.current ? runPane(box.current, () => setGone(true)) : undefined), []);

  useEffect(() => {
    const timer = window.setTimeout(setSlow, SLOW_MS, true);
    return () => window.clearTimeout(timer);
  }, []);

  if (gone) return null;
  const state = failed ? 'loading--failed' : broken ? 'loading--broken' : isFirst ? 'loading--first' : '';
  return (
    <div className={`loading ${state}`}>
      <div ref={box} className="loading__glass" aria-hidden="true" />
      {!failed && (
        <div className="loading__tag" aria-hidden={broken}>
          <p role="progressbar" aria-label="Loading the map" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            Loading the map
          </p>
          <p role="status">{slow && !broken && 'This is taking longer than usual. The map is still on its way.'}</p>
        </div>
      )}
    </div>
  );
}

const isTouch = () => window.matchMedia('(pointer: coarse)').matches;

function sizeOf(box: HTMLElement): Size {
  const maxRatio = isTouch() ? MAX_RATIO_TOUCH : MAX_RATIO;
  return { width: box.clientWidth, height: box.clientHeight, ratio: Math.min(window.devicePixelRatio, maxRatio) };
}

/**
 * Puts one pane into `box` and tells it how the load is going, until its last piece has
 * fallen. Returns what stops it early.
 *
 * Nothing in here may keep a visitor out. Whatever goes wrong with the glass, the words
 * stay up until the map is here, and a plain cut follows.
 */
function runPane(box: HTMLElement, onGone: () => void): () => void {
  let player: Player | null = null;
  let isOver = false;
  let overdue = 0;

  const resize = new ResizeObserver(() => player?.resize(sizeOf(box)));

  /** Stops the worker and gives back the memory of its canvases: the page stays open for long after this. */
  const stop = () => {
    isOver = true;
    window.clearTimeout(overdue);
    resize.disconnect();
    watch.stop();
    player?.stop();
    player = null;
    box.replaceChildren();
  };
  const finish = () => {
    if (isOver) return;
    stop();
    useGlobeStore.getState().setShattered(true);
    useGlobeStore.getState().setGlassGone();
    onGone();
  };
  const onNews = (news: News) => {
    if (news === 'still') watch.makePlanet();
    else if (news === 'loose') useGlobeStore.getState().setShattered(true);
    else finish();
  };

  const giveUp = (error: unknown) => {
    if (isOver) return;
    console.error('The loading screen could not be drawn.', error);
    player?.stop();
    player = null;
    box.replaceChildren();
    if (watch.now().isBusy) watch.makePlanet();
    if (watch.now().isHere) finish();
  };

  const watch = watchLoad((signals) => {
    player?.tell(signals);
    if (signals.isBusy && !player) watch.makePlanet();
    if (!signals.isHere) return;
    if (!player) finish();
    else overdue = window.setTimeout(finish, OVERDUE_MS);
  });

  const { reducedMotion } = useGlobeStore.getState();
  startGlass(box, reducedMotion, onNews, giveUp)
    .then((started) => {
      if (isOver) return started.stop();
      player = started;
      player.tell(watch.now());
    })
    .catch(giveUp);

  resize.observe(box);
  return stop;
}

/** Starts the glass in a worker, or on the page where a worker cannot draw. */
async function startGlass(box: HTMLElement, isStill: boolean, onNews: (news: News) => void, onError: (error: unknown) => void): Promise<Player> {
  const canvas = document.createElement('canvas');
  box.replaceChildren(canvas);
  const size = sizeOf(box);
  if (!('transferControlToOffscreen' in canvas) || typeof Worker === 'undefined') {
    const { play } = await import('./play');
    return play(canvas, size, isStill, onNews);
  }

  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const send = (order: Order, transfer: Transferable[] = []) => worker.postMessage(order, transfer);
  worker.onmessage = ({ data }: MessageEvent<News>) => onNews(data);
  worker.onerror = (event) => onError(event.message);
  const surface = canvas.transferControlToOffscreen();
  send({ canvas: surface, size, isStill }, [surface]);
  return {
    tell: (signals) => send({ signals }),
    resize: (next) => send({ size: next }),
    stop: () => worker.terminate(),
  };
}

/** Follows the load. Once the map can open, it asks for a still moment, has the planet made in it, and waits for the page to be calm. */
function watchLoad(onChange: (signals: Signals) => void) {
  let isBusy = false;
  let isMaking = false;
  let isHere = false;
  let raf = 0;
  let timer = 0;

  const now = (): Signals => {
    const { loadProgress, loadError } = useGlobeStore.getState();
    return { progress: loadProgress, hasFailed: loadError !== null, isBusy, isHere };
  };

  const waitForCalm = () => {
    const from = performance.now();
    let last = from;
    let isMade = false;
    let calm = 0;
    let waited = 0;
    const tick = (at: number) => {
      const wasMade = isMade;
      isMade = useGlobeStore.getState().planetDrawn || at - from > MAKE_MS;
      if (isMade && !wasMade && at - from > SLOW_PHONE_MS && isTouch()) useGlobeStore.getState().setSlow();
      calm = isMade && (at - last) / 1000 < BUSY_FRAME ? calm + 1 : 0;
      last = at;
      if (isMade) waited++;
      if (calm < CALM_FRAMES && waited < PATIENCE) {
        raf = requestAnimationFrame(tick);
        return;
      }
      isBusy = false;
      isHere = true;
      onChange(now());
    };
    raf = requestAnimationFrame(tick);
  };

  const makePlanet = () => {
    if (isMaking) return;
    isMaking = true;
    window.clearTimeout(timer);
    useGlobeStore.getState().setCracked(true);
    waitForCalm();
  };

  const check = () => {
    if (!useGlobeStore.getState().canOpen || isBusy || isHere) return;
    isBusy = true;
    timer = window.setTimeout(makePlanet, STILL_MS);
    onChange(now());
  };

  const unsubscribe = useGlobeStore.subscribe((state, prev) => {
    if (state.loadProgress !== prev.loadProgress || state.loadError !== prev.loadError) onChange(now());
    check();
  });
  // The caller has to have this object before the first change.
  queueMicrotask(check);
  return {
    now,
    makePlanet,
    stop: () => {
      unsubscribe();
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
    },
  };
}
