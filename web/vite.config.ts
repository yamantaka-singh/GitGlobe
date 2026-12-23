// `vitest/config` re-exports vite's defineConfig with the `test` key typed.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Rollup } from 'vite';

import { SITE_URL } from './src/pages/site';

/** Changes with any of the tiles. The browser keeps a tile under this version for a day. */
function tilesVersion(): string {
  const folder = new URL('./public/tiles/', import.meta.url);
  if (!existsSync(folder)) return '';
  const hash = createHash('sha256');
  for (const name of readdirSync(folder).sort()) hash.update(name).update(readFileSync(new URL(name, folder)));
  return hash.digest('hex').slice(0, 10);
}
const TILES_VERSION = tilesVersion();

export default defineConfig({
  plugins: [
    react(),
    {
      // The dev server must not have old tiles kept, so there the addresses have no version.
      name: 'tiles-version',
      apply: 'build',
      config: () => ({ define: { __TILES_VERSION__: JSON.stringify(TILES_VERSION) } }),
    },
    {
      name: 'site-url',
      transformIndexHtml: {
        order: 'pre',
        handler: (html: string) => html.replaceAll('__SITE_URL__', SITE_URL),
      },
    },
    {
      // What the map opens with, asked for together with the script and not after it.
      // The packed files exist in the build only. The weakest phones do not draw band 1,
      // but the head cannot know that, and everyone else gains a round trip. The pictures of
      // the start go first: the map is made after them.
      name: 'preload-opening',
      apply: 'build',
      transformIndexHtml: () =>
        ['manifest.json', 'band-0.bin.gz', 'band-1.bin.gz'].map((file) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'fetch', href: `/tiles/${file}?v=${TILES_VERSION}`, crossorigin: 'anonymous', fetchpriority: 'low' },
          injectTo: 'head' as const,
        })),
    },
    {
      // The page's first file is the loading screen alone. What it asks for next, the code
      // of the map behind it, would wait a round trip.
      name: 'preload-map',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler: (_html: string, { bundle = {} }: { bundle?: Rollup.OutputBundle }) => {
          const files = Object.values(bundle);
          const map = files.find((f) => f.type === 'chunk' && f.facadeModuleId?.endsWith('/src/App.tsx'));
          if (map?.type !== 'chunk') throw new Error('The build has no file for the map.');
          const first = files.find((f) => f.type === 'chunk' && f.isEntry)?.fileName;
          return [...map.imports.filter((name) => name !== first), map.fileName].map((name) => ({
            tag: 'link',
            attrs: { rel: 'modulepreload', crossorigin: true, href: `/${name}` },
            injectTo: 'head' as const,
          }));
        },
      },
    },
  ],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        // three is ~600KB on its own and changes far less often than app code.
        manualChunks: { three: ['three'] },
      },
    },
  },
  server: {
    headers: {
      // Tiles are versioned by layout, but during dev we just want the browser
      // to re-fetch after `npm run gen:world`.
      'Cache-Control': 'no-store',
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'starter/**/*.test.ts'],
    // Two tests work through a whole table. On a busy machine that takes more than the usual 5 seconds.
    testTimeout: 20_000,
  },
});
