import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ARRIVAL_SECONDS } from '../globe/opening';
import { useGlobeStore } from '../store/useGlobeStore';
import { flight, lettersUp } from './flight';
import { LETTERS } from './letters';
import { watchFiles, watchLoad } from './watch';

/** After this long, someone who waits deserves a word about it. */
const SLOW_MS = 15_000;
/** From one letter to the next when several are due at once. */
const BEAT_MS = 60;
/** The planet sets off this long after the last letter starts to come up, which then has nearly stopped. */
const RISE_MS = 240;
/** How long a letter is on its way into the sky, and how long after the one before it leaves. */
const FLIGHT_MS = 1900;
const FOLLOWS_MS = 80;
const GONE_MS = FLIGHT_MS + FOLLOWS_MS * (LETTERS.length - 1);

/**
 * GL, the planet, BE: the bare planet is the O of the word, and the letters come up beside
 * it as the map loads. When it is here, the planet steps out and comes forward, and the
 * letters drift off and end as stars. "Try again" starts a new word.
 *
 * Only `transform` and `opacity` ever change, which the graphics chip does by itself.
 */
export function LoadingScreen() {
  const attempt = useGlobeStore((s) => s.loadAttempt);
  const isQuick = useGlobeStore((s) => s.isQuick);
  return isQuick ? <Curtain /> : <Word key={attempt} isFirst={attempt === 0} />;
}

/** `.loading--quick` in the stylesheet: how long the dark takes to clear. */
const CLEAR_MS = 250;

/**
 * Plain dark for the moment in which the planet is made, when the browser had all files
 * already. Letters would only take time. Someone with a slow device gets a word after a while.
 */
function Curtain() {
  const isRevealed = useGlobeStore((s) => s.revealed);
  const hasFailed = useGlobeStore((s) => s.loadError !== null);
  const [isGone, setIsGone] = useState(false);

  useEffect(() => watchLoad(() => useGlobeStore.getState().setRevealed(true)), []);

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
        <p role="status">Loading the map</p>
      </div>
    </div>
  );
}

function Word({ isFirst }: { isFirst: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const hasFailed = useGlobeStore((s) => s.loadError !== null);
  const isRevealed = useGlobeStore((s) => s.revealed);
  const percent = useGlobeStore((s) => Math.round(s.loadProgress * 100));
  const [files, setFiles] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const [up, setUp] = useState(isFirst ? 1 : 0); // `index.html` has shown the first one
  const [isGone, setIsGone] = useState(false);
  const [isLong, setIsLong] = useState(false);
  const due = lettersUp({ files, progress: percent / 100, isReady });

  useEffect(() => watchLoad(() => setIsReady(true)), []);
  useEffect(() => watchFiles(setFiles), []);

  useEffect(() => {
    const timer = window.setTimeout(setIsLong, SLOW_MS, true);
    return () => window.clearTimeout(timer);
  }, []);

  // One letter at a time, however fast the map comes.
  useEffect(() => {
    if (up >= due) return;
    const timer = window.setTimeout(setUp, up === 0 ? 0 : BEAT_MS, up + 1);
    return () => window.clearTimeout(timer);
  }, [up, due]);

  const isComplete = isReady && up === LETTERS.length;
  useEffect(() => {
    if (!isReady) return;
    const { reducedMotion, setRevealed } = useGlobeStore.getState();
    if (!reducedMotion && !isComplete) return;
    const timer = window.setTimeout(setRevealed, reducedMotion ? 0 : RISE_MS, true);
    return () => window.clearTimeout(timer);
  }, [isReady, isComplete]);

  useLayoutEffect(() => {
    if (!isRevealed) return;
    const { reducedMotion, setSettled } = useGlobeStore.getState();
    if (!reducedMotion && box.current) letGo(box.current);
    const gone = window.setTimeout(setIsGone, reducedMotion ? 0 : GONE_MS, true);
    // Heavy work waits until the planet stands.
    const settled = window.setTimeout(setSettled, reducedMotion ? 0 : ARRIVAL_SECONDS * 1000);
    return () => {
      window.clearTimeout(gone);
      window.clearTimeout(settled);
    };
  }, [isRevealed]);

  if (isGone) return null;
  const state = hasFailed ? 'loading--failed' : isRevealed ? 'loading--open' : '';
  return (
    <div ref={box} className={`loading ${isFirst ? 'loading--first' : ''} ${state}`}>
      <div className="loading__word" aria-hidden="true">
        {[LETTERS.slice(0, 2), LETTERS.slice(2)].map((side, s) => (
          <div key={s} className="loading__side">
            {side.map(({ name, width, path }, i) => (
              <span
                key={name}
                className={`loading__letter ${s * 2 + i < up ? 'loading__letter--up' : ''}`}
                style={{ '--width': width / 100 } as CSSProperties}
              >
                <svg viewBox={`0 0 ${width} 100`}>
                  <path d={path} />
                </svg>
              </span>
            ))}
          </div>
        ))}
      </div>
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
function letGo(box: HTMLElement) {
  const screen = { width: box.clientWidth, height: box.clientHeight };
  const { left, top } = box.getBoundingClientRect();
  box.querySelectorAll<HTMLElement>('.loading__letter').forEach((letter, i) => {
    const { x, y, width, height } = letter.getBoundingClientRect();
    if (!height) return; // a browser too old for the sizes in the stylesheet shows no letters
    letter.animate(flight({ x: x - left, y: y - top, width, height }, i, screen), {
      duration: FLIGHT_MS,
      delay: i * FOLLOWS_MS,
      fill: 'both',
    });
  });
}
