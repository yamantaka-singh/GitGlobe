/** What the build adds to the addresses of the tiles: see `vite.config.ts`. */
declare const __TILES_VERSION__: string | undefined;

const VERSION = typeof __TILES_VERSION__ === 'string' && __TILES_VERSION__ !== '' ? `?v=${__TILES_VERSION__}` : '';

/**
 * The address of a file in `public/tiles`. It names the version of the tiles, so a browser
 * keeps the file for good (`public/_headers`) and asks for it again only when the tiles change.
 */
export const tileUrl = (file: string): string => `${import.meta.env.BASE_URL}tiles/${file}${VERSION}`;
