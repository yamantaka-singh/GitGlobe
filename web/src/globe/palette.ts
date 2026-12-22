/**
 * Every colour on the globe, as ink on paper.
 *
 * The page is a printed atlas plate: a flat paper sphere, one ink per region,
 * and thin lines. Blending is never additive, so a colour here is the colour
 * that reaches the screen. `index.css` holds the matching tokens
 * for the interface; PAPER and INK must stay equal to `--paper` and `--ink`.
 */

type RGB = readonly [number, number, number];

/** '#rrggbb' to 0-1 channels. Raw sRGB: these shaders do no colour conversion. */
export const rgbOf = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

export const PAPER = '#faf9f5';
export const INK = '#141413';

/** A shade under the page, darkening at the limb so the disc reads as a ball. */
export const GLOBE = { body: '#f0eee6', edge: '#d6d3c6' } as const;

/**
 * One ink per region, in the fixed order of `domains` in the manifest.
 *
 * Found by search, not by eye: the smallest OKLab distance between any two inks
 * was maximised for normal, deuteranopic, protanopic and tritanopic vision, and
 * every ink keeps 3:1 contrast against the globe. The order then puts the most
 * different inks on regions that touch. Swapping one by hand undoes both.
 */
export const DOMAIN_PALETTE: readonly string[] = [
  '#326a9a', // Android and Kotlin
  '#71477a', // Game development
  '#aa4d7a', // iOS and macOS
  '#48188f', // Cloud and databases
  '#3842ac', // Data science, HTML (mixed)
  '#89651c', // Security and blockchain
  '#cf6e4e', // PHP and Node.js
  '#5d8dbd', // Rust, Linux and CLI
  '#555e3e', // Ruby, R and Julia
  '#788c5d', // Deep learning
  '#523a1c', // React, Flutter, AI agents (mixed)
  '#223d70', // Editors and desktops
];

/**
 * Line colour by relationship, indexed by edge kind. The detail panel shows the
 * same two colours beside "Dependencies" and "Dependents".
 */
export const ARC_KIND_COLOR: readonly string[] = [
  '#b5502f', // 0 depends_on: what the selected project uses
  '#b0aea5', // 1 similar_to: not drawn
  '#8a887e', // 2 used_with
  '#326a9a', // 3 dependent_on: what uses the selected project
];
