import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ARRIVAL_SECONDS } from '../globe/opening';
import { useGlobeStore } from '../store/useGlobeStore';
import { flight } from './flight';
import { BUILD_UP_MS, buildUp } from './buildUp';
import { type Burst, layBurst } from './burst';
import { expectedWait, FLICKER_MS, light, lightAll } from './light';
import { watchLoad } from './watch';
import { showWord, wordOf } from './word';

/** After this long, someone who waits deserves a word about it. */
const SLOW_MS = 15_000;
/** The whole word is seen for this long before the O starts to flicker. */
const HOLD_MS = 120;
/** The wait after "Try again", which says nothing about the line. */
const NEXT_WAIT_MS = 1200;
/** How long a letter is on its way into the sky, and how long after the one before it leaves. */
const FLIGHT_MS = 2000;
const FOLLOWS_MS = 25;
const GONE_MS = FLIGHT_MS + FOLLOWS_MS * 3;
/** `.loading--quick` in the stylesheet: how long the dark takes to clear. */
const CLEAR_MS = 250;
/**
 * It is dark for no longer than this. If the browser has the code and not the data, the word
 * comes up. If a slow phone is still making the planet, a line says what is going on.
 */
const DARK_MS = 1200;

/**
 * GLOBE stands in the dark from the first moment (`index.html`), and nothing of it is lit.
 * The letters light up in their order as the map loads. When it is here, the O flickers,
 * shakes, falls in on itself and bursts, and the planet shoots out of it. Then that comes forward slowly into the first
 * screen, and the letters, knocked aside, drift off and end as stars.
 *
 * Someone who does not have to wait does not see it. "Try again" starts it over.
 */
export function LoadingScreen() {
  const attempt = useGlobeStore((s) => s.loadAttempt);
  const isQuick = useGlobeStore((s) => s.isQuick);
  return isQuick ? <Curtain /> : <Wait key={attempt} isFirst={attempt === 0} />;
}

/**
 * Plain dark for the moment in which the planet is made, when the browser had the code
 * already. Whoever has to wait for the data after all gets the word.
 */
function Curtain() {
  const isRevealed = useGlobeStore((s) => s.revealed);
  const hasFailed = useGlobeStore((s) => s.loadError !== null);
  const [isGone, setIsGone] = useState(false);
  const [isLong, setIsLong] = useState(false);

  useLayoutEffect(() => showWord(false), []);
  useEffect(() => watchLoad(() => useGlobeStore.getState().setRevealed(true)), []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const { canOpen, loadError, setNotQuick } = useGlobeStore.getState();
      if (!canOpen && loadError === null) setNotQuick();
      else setIsLong(true);
    }, DARK_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!isRevealed) return;
    const timer = window.setTimeout(() => {
      useGlobeStore.getState().setSettled();
      setIsGone(true);
    }, CLEAR_MS);
    return () => window.clearTimeout(timer);
  }, [isRevealed]);

  if (isGone || hasFailed) return null;
  return (
    <div className={`loading loading--quick ${isRevealed ? 'loading--open' : ''}`}>
      <div className="loading__tag" aria-hidden={isRevealed}>
        <p role="status">{isLong && !isRevealed && 'Loading the map'}</p>
      </div>
    </div>
  );
}

function Wait({ isFirst }: { isFirst: boolean }) {
  const hasFailed = useGlobeStore((s) => s.loadError !== null);
  const isRevealed = useGlobeStore((s) => s.revealed);
  const percent = useGlobeStore((s) => Math.round(s.loadProgress * 100));
  const [isWhole, setIsWhole] = useState(false);
  const [isGone, setIsGone] = useState(false);
  const [isLong, setIsLong] = useState(false);
  /** Takes back the shaking of the word. */
  const settle = useRef(() => {});
  const burst = useRef<Burst | null>(null);

  useLayoutEffect(() => {
    const { reducedMotion, setRevealed } = useGlobeStore.getState();
    showWord(true);
    const wait = isFirst ? expectedWait(performance.now()) : NEXT_WAIT_MS;
    const lights = reducedMotion ? lightAll(wordOf()) : light(wordOf(), wait);
    const timers: number[] = [];
    const later = (ms: number, then: () => void) => void timers.push(window.setTimeout(then, ms));
    /** When the O has flickered: `performance.now()`. */
    let flickered = 0;
    const stop = watchLoad(
      () => {
        if (reducedMotion) {
          setIsWhole(true);
          setRevealed(true);
          return;
        }
        const out = Math.max(0, flickered - performance.now());
        later(out, () => {
          const word = wordOf();
          settle.current = buildUp(word);
          burst.current = word.o && layBurst(word.o);
        });
        later(out + BUILD_UP_MS, () => {
          setIsWhole(true);
          setRevealed(true);
        });
      },
      () => {
        const lit = lights.complete();
        // The planet is made behind the flicker, which hides what stutters then and costs less
        // time so. If the planet takes longer, the O stays lit.
        const from = lit + HOLD_MS;
        later(from, lights.flicker);
        flickered = performance.now() + from + FLICKER_MS;
        return lit;
      },
    );
    return () => {
      stop();
      for (const timer of timers) window.clearTimeout(timer);
      settle.current();
      burst.current?.clear();
      lights.stop();
    };
  }, [isFirst]);

  useEffect(() => {
    if (hasFailed) showWord(false);
  }, [hasFailed]);

  useEffect(() => {
    const timer = window.setTimeout(setIsLong, SLOW_MS, true);
    return () => window.clearTimeout(timer);
  }, []);

  useLayoutEffect(() => {
    if (!isRevealed) return;
    const { reducedMotion, setSettled } = useGlobeStore.getState();
    settle.current(); // before the letters are measured
    burst.current?.go();
    const ways = reducedMotion ? [] : letGo();
    const gone = window.setTimeout(() => {
      showWord(false);
      burst.current?.clear();
      setIsGone(true);
    }, reducedMotion ? 0 : GONE_MS);
    // Heavy work waits until the planet stands.
    const settled = window.setTimeout(setSettled, reducedMotion ? 0 : ARRIVAL_SECONDS * 1000);
    return () => {
      window.clearTimeout(gone);
      window.clearTimeout(settled);
      for (const way of ways) way.cancel();
    };
  }, [isRevealed]);

  if (isGone) return null;
  const state = hasFailed ? 'loading--failed' : isRevealed ? 'loading--open' : '';
  return (
    <div className={`loading ${state}`}>
      <div className={`loading__veil ${isWhole || hasFailed ? 'loading__veil--off' : ''}`} />
      {!hasFailed && (
        <div className={`loading__tag ${isWhole ? 'loading__tag--off' : ''}`} aria-hidden={isWhole}>
          <p role="progressbar" aria-label="Loading the map" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            Loading the map
          </p>
          <p role="status">{isLong && !isWhole && 'This is taking longer than usual. The map is still on its way.'}</p>
        </div>
      )}
    </div>
  );
}

/** Sends the letters off, one after the other. */
function letGo(): Animation[] {
  const screen = { width: window.innerWidth, height: window.innerHeight };
  const { letters, o } = wordOf();
  return letters.filter((letter) => letter !== o).flatMap((letter, i) => {
    const { x, y, width, height } = letter.getBoundingClientRect();
    if (!height) return []; // a browser too old for the sizes in `index.html` shows no letters
    const way = flight({ x, y, width, height }, i, screen);
    return letter.animate(way, { duration: FLIGHT_MS, delay: i * FOLLOWS_MS, fill: 'both' });
  });
}
