import { existsSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import config from '../vite.config';
import { Page } from './Page';

const file = (path: string) => new URL(`../${path}`, import.meta.url);
const read = (path: string) => readFileSync(file(path), 'utf8');

const SITE = 'https://gitglobe.yamantakasingh.workers.dev';
const HEADING = 'Find open-source projects near the ones you know';

const source = read('index.html');

/** The page as `vite build` writes it, as far as our own plugin changes it. */
function built(): string {
  const plugin = (config.plugins ?? []).flat().find((p) => p && 'name' in p && p.name === 'site-url');
  const hook = (plugin as unknown as { transformIndexHtml: { order: string; handler: (html: string) => string } })
    .transformIndexHtml;
  // Before Vite reads the head, or it takes `__SITE_URL__/` for a file of its own.
  expect(hook.order).toBe('pre');
  return hook.handler(source);
}

/** The attributes of every `<name ...>` tag in `html`. */
const tags = (name: string, html: string): Record<string, string>[] =>
  [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map(([, attributes]) =>
    Object.fromEntries([...attributes.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]])),
  );

/** `content` of the meta tag with this `name` or `property`. */
const meta = (html: string, key: string) =>
  tags('meta', html).find((t) => t.name === key || t.property === key)?.content;

const links = (html: string, rel: string) => tags('link', html).filter((t) => t.rel === rel);

describe('the head of the page', () => {
  it('names the live address everywhere the placeholder stood', () => {
    const html = built();
    expect(links(html, 'canonical').map((t) => t.href)).toEqual([`${SITE}/`]);
    expect(html).not.toContain('__SITE_URL__');
    expect(links(source, 'canonical').map((t) => t.href)).toEqual(['__SITE_URL__/']);
  });

  it('has a title and a description of a length search results show in full', () => {
    const title = source.match(/<title>(.*?)<\/title>/)?.[1] ?? '';
    const description = meta(source, 'description') ?? '';
    expect(title).toContain('GitGlobe');
    expect(title.length).toBeLessThanOrEqual(60);
    expect(description.length).toBeGreaterThanOrEqual(120);
    expect(description.length).toBeLessThanOrEqual(160);
  });

  it('has Open Graph and Twitter tags that show og.jpg', () => {
    const html = built();
    expect(meta(html, 'og:type')).toBe('website');
    expect(meta(html, 'og:site_name')).toBe('GitGlobe');
    expect(meta(html, 'og:title')).toBe('GitGlobe: a map of open-source projects');
    expect(meta(html, 'og:description')).toBe(meta(html, 'description'));
    expect(meta(html, 'og:url')).toBe(`${SITE}/`);
    expect(meta(html, 'og:image')).toBe(`${SITE}/og.jpg`);
    expect(meta(html, 'og:image:width')).toBe('1200');
    expect(meta(html, 'og:image:height')).toBe('630');
    expect(meta(html, 'og:image:alt')).toContain(HEADING);
    expect(meta(html, 'twitter:card')).toBe('summary_large_image');
    expect(meta(html, 'twitter:image')).toBe(`${SITE}/og.jpg`);
    expect(meta(html, 'twitter:image:alt')).toBe(meta(html, 'og:image:alt'));
  });

  it('describes the site as a WebSite in JSON-LD, with the two people who made it', () => {
    const json = built().match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? '';
    const data = JSON.parse(json);
    expect(data).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'GitGlobe',
      url: `${SITE}/`,
    });
    expect(data.author.map((a: { name: string }) => a.name)).toEqual(['Yashasvi Dabas', 'Mrityunjay Singh']);
    expect(data).not.toHaveProperty('potentialAction');
  });

  it('names icons, a manifest and a share image that are all in public/', () => {
    const named = [
      ...tags('link', source).map((t) => t.href),
      meta(source, 'og:image') ?? '',
    ]
      .map((address) => address.replace('__SITE_URL__', ''))
      .filter((address) => address.startsWith('/') && !address.endsWith('/'));
    expect([...new Set(named)].sort()).toEqual([
      '/apple-touch-icon.png',
      '/icon-192.png',
      '/icon.svg',
      '/og.jpg',
      '/site.webmanifest',
    ]);
    for (const address of named) expect(existsSync(file(`public${address}`)), address).toBe(true);
    expect(links(source, 'manifest').map((t) => t.href)).toEqual(['/site.webmanifest']);
    expect(links(source, 'apple-touch-icon').map((t) => t.href)).toEqual(['/apple-touch-icon.png']);
    expect(links(source, 'icon').map((t) => [t.href, t.type])).toEqual([
      ['/icon.svg', 'image/svg+xml'],
      ['/icon-192.png', 'image/png'],
    ]);
  });

  it('has a web manifest whose icons are the size they say', () => {
    const manifest = JSON.parse(read('public/site.webmanifest'));
    expect(manifest).toMatchObject({
      name: 'GitGlobe',
      start_url: '/',
      background_color: '#050706',
      theme_color: '#050706',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    });
    for (const [name, side] of [['icon-192.png', 192], ['icon-512.png', 512]] as const) {
      // Width and height sit in the first chunk of every PNG.
      const png = readFileSync(file(`public/${name}`));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([side, side]);
    }
  });

  it('asks for the fonts from the script, so that nothing in the head holds up the first paint', () => {
    expect(links(source, 'preconnect').map((t) => t.href)).toEqual([
      'https://fonts.googleapis.com',
      'https://fonts.gstatic.com',
    ]);
    expect(source).toMatch(/<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin/);
    expect(links(source, 'stylesheet')).toEqual([]);
    expect(read('src/main.tsx')).toContain('https://fonts.googleapis.com/css2?family=Lora:wght@400;500&family=Poppins:wght@400;500&display=swap');
    expect(read('src/index.css')).not.toContain('@import');
  });

  it('asks early for the files that the map opens with, in the build only', () => {
    const plugins = (config.plugins ?? []).flat();
    const plugin = plugins.find((p) => p && 'name' in p && p.name === 'preload-opening');
    const { apply, transformIndexHtml } = plugin as unknown as { apply: string; transformIndexHtml: () => { attrs: Record<string, string> }[] };
    expect(apply).toBe('build');
    // `fetch` takes a preloaded file only if both ask in the same way.
    const version = transformIndexHtml()[0]!.attrs.href!.split('?v=')[1];
    expect(version).toMatch(/^[0-9a-f]{10}$/);
    expect(transformIndexHtml().map(({ attrs }) => attrs)).toEqual(
      ['manifest.json', 'band-0.bin.gz', 'band-1.bin.gz'].map((name) => ({ rel: 'preload', as: 'fetch', href: `/tiles/${name}?v=${version}`, crossorigin: 'anonymous', fetchpriority: 'low' })),
    );
    // The code gets the same version, or it would ask for each of these files a second time.
    const versions = plugins.find((p) => p && 'name' in p && p.name === 'tiles-version') as unknown as { apply: string; config: () => { define: Record<string, string> } };
    expect(versions.apply).toBe('build');
    expect(versions.config().define).toEqual({ __TILES_VERSION__: JSON.stringify(version) });
  });

  it('has no inline script but the data block and the one that the security policy names: `seen.test.ts`', () => {
    const inline = tags('script', source).filter((t) => !t.src);
    expect(inline).toEqual([{ type: 'application/ld+json' }, {}]);
  });
});

describe('words without the map', () => {
  const root = source.slice(source.indexOf('<div id="root">'), source.indexOf('src="/src/main.tsx"'));

  it('puts the heading and both links inside #root, behind the loading cover', () => {
    expect(root).toContain(`<h1>${HEADING}</h1>`);
    expect(root).toContain('Projects that do the same work share the same ground.');
    expect(tags('a', root).map((t) => t.href)).toEqual(['/topics/', '/about/']);
    expect(root).toContain('Loading the map');
  });

  it('hides the cover and lets the page scroll when there is no JavaScript', () => {
    const head = source.slice(0, source.indexOf('</head>'));
    const style = head.match(/<noscript>\s*<style>([\s\S]*?)<\/style>\s*<\/noscript>/)?.[1] ?? '';
    expect(style).toMatch(/\.boot-cover\s*\{[^}]*display:\s*none/);
    expect(style).toMatch(/\.boot\s*\{[^}]*visibility:\s*visible/);
    expect(style).toMatch(/html,\s*body,\s*#root\s*\{[^}]*height:\s*auto !important;[^}]*overflow:\s*auto !important/);
  });

  it('gives a browser without WebGL the heading, the advice and the same links', () => {
    // There is no `document` in this test, so the page takes WebGL to be missing.
    const html = renderToStaticMarkup(createElement(Page));
    expect(html).toContain(`<h1>${HEADING}</h1>`);
    expect(html).toContain('WebGL');
    expect(html).toContain('hardware acceleration');
    expect(tags('a', html).map((t) => t.href)).toEqual(['/topics/', '/about/']);
  });
});
