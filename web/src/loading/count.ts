import { COUNTER_SETTINGS, COUNTER_URL } from '../pages/counter';
import { SITE_URL } from '../pages/site';
import { useGlobeStore } from '../store/useGlobeStore';

/** A device without a map, or one that never gets it done, is counted after this long. */
const NO_MAP_MS = 15_000;

/**
 * Counts the visit, once the map stands and the page is calm: neither the start nor the map
 * waits for it. Whoever leaves before that is not counted. Only on the live site.
 */
export function countVisit(): void {
  if (location.origin !== SITE_URL) return;

  const count = () => {
    clearTimeout(timer);
    unsubscribe();
    const script = document.createElement('script');
    script.dataset.cfBeacon = COUNTER_SETTINGS;
    script.src = COUNTER_URL;
    document.head.append(script);
  };
  const timer = setTimeout(count, NO_MAP_MS);
  const unsubscribe = useGlobeStore.subscribe(({ settled }) => {
    if (settled) count();
  });
}
