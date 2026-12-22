/**
 * Every colour on the globe.
 *
 * The globe is a ball moulded from the same dark material as the page, with one
 * colour per region on it. Blending is never additive, so a colour here is the
 * colour that reaches the screen. `index.css` holds the matching tokens for the
 * interface; BASE and MARK must stay equal to `--base` and `--text`.
 */

type RGB = readonly [number, number, number];

/** '#rrggbb' to 0-1 channels. Raw sRGB: these shaders do no colour conversion. */
export const rgbOf = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

export const BASE = '#262624';
/** The hovered or selected dot, and the main dependency lines. */
export const MARK = '#faf9f5';

/** The ball's lit side and shaded side, and the light it throws on the page. */
export const GLOBE = { lit: '#3a3a36', shade: '#141413', haloLit: '#3b3b37' } as const;

/**
 * One colour per region, in the fixed order of `domains` in the manifest.
 *
 * Found by search, not by eye: the smallest OKLab distance between any two
 * colours was maximised for normal, deuteranopic, protanopic and tritanopic
 * vision, and every colour keeps 3:1 contrast against GLOBE.lit, the lightest
 * part of the ball. The order then puts the most different colours on regions
 * that touch. Swapping one by hand undoes both.
 */
export const DOMAIN_PALETTE: readonly string[] = [
  '#c9bdfe', // Android and Kotlin
  '#beb46c', // Game development
  '#f8be7f', // iOS and macOS
  '#92dbb5', // Cloud and databases
  '#d4e7a5', // Data science, HTML (mixed)
  '#a685a5', // Security and blockchain
  '#d97757', // PHP and Node.js
  '#fbccf8', // Rust, Linux and CLI
  '#6a9bcc', // Ruby, R and Julia
  '#e599b3', // Deep learning
  '#8aa088', // React, Flutter, AI agents (mixed)
  '#71bcd2', // Editors and desktops
];

/**
 * Line colour by relationship, indexed by edge kind. The detail panel shows the
 * same two colours beside "Dependencies" and "Dependents".
 */
export const ARC_KIND_COLOR: readonly string[] = [
  '#e8906f', // 0 depends_on: what the selected project uses
  '#5e5c54', // 1 similar_to: not drawn
  '#87857a', // 2 used_with
  '#7fb0e0', // 3 dependent_on: what uses the selected project
];
