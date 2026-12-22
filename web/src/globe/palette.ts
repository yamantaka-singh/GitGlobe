/**
 * Every colour in the 3D scene: space, the planet, its regions and its lines.
 * The interface's colours are in `index.css`; MARK must stay equal to `--text`.
 */

type RGB = readonly [number, number, number];

/** '#rrggbb' to 0-1 channels. Raw sRGB: these shaders do no colour conversion. */
export const rgbOf = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

export const SPACE = '#050706';
/** Light added over SPACE by the galaxy: its arms, its core, and thin gas. */
export const GALAXY = { cool: '#2f5a55', warm: '#c9854a', rose: '#5a3324' } as const;

/** The bare ball, the poisoned air at its edge, and the fire in its rifts. */
export const GLOBE = { body: '#1b1e1d', rim: '#4fce86', ember: '#ff6a1f', heat: '#ffd27a' } as const;

/** The hovered or selected dot, and the main dependency lines. */
export const MARK = '#f6f2ea';

/** What a land is made of. Read by the terrain shader. */
interface Land {
  /** The region's dots and its swatch: the land's own light. */
  light: string;
  /** Ground in the hollows and on the heights. */
  low: string;
  high: string;
  /** Size of its features: larger is finer. */
  grain: number;
  /** 0 rolling hills, 1 sharp ridges. */
  ridge: number;
  /** Height of the ground: a sea is flat. */
  relief: number;
  /** Light from inside the ground, as fire or glowing veins. */
  veins: number;
}

/**
 * A world stitched together from twelve lands, in the fixed order of `domains`
 * in the manifest. Each is a different kind of ground, so a region is told apart
 * by its terrain, its rift and its name, and not by hue alone.
 */
export const LANDS: readonly Land[] = [
  // Android and Kotlin: jungle
  { light: '#8fdc8a', low: '#0a170c', high: '#33502a', grain: 9, ridge: 0.15, relief: 0.9, veins: 0 },
  // Game development: desert
  { light: '#f5c56b', low: '#4a2e14', high: '#a87840', grain: 5, ridge: 0.55, relief: 0.7, veins: 0 },
  // iOS and macOS: glacier
  { light: '#c4e8f7', low: '#2c4c5e', high: '#a9bfca', grain: 6, ridge: 0.8, relief: 1, veins: 0 },
  // Cloud and databases: storm-worn slate
  { light: '#a9bdd6', low: '#1c242e', high: '#64778c', grain: 6, ridge: 0.5, relief: 1, veins: 0 },
  // Data science, HTML (mixed): amethyst
  { light: '#bfa5f5', low: '#1a1430', high: '#574585', grain: 7, ridge: 0.95, relief: 1.1, veins: 0.15 },
  // Security and blockchain: iron
  { light: '#8fc7d9', low: '#12181c', high: '#4c5f69', grain: 8, ridge: 0.7, relief: 0.8, veins: 0 },
  // PHP and Node.js: deep sea
  { light: '#6fb0f7', low: '#051428', high: '#17466b', grain: 4, ridge: 0.1, relief: 0.3, veins: 0 },
  // Rust, Linux and CLI: rust canyon
  { light: '#f79a6c', low: '#3a140a', high: '#a84f28', grain: 6, ridge: 0.85, relief: 1.2, veins: 0 },
  // Ruby, R and Julia: lava field
  { light: '#ff7f74', low: '#170706', high: '#5c1d18', grain: 6, ridge: 0.7, relief: 1, veins: 1 },
  // Deep learning: obsidian
  { light: '#d896ee', low: '#0d0a13', high: '#3d2b52', grain: 7, ridge: 0.9, relief: 1, veins: 0.35 },
  // React, Flutter, AI agents (mixed): shallow sea
  { light: '#5fe0d0', low: '#04211f', high: '#1f5f58', grain: 5, ridge: 0.2, relief: 0.4, veins: 0 },
  // Editors and desktops: bone badlands
  { light: '#e6d6ac', low: '#382f23', high: '#94835f', grain: 7, ridge: 0.6, relief: 1.1, veins: 0 },
];

export const DOMAIN_PALETTE: readonly string[] = LANDS.map((land) => land.light);

/**
 * Line colour by relationship, indexed by edge kind. The detail panel shows the
 * same colours beside its three lists.
 */
export const ARC_KIND_COLOR: readonly string[] = [
  '#ff9d73', // 0 depends_on: what the selected project uses
  '#5c6072', // 1 similar_to: not drawn
  '#8d91a3', // 2 used_with: the same people star both
  '#9cc4ff', // 3 dependent_on: what uses the selected project
];
