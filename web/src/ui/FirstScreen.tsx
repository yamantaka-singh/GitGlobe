import { useEffect, useState } from 'react';

import { BANG_MS } from '../loading/show';
import { PEOPLE } from '../people';
import { useGlobeStore } from '../store/useGlobeStore';

/** The words follow the burst after this long. */
const WORDS_AFTER_MS = 850;
/** After this long, someone who waits deserves a word about it. */
const SLOW_MS = 1500;
/** The address names a project or a topic, and leads straight to it. */
export const leadsOn = (): boolean => typeof location !== 'undefined' && /[?&](project|topic)=/.test(location.search);

/**
 * The first screen: what this is, one button, and who made it. Or it says that the load
 * failed. It lies over the picture of the planet, and over the map once that has taken over,
 * so it is there long before the map. Whoever presses the button early waits here.
 */
export function FirstScreen() {
  const stage = useGlobeStore((s) => s.stage);
  const entered = useGlobeStore((s) => s.entered);
  const loadError = useGlobeStore((s) => s.loadError);
  // Until every name is here, the place may still turn up. If it does not, there are the words.
  const isLed = useGlobeStore((s) => leadsOn() && !(s.settled && s.namesSettled));
  const [comesIn] = useState(stage === 'word');
  const isEarly = useIsEarly();

  if (stage === 'word') return null;
  const isAway = entered || (isLed && !loadError);
  const look = [isAway && 'intro--gone', !comesIn && 'intro--now'].filter(Boolean).join(' ');

  return (
    <>
      <div className={`intro ${look}`} style={{ '--wait': `${BANG_MS + WORDS_AFTER_MS}ms` } as React.CSSProperties} inert={isEarly || isAway}>
        <span className="wordmark">GitGlobe</span>

        <div className="intro__pitch">
          <h1>Find open-source projects near the ones you know</h1>
          <p>200,000 GitHub projects on one planet. Projects that do the same work share the same ground.</p>
        </div>

        <div className="intro__go">{loadError ? <Failed reason={loadError} /> : <Open />}</div>

        <ul className="intro__team" aria-label="Made by">
          {PEOPLE.map((p) => (
            <li key={p.name}>
              <img src={p.photo} alt="" width={36} height={36} decoding="sync" />
              <div>
                <span className="intro__name">{p.name}</span>
                <a href={p.github} target="_blank" rel="noreferrer" aria-label={`${p.name} on GitHub`}>
                  GitHub
                </a>
                <a href={p.linkedin} target="_blank" rel="noreferrer" aria-label={`${p.name} on LinkedIn`}>
                  LinkedIn
                </a>
              </div>
            </li>
          ))}
        </ul>
      </div>
      {isAway && !entered && <Waiting className="loading__tag" after={0} />}
    </>
  );
}

/** Nothing can be pressed before it is seen. */
function useIsEarly(): boolean {
  const isShow = useGlobeStore((s) => s.stage === 'show');
  const [isBurst, setIsBurst] = useState(false);
  useEffect(() => {
    if (!isShow) return;
    const timer = window.setTimeout(setIsBurst, BANG_MS + WORDS_AFTER_MS, true);
    return () => window.clearTimeout(timer);
  }, [isShow]);
  return isShow && !isBurst;
}

function Failed({ reason }: { reason: string }) {
  return (
    <>
      <p className="alert" role="alert" title={reason}>
        The map could not load. Check your connection, then try again.
      </p>
      <button className="btn btn--primary" onClick={() => useGlobeStore.getState().retryLoad()}>
        Try again
      </button>
    </>
  );
}

function Open() {
  const isWaiting = useGlobeStore((s) => s.wantsMap && !s.entered);
  return (
    <>
      <button className="btn btn--primary" aria-disabled={isWaiting} onClick={() => useGlobeStore.getState().setWantsMap()}>
        {isWaiting ? 'Opening the map' : 'Open the map'}
      </button>
      {isWaiting && <Waiting className="intro__wait" after={SLOW_MS} />}
    </>
  );
}

/** Says how far the load is, to someone who waits for it. */
function Waiting({ className, after }: { className: string; after: number }) {
  const percent = useGlobeStore((s) => Math.round(s.loadProgress * 100));
  const isMade = useGlobeStore((s) => s.canOpen);
  const [isLong, setIsLong] = useState(after === 0);
  useEffect(() => {
    if (after === 0) return;
    const timer = window.setTimeout(setIsLong, after, true);
    return () => window.clearTimeout(timer);
  }, [after]);
  return (
    <p className={className} role="status">
      {isLong && (isMade || percent === 0 ? 'Loading the map' : `Loading the map, ${percent}%`)}
    </p>
  );
}
