import { useEffect, useRef, useState } from 'react';

import { isReady, useGlobeStore } from '../store/useGlobeStore';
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
          <p role="status">{slow && !broken && 'The connection is slow. The map is still on its way.'}</p>
        </div>
      )}
    </div>
  );
}

function sizeOf(box: HTMLElement): Size {
  const maxRatio = window.matchMedia('(pointer: coarse)').matches ? MAX_RATIO_TOUCH : MAX_RATIO;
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

  const finish = () => {
    if (isOver) return;
    isOver = true;
    useGlobeStore.getState().setShattered(true);
    onGone();
  };
  const onNews = (news: News) => (news === 'gone' ? finish() : useGlobeStore.getState().setShattered(true));

  const giveUp = (error: unknown) => {
    console.error('The loading screen could not be drawn.', error);
    player?.stop();
    player = null;
    box.replaceChildren();
    if (watch.isHere()) finish();
  };

  const watch = watchLoad((signals) => {
    player?.tell(signals);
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

  const resize = new ResizeObserver(() => player?.resize(sizeOf(box)));
  resize.observe(box);
  return () => {
    isOver = true;
    window.clearTimeout(overdue);
    resize.disconnect();
    watch.stop();
    player?.stop();
    box.replaceChildren();
  };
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

/** Follows the load, has the planet made once everything is here, and waits for the page to be calm again. */
function watchLoad(onChange: (signals: Signals) => void) {
  let isHere = false;
  let raf = 0;

  const now = (): Signals => {
    const { loadProgress, loadError } = useGlobeStore.getState();
    return { progress: loadProgress, hasFailed: loadError !== null, isHere };
  };

  const waitForCalm = () => {
    let last = performance.now();
    let calm = 0;
    let waited = 0;
    const tick = (at: number) => {
      calm = (at - last) / 1000 < BUSY_FRAME ? calm + 1 : 0;
      last = at;
      waited++;
      if (calm < CALM_FRAMES && waited < PATIENCE) {
        raf = requestAnimationFrame(tick);
        return;
      }
      isHere = true;
      onChange(now());
    };
    raf = requestAnimationFrame(tick);
  };

  const check = () => {
    const store = useGlobeStore.getState();
    if (!isReady(store) || store.cracked) return;
    store.setCracked(true);
    waitForCalm();
  };

  const unsubscribe = useGlobeStore.subscribe((state, prev) => {
    if (state.loadProgress !== prev.loadProgress || state.loadError !== prev.loadError) onChange(now());
    check();
  });
  check();
  return {
    now,
    isHere: () => isHere,
    stop: () => {
      unsubscribe();
      cancelAnimationFrame(raf);
    },
  };
}
