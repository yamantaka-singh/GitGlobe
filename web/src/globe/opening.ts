/**
 * The two moves of the globe on the screen. When the map is here, it steps out of the word
 * on the loading screen and comes forward into the first screen. From there to the map it
 * backs away into its place: it keeps the side that faces the visitor, and it only ever
 * gets smaller, or it would look like a second globe on its way in.
 */
export interface View {
  /** The globe's centre, as a share of the screen. */
  cx: number;
  cy: number;
  /** Its radius on the screen, as a share of the short side. */
  size: number;
}

/**
 * The bare planet on the loading screen: it takes the place of the O in the word, at the same
 * size. The letters are this high, `--cap` of `.word` in `index.html`: change both together.
 */
export function inTheWord(w: number, h: number): View {
  const cap = w > h ? Math.min(0.18 * w, 0.38 * h) : Math.min(0.38 * w, (0.44 * h - 24) / 2.9);
  return { cx: 0.5, cy: 0.44, size: cap / 2 / Math.min(w, h) };
}

/** From the loading screen to the first screen. Slow, because something this large moves slowly. */
export const ARRIVAL_SECONDS = 2.8;
export const OPENING_SECONDS = 1.7;

/** 0 to 1 over the arrival, with a soft start and a soft end. */
export function arrivalEase(share: number): number {
  return (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, share)))) / 2;
}

/** 0 to 1 over the opening. It sets off at once and settles slowly. */
export function openingEase(share: number): number {
  const t = Math.min(1, Math.max(0, share)) ** 0.8;
  return t * t * t * (t * (6 * t - 15) + 10);
}

/** Where the globe is `eased` of the way from one view to the other. Equal steps change its size by equal shares. */
export function viewBetween(from: View, to: View, eased: number): View {
  return {
    cx: from.cx + (to.cx - from.cx) * eased,
    cy: from.cy + (to.cy - from.cy) * eased,
    size: from.size ** (1 - eased) * to.size ** eased,
  };
}
