import { type CSSProperties, useEffect, useState } from 'react';

import { useGlobeStore } from '../store/useGlobeStore';
import { ringShare, watchLoad } from './watch';

/** After this long, someone who waits deserves a word about it. */
const SLOW_MS = 15_000;
/** The ring needs this long to go out: `ring-out` in the stylesheet. */
const LEAVE_MS = 700;
/** The first screen has this long to come in before heavy work goes on behind it. */
const SETTLE_MS = 1600;

/**
 * A ring of light that closes around the dark planet as the map loads. It is one small
 * drawing that the stylesheet moves, so it costs next to nothing beside the planet.
 * "Try again" lights a new one.
 */
export function LoadingScreen() {
  const attempt = useGlobeStore((s) => s.loadAttempt);
  return <Ring key={attempt} isFirst={attempt === 0} />;
}

function Ring({ isFirst }: { isFirst: boolean }) {
  const hasFailed = useGlobeStore((s) => s.loadError !== null);
  const isRevealed = useGlobeStore((s) => s.revealed);
  const isMaking = useGlobeStore((s) => s.planetWanted);
  const percent = useGlobeStore((s) => Math.round(s.loadProgress * 100));
  const [isGone, setIsGone] = useState(false);
  const [isLong, setIsLong] = useState(false);

  useEffect(() => {
    const timers = [window.setTimeout(setIsLong, SLOW_MS, true)];
    const stop = watchLoad(() => {
      const { setRevealed, setSettled, reducedMotion } = useGlobeStore.getState();
      setRevealed(true);
      timers.push(
        window.setTimeout(setIsGone, reducedMotion ? 0 : LEAVE_MS, true),
        window.setTimeout(setSettled, reducedMotion ? 0 : SETTLE_MS),
      );
    });
    return () => {
      stop();
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, []);

  if (isGone) return null;
  const state = hasFailed ? 'loading--failed' : isRevealed ? 'loading--open' : isMaking ? 'loading--still' : '';
  const share = { '--share': ringShare(percent / 100, isRevealed) } as CSSProperties;
  return (
    <div className={`loading ${isFirst ? 'loading--first' : ''} ${state}`}>
      <div className="loading__ring" style={share} aria-hidden="true">
        <svg viewBox="-50 -50 100 100">
          <circle r="40" className="loading__track" />
          <circle r="40" pathLength="1" className="loading__fire" />
          <circle r="40" pathLength="1" className="loading__heat" />
        </svg>
        <span className="loading__spark" />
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
