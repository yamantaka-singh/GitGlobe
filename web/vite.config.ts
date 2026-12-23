// `vitest/config` re-exports vite's defineConfig with the `test` key typed.
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Rollup } from 'vite';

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
    {
      // The page's first file is the glass alone. What it asks for next would wait a round
      // trip each: the worker that plays the glass, and the code of the map behind it.
      name: 'preload-map',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler: (_html: string, { bundle = {} }: { bundle?: Rollup.OutputBundle }) => {
          const files = Object.values(bundle);
          const map = files.find((f) => f.type === 'chunk' && f.facadeModuleId?.endsWith('/src/App.tsx'));
          const worker = Object.keys(bundle).find((name) => /\/worker-[\w-]+\.js$/.test(name));
          if (map?.type !== 'chunk' || !worker) throw new Error('The build has no file for the map, or none for the glass.');
          const first = files.find((f) => f.type === 'chunk' && f.isEntry)?.fileName;
          return [worker, ...map.imports.filter((name) => name !== first), map.fileName].map((name) => ({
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
  },
});
