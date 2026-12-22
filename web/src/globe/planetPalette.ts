/**
 * Colours for the baked planet surface (`usePlanetTexture`, `preview-planet`).
 * The globe on screen no longer uses any of this: see `palette.ts`.
 */

type RGB = readonly [number, number, number];

export const PLANET_SURFACE = {
  /** The void between filaments. Almost pure black for an OLED techy look. */
  deep: [0.008, 0.008, 0.016] as RGB,
  /** Base gas: Very dark indigo/blue to keep the background clean. */
  mid: [0.005, 0.005, 0.015] as RGB,
  /** Mid-density emission — Dimmed techy cyan so dots pop. */
  light: [0.01, 0.05, 0.06] as RGB,
  /** Hot cores — Faint vivid cyan. */
  pale: [0.02, 0.08, 0.08] as RGB,
  /** Ionisation fronts — Dimmed neon magenta/pink for a subtle sharp contrast. */
  cirrus: [0.08, 0.01, 0.05] as RGB,
  /** Dust lanes. Opaque and near black to cut sharply through the neon. */
  storm: [0.004, 0.004, 0.008] as RGB,
} as const;

/**
 * Per-domain tints for the great gas concentrations.
 *
 * These are the SAME TWELVE HUES as `DOMAIN_PALETTE` in `shaders.ts`, pulled
 * down in luminance and mixed toward the nebula's base indigo. That pairing is
 * the point: a domain's nodes and the medium they sit in now share a hue, so
 * the territory reads as those repositories' own region rather than as an
 * unrelated stripe of colour underneath them. Previously the two palettes were
 * chosen independently — nodes warm, terrain uniformly blue-violet — and a
 * territory's colour therefore told you nothing about the nodes on it.
 *
 * The old set stayed inside one hue family so a *planet* would read as one
 * body. A nebula has no body to hold together; it is a medium, and a medium can
 * carry hue variation without falling apart. So the constraint that forced
 * every domain toward blue is gone, and twelve distinguishable hues fit.
 *
 * Luminance lands between 0.28 and 0.41 — well under the 0.55 ceiling, so the
 * nodes still win.
 */
export const DOMAIN_TERRAIN_TINT: readonly RGB[] = [
  [0.10, 0.05, 0.09] as RGB, // AI / ML
  [0.11, 0.08, 0.10] as RGB, // Web frontend
  [0.10, 0.06, 0.05] as RGB, // Data and storage
  [0.11, 0.09, 0.07] as RGB, // Infrastructure
  [0.07, 0.07, 0.05] as RGB, // Languages and compilers
  [0.07, 0.10, 0.10] as RGB, // Systems and embedded
  [0.01, 0.08, 0.09] as RGB, // Data engineering
  [0.04, 0.10, 0.13] as RGB, // Security
  [0.03, 0.07, 0.12] as RGB, // Graphics and games
  [0.09, 0.09, 0.13] as RGB, // Mobile
  [0.08, 0.06, 0.12] as RGB, // Automation and tooling
  [0.11, 0.08, 0.13] as RGB, // Science and numerics
];

/**
 * Night-side glow. On a gas giant there are no cities — this is aurora and
 * storm luminance, which is both physically reasonable and the thing that keeps
 * the dark limb from becoming a dead black crescent.
 */
export const CITY_LIGHT: RGB = [0.451, 0.855, 1.0];

/**
 * Atmosphere Outline
 * A solid black border/silhouette.
 */
export const ATMOSPHERE = {
  edge: [0.0, 0.0, 0.0] as RGB, // Pure black
  rim: [0.0, 0.0, 0.0] as RGB, // Pure black
  scatter: [0.0, 0.0, 0.0] as RGB,
} as const;

/** Deep space: Pure black void so the starry globe stands out. */
export const SPACE: RGB = [0.0, 0.0, 0.0];

/** Nebula clouds in the background — removed for Alien X vibe. */
export const NEBULA = {
  warm: [0.0, 0.0, 0.0] as RGB, 
  cool: [0.0, 0.0, 0.0] as RGB, 
  core: [0.0, 0.0, 0.0] as RGB, 
} as const;
