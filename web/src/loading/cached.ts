/** What a browser tells about a file it has loaded. Older ones leave it out. */
type Told = Partial<Pick<PerformanceResourceTiming, 'transferSize' | 'encodedBodySize'>>;

/** Whether a file came out of the browser's own cache: it has a size, but nothing was sent. */
export function cameFromCache(told: Told | undefined): boolean {
  return told?.transferSize === 0 && (told.encodedBodySize ?? 0) > 0;
}

/**
 * Whether the browser had the map before this visit. The first script answers for all the
 * code: a new version of the site has a new name for it, and a hard refresh loads it again.
 * It does not answer for the data, so the loading screen looks after that itself.
 */
export function hasMapAlready(): boolean {
  const [told] = performance.getEntriesByName(import.meta.url) as PerformanceResourceTiming[];
  return cameFromCache(told);
}
