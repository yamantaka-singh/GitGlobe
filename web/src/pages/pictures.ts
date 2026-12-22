import { DOMAIN_PALETTE } from '../globe/palette';
import { html, type Html } from './escape';

/**
 * Pictures of the real map, in `public/pictures/`. The twelve small globes are each
 * turned to one land, and numbered as `LANDS` in `globe/palette.ts`. The two skies are
 * the first screen, seen from two sides, in a wide and an upright cut.
 */
const landNumber = (land: number): number => land % DOMAIN_PALETTE.length;

/** The land's own light, as on the map. */
export const lightOf = (land: number): string => DOMAIN_PALETTE[landNumber(land)];

/** The planet with one land lit: small for a list, or large behind the first words of a page. */
export function globeOf(land: number, size: 'small' | 'large'): Html {
  const isLarge = size === 'large';
  const width = isLarge ? 960 : 400;
  return html`<img class="globe" src="/pictures/land-${landNumber(land)}-${width}.webp" width="${width}" height="${width}" alt=""${isLarge ? html` fetchpriority="high"` : html` loading="lazy"`}>`;
}

/** The sky behind the first words of a page. */
export const sky = (side: 'a' | 'b'): Html =>
  html`<picture class="sky"><source media="(orientation: portrait)" srcset="/pictures/sky-tall-${side}.webp"><img src="/pictures/sky-wide-${side}.webp" width="1920" height="1000" alt="" fetchpriority="high"></picture>`;
