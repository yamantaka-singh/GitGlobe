/**
 * The two moves of the globe on the screen. A picture of it steps out of the word on the
 * loading screen and comes forward into the first screen: `loading/show.ts`. From there to the map it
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
  const cap = w > h ? Math.min(0.18 * w, 0.38 * h) : Math.min(0.38 * w, 0.122 * h);
  return { cx: 0.5, cy: 0.44, size: cap / 2 / Math.min(w, h) };
}

/**
 * Where the globe stands on the first screen. `.poster__planet` in `index.html` has the same
 * numbers: change both together, or the map and the picture of it do not meet.
 */
export function firstScreen(w: number, h: number): View {
  if (h > w) {
    // A horizon under the words, running off the bottom. The words need about
    // 290px however short the screen is.
    const r = Math.min(0.72 * w, 0.37 * h);
    return { cx: 0.5, cy: Math.max(0.4, 290 / h) + r / h, size: r / w };
  }
  // Beside the words, running off the right. Past 1600px the words stop moving
  // outward, so the globe does too.
  return { cx: 0.5 + 0.33 * Math.min(1, 1600 / w), cy: 0.58, size: Math.min(0.6 * h, 0.42 * w) / h };
}

/** From the loading screen to the first screen. Slow, because something this large moves slowly. */
export const ARRIVAL_SECONDS = 2.8;
export const OPENING_SECONDS = 1.7;

/** The planet shoots out of the O in this time, from half its size to well past it. */
const BURST_SECONDS = 0.24;
const BURST_FROM = 0.42;
const BURST_TO = 1.5;
/** And this is how slowly it gives that lead back to the zoom, in seconds. */
const LEAD_SECONDS = 0.62;

/** What the burst adds to the size of the planet, `seconds` after it: as a factor, and 1 in the end. */
function burstOut(seconds: number): number {
  if (seconds < BURST_SECONDS) return BURST_FROM + (BURST_TO - BURST_FROM) * (1 - (1 - seconds / BURST_SECONDS) ** 3);
  return 1 + (BURST_TO - 1) * Math.exp(-(((seconds - BURST_SECONDS) / LEAD_SECONDS) ** 2) / 2);
}

/**
 * Where the burst throws the planet, in radii of the O: up and to the right, to the heavy side
 * of the fire (`HEAVY` in `loading/burst.ts`). It gives that back as slowly as its lead in size.
 */
const THROW = { x: 0.3, y: -0.26 };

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

/**
 * Where the planet is, a share of the way from the word to the first screen: out with a bang,
 * then slowly nearer. `aspect`: the width of the screen by its height.
 */
export function arrivalView(from: View, to: View, share: number, aspect: number): View {
  const view = viewBetween(from, to, arrivalEase(share));
  const seconds = share * ARRIVAL_SECONDS;
  const out = burstOut(seconds);
  // 0 in the O, 1 when it is furthest out, and 0 in the end.
  const thrown = seconds < BURST_SECONDS ? (out - BURST_FROM) / (BURST_TO - BURST_FROM) : (out - 1) / (BURST_TO - 1);
  return {
    cx: view.cx + THROW.x * from.size * Math.min(1, 1 / aspect) * thrown,
    cy: view.cy + THROW.y * from.size * Math.min(1, aspect) * thrown,
    size: view.size * out,
  };
}
