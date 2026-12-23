/**
 * Whether this browser has shown the word and its burst before. Then the first screen comes
 * at once, as a picture, whatever the browser still has of the files.
 *
 * A script in `index.html` reads the note before anything is painted, and puts the class on
 * the page. It does the same for a visitor who wants no motion. Asking the browser whether a
 * file came out of its cache is no use: Safari does not tell.
 */
const SEEN_KEY = 'gitglobe.seen';
const SEEN = 'seen';

export function hasSeen(): boolean {
  return typeof document !== 'undefined' && (document.documentElement?.classList.contains(SEEN) ?? false);
}

/** From the burst on: whoever leaves earlier has not seen it. */
export function remember(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // A browser that stores nothing shows the burst each time.
  }
}

/** The poster stands as it does for someone who comes back. */
export function standStill(): void {
  document.documentElement.classList.add(SEEN);
}
