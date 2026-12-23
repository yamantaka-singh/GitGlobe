import { type ComponentType, useEffect, useState } from 'react';

import { findTrouble, type Trouble } from './globe/trouble';
import { Handover, LoadingScreen } from './loading/LoadingScreen';
import { hidePoster } from './loading/poster';
import { hideWord } from './loading/word';
import { goLite } from './perf/lite';
import { useGlobeStore } from './store/useGlobeStore';
import { FirstScreen, leadsOn } from './ui/FirstScreen';
import { NoMap } from './ui/NoMap';

const RELOADED_KEY = 'gitglobe.reloaded';
/** Milliseconds. Sooner than this, a second reload would not help either. */
const RELOAD_AGAIN_AFTER = 60_000;

/**
 * Reloads the page, unless it has just done so. Returns whether it does.
 *
 * Each deploy gives the files new names. For some seconds a visitor can get a page that
 * asks for files which are gone, and the next page has the right ones.
 */
export function reloadOnce(now = Date.now()): boolean {
  try {
    if (now - Number(sessionStorage.getItem(RELOADED_KEY) ?? 0) < RELOAD_AGAIN_AFTER) return false;
    sessionStorage.setItem(RELOADED_KEY, String(now));
  } catch {
    return false; // Without a note of it, this could go on for ever.
  }
  location.reload();
  return true;
}

/** Whoever comes back sees the first screen for this long before the map is made. */
const PASSING_MS = 500;

/**
 * Whether to make the map now. Not on a page that someone refreshes or leaves at once: the
 * work would be thrown away, and be in the way of the next page. Unless they ask for the map.
 */
function useIsTime(isShown: boolean): boolean {
  const [cameBack] = useState(isShown);
  const isAsked = useGlobeStore((s) => s.wantsMap) || leadsOn();
  const [hasStayed, setHasStayed] = useState(false);
  useEffect(() => {
    if (!cameBack) return;
    const timer = window.setTimeout(setHasStayed, PASSING_MS, true);
    return () => window.clearTimeout(timer);
  }, [cameBack]);
  return isShown && (!cameBack || hasStayed || isAsked);
}

/**
 * The loading screen, the first screen, and the map behind both.
 *
 * The map needs three.js and the whole interface, over a megabyte of code, and making it
 * keeps the page busy for up to some seconds. So everything up to the first screen does
 * without it, and the map is only made once the picture of the planet stands. Not a moment
 * earlier, also not in Safari: there the flicker is lost and the burst stands still.
 */
export function Page() {
  const [trouble, setTrouble] = useState<Trouble | null>(findTrouble);
  const [map, setMap] = useState<{ App: ComponentType<{ onTrouble: (trouble: Trouble) => void }> } | null>(null);
  const [isLost, setIsLost] = useState(false);
  const isPossible = trouble === null;
  const isShown = useGlobeStore((s) => s.stage === 'still');
  const isTime = useIsTime(isShown);
  const attempt = useGlobeStore((s) => s.loadAttempt);

  // The next start is a lighter one, or it would end in the same way.
  useEffect(() => {
    if (trouble?.cause === 'stopped') goLite();
  }, [trouble]);

  useEffect(() => {
    if (!isPossible) return;
    let isGone = false;
    import('./App').then(
      ({ App }) => !isGone && setMap({ App }),
      (error: unknown) => {
        console.error('The code of the map did not load.', error);
        if (!isGone && !reloadOnce()) setIsLost(true);
      },
    );
    return () => {
      isGone = true;
    };
  }, [isPossible]);

  useEffect(() => {
    if (!trouble && !isLost) return;
    hideWord();
    hidePoster();
  }, [trouble, isLost]);

  if (trouble) return <NoMap {...trouble} />;
  if (isLost) return <NoMap cause="unloaded" />;
  return (
    <div className="page">
      {map && isTime && <map.App onTrouble={setTrouble} />}
      {map && isTime && <Handover key={attempt} />}
      {!isShown && <LoadingScreen />}
      <FirstScreen />
    </div>
  );
}
