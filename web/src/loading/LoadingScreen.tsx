import { useEffect, useLayoutEffect, useState } from 'react';

import { ARRIVAL_SECONDS } from '../globe/opening';
import { useGlobeStore } from '../store/useGlobeStore';
import { flight } from './flight';
import { expectedWait, light, lightAll } from './light';
import { watchLoad } from './watch';
import { lettersOf, showBall, showWord } from './word';

/** After this long, someone who waits deserves a word about it. */
const SLOW_MS = 15_000;
/** The last letter is lit after this time. Only then the sky comes up and the planet sets off. */
const LAST_MS = 340;
/** The wait after "Try again", which says nothing about the line. */
const NEXT_WAIT_MS = 1200;
/** How long a letter is on its way into the sky, and how long after the one before it leaves. */
const FLIGHT_MS = 1900;
const FOLLOWS_MS = 80;
const GONE_MS = FLIGHT_MS + FOLLOWS_MS * 3;
/** `.loading--quick` in the stylesheet: how long the dark takes to clear. */
const CLEAR_MS = 250;
/**
 * It is dark for no longer than this. If the browser has the code and not the data, the word
 * comes up. If a slow phone is still making the planet, a line says what is going on.
 */
const DARK_MS = 1200;

/**
 * GL, the planet, BE: the bare planet is the O of the word. It stands there from the first
 * moment (`index.html`), only its G lit, and the others light up in the dark as the map loads. When
 * the map is here and the word is whole, the sky comes up, the planet steps out and comes
 * forward, and the letters drift off and end as stars.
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
  const isSkyUp = useGlobeStore((s) => s.skyDrawn);
  const percent = useGlobeStore((s) => Math.round(s.loadProgress * 100));
  const [isGone, setIsGone] = useState(false);
  const [isLong, setIsLong] = useState(false);

  useLayoutEffect(() => {
    const { reducedMotion, setRevealed } = useGlobeStore.getState();
    showWord(true);
    const wait = isFirst ? expectedWait(performance.now()) : NEXT_WAIT_MS;
    const lights = reducedMotion ? lightAll(lettersOf()) : light(lettersOf(), wait, isFirst);
    let timer = 0;
    const stop = watchLoad(() => {
      lights.complete();
      timer = window.setTimeout(setRevealed, reducedMotion ? 0 : LAST_MS, true);
    });
    return () => {
      stop();
      window.clearTimeout(timer);
      lights.stop();
    };
  }, [isFirst]);

  useEffect(() => showBall(!isSkyUp), [isSkyUp]);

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
    const ways = reducedMotion ? [] : letGo();
    const gone = window.setTimeout(() => {
      showWord(false);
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
      {!hasFailed && (
        <div className="loading__tag" aria-hidden={isRevealed}>
          <p role="progressbar" aria-label="Loading the map" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            Loading the map
          </p>
          <p role="status">{isLong && !isRevealed && 'This is taking longer than usual. The map is still on its way.'}</p>
        </div>
      )}
    </div>
  );
}

/** Sends the letters off, one after the other. */
function letGo(): Animation[] {
  const screen = { width: window.innerWidth, height: window.innerHeight };
  return lettersOf().flatMap((letter, i) => {
    const { x, y, width, height } = letter.getBoundingClientRect();
    if (!height) return []; // a browser too old for the sizes in `index.html` shows no letters
    const way = flight({ x, y, width, height }, i, screen);
    return letter.animate(way, { duration: FLIGHT_MS, delay: i * FOLLOWS_MS, fill: 'both' });
  });
}
