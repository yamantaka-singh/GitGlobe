import { useGlobeStore } from '../store/useGlobeStore';

/** A longer frame means that the page is still busy with the planet. */
const BUSY_FRAME_MS = 50;
/** The page is calm after this many good frames in a row. */
const CALM_FRAMES = 3;
/** Or after this many frames of any kind: some devices have no good ones. */
const PATIENCE = 12;
/**
 * The graphics chip has this long to finish the planet. Only there for one that never does:
 * a slow phone may well need ten seconds, and the picture of the planet stands meanwhile.
 */
const MAKE_MS = 30_000;
/** A longer pause between two frames counts as this much: nobody looked at the page. */
const LONGEST_FRAME_MS = 1000;
/** A phone that needs longer than this for the planet gets a lighter one. */
const SLOW_PHONE_MS = 1500;

const isTouch = (): boolean => window.matchMedia('(pointer: coarse)').matches;

/**
 * Follows the load. Once the map can open, it has the planet made, waits for the page to
 * be calm, and calls `onReady` once. Making it takes the page and the graphics chip for a
 * moment, on a slow phone for seconds, so nothing may move meanwhile: `Handover` starts it
 * when the picture of the planet stands. Returns what stops it early.
 *
 * Nothing in here may keep a visitor out, so every wait has an end.
 */
export function watchLoad(onReady: () => void): () => void {
  let raf = 0;
  let hasStarted = false;
  let isStopped = false;

  const waitForCalm = () => {
    let last = performance.now();
    let making = 0;
    let isMade = false;
    let calm = 0;
    let waited = 0;
    const tick = (at: number) => {
      const took = Math.min(at - last, LONGEST_FRAME_MS);
      last = at;
      const wasMade = isMade;
      if (!isMade) making += took;
      isMade = isMade || useGlobeStore.getState().planetDrawn || making > MAKE_MS;
      if (isMade && !wasMade && making > SLOW_PHONE_MS && isTouch()) useGlobeStore.getState().setSlow();
      calm = isMade && took < BUSY_FRAME_MS ? calm + 1 : 0;
      if (isMade) waited++;
      if (calm >= CALM_FRAMES || waited >= PATIENCE) {
        onReady();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };

  const check = () => {
    if (hasStarted || isStopped || !useGlobeStore.getState().canOpen) return;
    hasStarted = true;
    useGlobeStore.getState().setPlanetWanted(true);
    waitForCalm();
  };

  const unsubscribe = useGlobeStore.subscribe(check);
  // The caller has to have what stops it before anything happens.
  queueMicrotask(check);
  return () => {
    isStopped = true;
    unsubscribe();
    cancelAnimationFrame(raf);
  };
}
