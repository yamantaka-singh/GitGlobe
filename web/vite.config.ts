// `vitest/config` re-exports vite's defineConfig with the `test` key typed.
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

import { SITE_URL } from './src/pages/site';

export default defineConfig({
  plugins: [
    react(),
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
      // but the head cannot know that, and everyone else gains a round trip.
      name: 'preload-opening',
      apply: 'build',
      transformIndexHtml: () =>
        ['manifest.json', 'band-0.bin.gz', 'band-1.bin.gz'].map((file) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'fetch', href: `/tiles/${file}`, crossorigin: 'anonymous' },
          injectTo: 'head' as const,
        })),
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
    include: ['src/**/*.test.ts'],
  },
});
