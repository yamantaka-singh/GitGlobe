import { html, jsonLd, type Html } from './escape';
import { SITE_NAME, SITE_URL } from './site';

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

/**
 * Inline, so that a page needs no other file and no header to look right. The
 * colours and type are those of `:root` in `src/index.css`.
 */
const STYLE = html`<style>
:root {
  --space: #050706;
  --base: #1b1f1e;
  --text: #f6f2ea;
  --text-2: #b3bab6;
  --accent: #ff9152;
  --accent-press: #ffa873;
  --on-accent: #1e0f06;
  --float: inset 1px 1px 1px rgb(255 255 255 / 0.1), inset -1px -1px 2px rgb(0 0 0 / 0.4), 0 10px 30px rgb(0 0 0 / 0.5);
  --head: Poppins, Arial, sans-serif;
  --body: Lora, Georgia, serif;
  color-scheme: dark;
}
* { box-sizing: border-box; }
body {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  margin: 0;
  padding: 0 max(20px, env(safe-area-inset-right)) 0 max(20px, env(safe-area-inset-left));
  background: var(--space);
  color: var(--text);
  font: 400 17px/1.6 var(--body);
  font-variant-numeric: lining-nums;
  overflow-wrap: anywhere;
}
header, main, footer { width: 100%; max-width: 44rem; margin: 0 auto; }
main { flex: 1; }
h1, h2, h3 { margin: 0; font-family: var(--head); font-weight: 500; line-height: 1.25; text-wrap: balance; }
h1 { font-size: clamp(30px, 6vw, 44px); }
h2 { margin-top: 48px; font-size: 22px; }
h3 { font-size: 17px; }
p { margin: 12px 0 0; text-wrap: pretty; }
ol { margin: 0; padding: 0; list-style: none; }
a { color: inherit; text-underline-offset: 3px; }
:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
header, footer { font: 400 15px/20px var(--head); }
header ol, footer { display: flex; flex-wrap: wrap; column-gap: 20px; }
header { padding: max(8px, env(safe-area-inset-top)) 0 32px; }
header li { padding: 12px 0; color: var(--text-2); }
header li + li::before { content: "/"; margin-right: 20px; }
header a, footer a { display: inline-block; padding: 12px 0; }
header li a { padding: 0; color: var(--text); }
header .home { font-weight: 500; text-decoration: none; }
footer { margin-top: 56px; padding-bottom: max(24px, env(safe-area-inset-bottom)); color: var(--text-2); }
.muted { color: var(--text-2); }
.actions { display: flex; flex-wrap: wrap; gap: 16px; margin-top: 28px; }
.btn {
  display: inline-flex;
  align-items: center;
  min-height: 48px;
  padding: 0 20px;
  font: 400 15px/20px var(--head);
  text-decoration: none;
  background: var(--base);
  border: 1px solid transparent;
  border-radius: 16px;
  box-shadow: var(--float);
}
.btn:hover { color: var(--accent); }
.btn--primary, .btn--primary:hover { color: var(--on-accent); background: var(--accent); font-weight: 500; }
.btn--primary:hover { background: var(--accent-press); }
.facts { display: grid; gap: 20px 32px; margin: 32px 0 0; }
.facts dt { font: 400 14px/20px var(--head); color: var(--text-2); }
.facts dd { margin: 4px 0 0; }
.project { padding: 16px 0; }
.project p { margin-top: 4px; }
.project h3 a { display: inline-block; padding: 8px 0; }
body:has(.lost) > * { max-width: 72rem; }
.lost { display: grid; align-items: center; gap: 24px; }
.lost svg { display: block; width: 100%; max-width: 560px; margin: 0 auto; }
@media (min-width: 600px) {
  .facts { grid-template-columns: 1fr 1fr; }
}
@media (min-width: 720px) {
  .lost { grid-template-columns: 1fr 1.1fr; }
}
@media (max-height: 500px) {
  header { padding-bottom: 0; }
  h1 { font-size: 30px; }
  .lost svg { max-width: 300px; }
}
</style>`;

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

function trail(crumbs: PageParts['crumbs']): Html {
  const home = html`<a class="home" href="/">${SITE_NAME}</a>`;
  if (crumbs.length === 0) return home;
  const items = crumbs.map(({ name, path }, i) => {
    if (i === crumbs.length - 1) return html`<li aria-current="page">${name}</li>`;
    return i === 0 ? html`<li>${home}</li>` : html`<li><a href="${path}">${name}</a></li>`;
  });
  return html`<nav aria-label="Breadcrumb"><ol>${items}</ol></nav>`;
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

export function renderPage(parts: PageParts): string {
  const { title, crumbs, data, body } = parts;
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
<header>${trail(crumbs)}</header>
${body}
<footer><a href="/">Open the map</a><a href="/topics/">All topics</a></footer>
</body>
</html>
`.html;
}
