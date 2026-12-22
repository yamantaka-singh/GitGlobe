/**
 * The move from the first screen to the map: the globe that is on the screen backs away
 * into its place. It keeps the side that faces the visitor, and it only ever gets
 * smaller, or it would look like a second globe on its way in.
 */
export interface View {
  /** The globe's centre, as a share of the screen. */
  cx: number;
  cy: number;
  /** Its radius on the screen, as a share of the short side. */
  size: number;
}

export const OPENING_SECONDS = 1.7;

/** 0 to 1 over the move. It sets off at once and settles slowly. */
export function openingEase(share: number): number {
  const t = Math.min(1, Math.max(0, share)) ** 0.8;
  return t * t * t * (t * (6 * t - 15) + 10);
}

/** Where the globe is `eased` of the way from one view to the other. Equal steps shrink it by equal shares. */
export function viewBetween(from: View, to: View, eased: number): View {
  return {
    cx: from.cx + (to.cx - from.cx) * eased,
    cy: from.cy + (to.cy - from.cy) * eased,
    size: from.size ** (1 - eased) * to.size ** eased,
  };
}
