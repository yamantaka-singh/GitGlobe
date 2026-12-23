import { useGlobeStore } from '../store/useGlobeStore';

/** Seconds. A longer frame means that the page is still busy with the planet. */
const BUSY_FRAME = 0.05;
/** The page is calm after this many good frames in a row. */
const CALM_FRAMES = 3;
/** Or after this many frames of any kind: some devices have no good ones. */
const PATIENCE = 12;
/** The graphics chip has this long to finish the planet. */
const MAKE_MS = 8000;
/** A phone that needs longer than this for the planet gets a lighter one. */
const SLOW_PHONE_MS = 700;

const isTouch = (): boolean => window.matchMedia('(pointer: coarse)').matches;

/**
 * Follows the load. Once the map can open, it has the planet made, waits for the page to
 * be calm, and calls `onReady` once. `onData` comes before that, and returns for how many
 * milliseconds the planet has to wait: making it takes the page and the graphics chip for a
 * moment, and the letters are to be lit by then. Returns what stops it early.
 *
 * Nothing in here may keep a visitor out, so every wait has an end.
 */
export function watchLoad(onReady: () => void, onData?: () => number): () => void {
  let raf = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hasStarted = false;
  let isStopped = false;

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
      if (calm >= CALM_FRAMES || waited >= PATIENCE) {
        onReady();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };

  const make = () => {
    useGlobeStore.getState().setPlanetWanted(true);
    waitForCalm();
  };

  const check = () => {
    if (hasStarted || isStopped || !useGlobeStore.getState().canOpen) return;
    hasStarted = true;
    const wait = onData?.() ?? 0;
    if (wait > 0) timer = setTimeout(make, wait);
    else make();
  };

  const unsubscribe = useGlobeStore.subscribe(check);
  // The caller has to have what stops it before anything happens.
  queueMicrotask(check);
  return () => {
    isStopped = true;
    unsubscribe();
    clearTimeout(timer);
    cancelAnimationFrame(raf);
  };
}
