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

interface Keys {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Cmd+Shift+R, in Safari Cmd+Option+R, elsewhere Ctrl+Shift+R, Ctrl+F5 or Shift+F5. */
function isHardRefresh({ key, code, metaKey, ctrlKey, shiftKey, altKey }: Keys): boolean {
  if (key === 'F5') return ctrlKey || shiftKey;
  // With Option the key is another letter, and on some keyboards it lies elsewhere.
  const isR = code === 'KeyR' || key.toLowerCase() === 'r';
  return isR && (metaKey || ctrlKey) && (shiftKey || altKey);
}

/**
 * Has the burst play again after a hard refresh. No browser says afterwards that it was one,
 * so the page looks for its keys, and puts the time in the note. The script in `index.html`
 * plays the burst if the page was asked for right then. A hard refresh from a menu goes unseen.
 */
export function noticeHardRefresh(): void {
  const onKey = (keys: Keys) => {
    if (!isHardRefresh(keys)) return;
    try {
      // Whoever has not seen the burst gets it anyway.
      if (localStorage.getItem(SEEN_KEY)) localStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      // A browser that stores nothing shows the burst each time.
    }
  };
  addEventListener('keydown', onKey, true);
}

/** The poster stands as it does for someone who comes back. */
export function standStill(): void {
  document.documentElement.classList.add(SEEN);
}
