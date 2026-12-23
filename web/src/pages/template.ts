import { COUNTER_SETTINGS, COUNTER_URL } from './counter';
import { html, jsonLd, type Html } from './escape';
import { SITE_NAME, SITE_URL } from './site';
import { STYLE } from './style';

export interface PageParts {
  /** `/topics/kubernetes/`, or null for the 404 page, which has no address of its own. */
  path: string | null;
  /** Plain text, as is `description`. The template escapes both. */
  title: string;
  description: string;
  /** From the map down to this page, which comes last. */
  crumbs: readonly { name: string; path: string }[];
  /** JSON-LD. The template adds the breadcrumbs itself. */
  data: readonly object[];
  body: Html;
}

const breadcrumbs = (crumbs: PageParts['crumbs']): object => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map(({ name, path }, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name,
    item: SITE_URL + path,
  })),
});

/** The steps down to a page, for one that lies deeper than the bar at the top leads. */
export const trail = (crumbs: PageParts['crumbs']): Html =>
  html`<nav class="trail" aria-label="Breadcrumb"><ol>${crumbs.map(({ name, path }, i) =>
    i === crumbs.length - 1
      ? html`<li aria-current="page">${name}</li>`
      : html`<li><a href="${path}">${name}</a></li>`,
  )}</ol></nav>`;

const PLACES = [
  { name: 'Topics', path: '/topics/' },
  { name: 'About', path: '/about/' },
] as const;

/** A topic lies under Topics, so that place is lit there too. Only the page itself is "page". */
function bar(path: string | null): Html {
  return html`<header class="bar"><a class="home" href="/">${SITE_NAME}</a><nav class="places" aria-label="Site">${PLACES.map((place) => {
    const current = path === place.path ? html` aria-current="page"` : path?.startsWith(place.path) ? html` aria-current="true"` : html``;
    return html`<a href="${place.path}"${current}>${place.name}</a>`;
  })}</nav></header>`;
}

/** Tags for search engines and link previews. The 404 page asks to stay out of both. */
function forRobots({ path, title, description }: PageParts): Html {
  if (path === null) return html`<meta name="robots" content="noindex">`;
  return html`<meta name="description" content="${description}">
<link rel="canonical" href="${SITE_URL + path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${SITE_URL + path}">
<meta property="og:image" content="${SITE_URL}/og.jpg">
<meta name="twitter:card" content="summary_large_image">`;
}

/** Counts the page view, after everything else. Not on the 404 page, which stands for no page. */
const counter = (path: string | null): Html =>
  path === null ? html`` : html`<script defer src="${COUNTER_URL}" data-cf-beacon="${COUNTER_SETTINGS}"></script>`;

export function renderPage(parts: PageParts): string {
  const { path, title, crumbs, data, body } = parts;
  const structured = [...(crumbs.length > 0 ? [breadcrumbs(crumbs)] : []), ...data];
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#050706">
<title>${title}</title>
${forRobots(parts)}
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lora:wght@400;500&amp;family=Poppins:wght@400;500&amp;display=swap">
${STYLE}
${structured.map(jsonLd)}
</head>
<body>
${bar(path)}
${body}
<footer><a href="/">Open the map</a><a href="/topics/">All topics</a><a href="/about/">About</a></footer>
${counter(path)}
</body>
</html>
`.html;
}
