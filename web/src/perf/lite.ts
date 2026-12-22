/**
 * The map with less detail, for a device whose graphics stopped while the map was starting.
 *
 * Chrome forgives one stop. After the second it refuses WebGL to the site for some
 * minutes, so doing the same work again is the one thing not to do.
 */
const LITE_KEY = 'gitglobe.lite';

/** For browsers that store nothing: they throw at `localStorage`. */
let isLiteNow = false;

export function isLite(): boolean {
  if (isLiteNow) return true;
  try {
    return localStorage.getItem(LITE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Stays on for later visits. */
export function goLite(): void {
  isLiteNow = true;
  try {
    localStorage.setItem(LITE_KEY, '1');
  } catch {
    // This visit still gets it.
  }
}
