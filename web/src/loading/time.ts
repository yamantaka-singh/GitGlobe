import { useGlobeStore } from '../store/useGlobeStore';
import { leadsOn } from '../ui/FirstScreen';

/** Whoever comes back sees the first screen for this long before the map is made. */
const PASSING_MS = 500;

/**
 * Calls `onTime` once, when it is time to make the map: the picture of the planet stands, and
 * the visitor stays. On a page that someone refreshes or leaves at once the work would be
 * thrown away, and be in the way of the next page. It is time at once for whoever asks for
 * the map, and after the show of a first visit, which was long enough. Returns what stops it.
 */
export function whenTime(onTime: () => void): () => void {
  let hasStayed = useGlobeStore.getState().stage !== 'still';
  let isOver = false;

  const check = () => {
    const { stage, wantsMap } = useGlobeStore.getState();
    if (isOver || stage !== 'still' || !(hasStayed || wantsMap || leadsOn())) return;
    stop();
    onTime();
  };
  const unsubscribe = useGlobeStore.subscribe(check);
  const timer = setTimeout(() => {
    hasStayed = true;
    check();
  }, PASSING_MS);
  const stop = () => {
    isOver = true;
    unsubscribe();
    clearTimeout(timer);
  };

  check();
  return stop;
}
