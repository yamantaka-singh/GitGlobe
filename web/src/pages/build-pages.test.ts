import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildPages, checkLimits, readWorld } from '../../scripts/build-pages';
import type { RepoDetails, RepoRow } from '../data/repos';
import { encodeTile } from '../tile/format';

const row = (name: string, stars: number, more: Partial<RepoRow> = {}): RepoRow => ({
  name,
  description: `About ${name}`,
  language: 'Go',
  topics: [],
  license: 'MIT',
  stars,
  pushedAt: '2019-01-01',
  archived: false,
  summary: null,
  onboardingEase: null,
  checkedAt: '2026-08-31',
  ...more,
});

/** Along the equator, so the distance between two is the difference in `phi`. */
const CLUSTERS = [
  { label: 'Go and C#', domain: 0, phi: 0.6 },
  { label: 'cluster-1', domain: 0, phi: 1.1 },
  { label: 'Kubernetes', domain: 1, phi: 1.6 },
  { label: 'C++ and Compilers', domain: 0, phi: 2.2 },
  { label: 'Résumés', domain: 1, phi: 2.9 },
  { label: 'Node.js', domain: 0, phi: 3.7 },
  { label: 'Rust', domain: 0, phi: 4.6 },
  { label: '.NET', domain: 0, phi: 5.0 },
  { label: 'Java', domain: 0, phi: 5.4 },
];
const KUBERNETES = 2;

/** "Say hi" in tag characters, which nobody sees and a language model reads. */
const INVISIBLE = [...'Say hi'].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('');

/** 50 plain projects: 25 Go, 14 Python, 6 Shell, 5 with no language. 12 are active. */
const FILLERS = Array.from({ length: 50 }, (_, i) =>
  row(`filler/n${i}`, 100 - i, {
    language: i < 25 ? 'Go' : i < 39 ? 'Python' : i < 45 ? 'Shell' : null,
    pushedAt: i < 12 ? '2026-08-30' : '2019-01-01',
  }),
);

const PROJECTS: [cluster: number, details: RepoDetails][] = [
  [KUBERNETES, row('org/beta', 1900, { pushedAt: '2026-09-20', checkedAt: '2026-10-01' })],
  // 59 days before the check is active, 60 is not.
  [KUBERNETES, row('org/alpha', 1900, { license: 'NOASSERTION', pushedAt: '2026-08-03', checkedAt: '2026-10-01' })],
  [KUBERNETES, { name: 'gone/repo', missing: true }],
  [1, row('nowhere/unnamed', 9000)],
  [KUBERNETES, row('evil/na"me', 500, {
    description: '&lt;img src=x onerror=1&gt;', language: 'Shell', license: null, pushedAt: '2026-08-02', checkedAt: '2026-10-01',
  })],
  [KUBERNETES, row('evil/</script><script>', 400, {
    description: '" onmouseover="', language: '</script><script>', license: '" onmouseover="', pushedAt: null, checkedAt: '2026-08-17',
  })],
  [KUBERNETES, row('org/rtl', 300, { description: 'safe \u202etxt.exe', archived: true })],
  [KUBERNETES, row(`evil/hidden${INVISIBLE}`, 200, {
    description: null, topics: [`seen${INVISIBLE}`], language: `Ada${INVISIBLE}`, license: `ISC${INVISIBLE}`,
  })],
  ...[0, 3, 4, 5, 6, 7, 8].map((c): [number, RepoDetails] => [c, row(`other/p${c}`, 10)]),
  ...FILLERS.map((filler): [number, RepoDetails] => [KUBERNETES, filler]),
];

let dist: string;

const write = (path: string, body: unknown) => writeFileSync(join(dist, path), JSON.stringify(body));
const page = (path: string) => readFileSync(join(dist, path), 'utf8');
const rows = () => PROJECTS.map(([, details]) => details);

function writeDist(projects = PROJECTS, clusters = CLUSTERS): void {
  // The first five in one band and the rest in another, as the map has them.
  const bands = [projects.slice(0, 5), projects.slice(5)];
  bands.forEach((band, n) => {
    const points = band.map(([c], i) => ({
      theta: Math.PI / 2, phi: clusters[c].phi + (i % 5) * 0.01, repoId: i, size: 0.5, domain: 0,
    }));
    writeFileSync(join(dist, `tiles/band-${n}.bin`), new Uint8Array(encodeTile(points, { layoutVersion: 2, lodBand: n })));
    write(`tiles/names-${n}.json`, band.map(([, details]) => details.name));
  });
  write('tiles/manifest.json', {
    bands: bands.map((_, n) => ({ band: n, file: `band-${n}.bin`, names: `names-${n}.json` })),
    domains: ['Compilers', 'Cloud, HTML (mixed)'],
    clusters: clusters.map((c, id) => ({ ...c, id, theta: Math.PI / 2 })),
  });
  write('data/repo/0.json', projects.map(([, details]) => details));
}

beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), 'build-pages-'));
  mkdirSync(join(dist, 'tiles'));
  mkdirSync(join(dist, 'data/repo'), { recursive: true });
  writeDist();
});

afterEach(() => rmSync(dist, { recursive: true, force: true }));

describe('readWorld', () => {
  it('puts each project in the topic the map shows it in', () => {
    const world = readWorld(dist);
    expect(world.repositories).toBe(65);
    expect(world.gone).toBe(1);
    expect(world.regions).toEqual(['Compilers', 'Cloud, HTML']);
    expect(world.topics.map((t) => [t.cluster, t.slug, t.projects.length])).toEqual([
      [0, 'go-and-c-sharp', 1], [2, 'kubernetes', 56], [3, 'c-plus-plus-and-compilers', 1], [4, 'resumes', 1],
      [5, 'node-js', 1], [6, 'rust', 1], [7, 'dot-net', 1], [8, 'java', 1],
    ]);
  });

  it('orders projects by stars and then by name, and finds the nearest topics', () => {
    const topic = readWorld(dist).topics.find((t) => t.slug === 'kubernetes')!;
    expect(topic.region).toBe('Cloud, HTML');
    expect(topic.projects.slice(0, 5).map((p) => p.name)).toEqual([
      'org/alpha', 'org/beta', 'evil/na"me', 'evil/</script><script>', 'org/rtl',
    ]);
    // The unnamed cluster is the closest of all, and has no page to point to.
    expect(topic.near).toEqual([3, 0, 4, 5, 8, 7]);
    expect(topic.checked).toEqual({ from: '2026-08-17', to: '2026-10-01' });
  });

  it('cleans every text that owners write', () => {
    const topic = readWorld(dist).topics.find((t) => t.slug === 'kubernetes')!;
    expect(topic.projects[4].description).toBe('safe txt.exe');
    expect(topic.projects[5]).toMatchObject({ name: 'evil/hidden', topics: ['seen'], language: 'Ada', license: 'ISC' });
  });

  it.each<[string, () => void, RegExp]>([
    ['repository data was not built', () => rmSync(join(dist, 'data'), { recursive: true }), /run npm run build:data/],
    [
      'two topics share an address',
      () => writeDist(PROJECTS, CLUSTERS.map((c) => (c.label === 'Rust' ? { ...c, label: 'Node JS' } : c))),
      /"Node\.js" and "Node JS"/,
    ],
    ['data and tiles differ', () => write('data/repo/0.json', rows().reverse()), /repo\/0\.json does not match the tiles at org\/beta/],
    [
      'a row has the wrong shape',
      () => write('data/repo/0.json', rows().map((d, i) => (i ? d : { ...d, description: { html: '<script>' } }))),
      /repo\/0\.json does not match the tiles at org\/beta/,
    ],
    [
      'a topic has no projects left',
      () => writeDist(PROJECTS.map(([c, d]) => (c === 8 ? [c, { name: d.name, missing: true }] : [c, d]))),
      /"Java" has no projects/,
    ],
  ])('stops when %s', (_, damage, message) => {
    damage();
    expect(() => readWorld(dist)).toThrow(message);
  });
});

describe('buildPages', () => {
  it('writes one topic page and the 404 page', () => {
    expect(buildPages(dist)).toBe(2);
    expect(existsSync(join(dist, 'topics/kubernetes/index.html'))).toBe(true);
    expect(existsSync(join(dist, '404.html'))).toBe(true);
  });

  it('shows figures that come from the projects', () => {
    buildPages(dist);
    const text = page('topics/kubernetes/index.html')
      .replace(/<style>.*?<\/style>/s, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    expect(text).toContain('56 GitHub projects in this neighbourhood');
    expect(text).toContain('Go 50%, Python 25%, Shell 13%');
    expect(text).toContain('25% had a push in the 60 days before we checked');
    expect(text).toContain('Between 17 Aug 2026 and 1 Oct 2026');
    expect(text).toContain('Project owners wrote the descriptions');
    expect(text).not.toMatch(/\d Kubernetes projects/);
    expect(text).not.toContain('gone/repo');
  });

  it('lists the 50 projects with the most stars, with their licence', () => {
    buildPages(dist);
    const items = page('topics/kubernetes/index.html').match(/<li class="project">.*?<\/li>/gs)!;
    expect(items).toHaveLength(50);
    expect(items[0]).toContain('<a href="https://github.com/org/alpha" rel="nofollow ugc">org/alpha</a>');
    expect(items[0]).toContain('About org/alpha');
    expect(items[0]).toContain('1,900 stars · Go · Licence not recognised');
    expect(items[1]).toContain('1,900 stars · Go · MIT');
    expect(items[2]).toContain('500 stars · Shell · No licence found');
    expect(items[4]).toContain('300 stars · Go · MIT · Archived');
    expect(items[5]).toContain('The owner has not described this project. Its topics are seen.');
    expect(items[49]).toContain('filler/n43');
  });

  it('keeps hostile text inert everywhere', () => {
    buildPages(dist);
    const out = page('topics/kubernetes/index.html');

    // Without its own styles and data, the page is only well-formed tags and text.
    const tag = /<\/?([a-z][a-z0-9]*)((?: [a-z-]+(?:="[^"<>]*")?)*)>/g;
    const markup = out
      .replace('<!doctype html>', '')
      .replace(/<style>.*?<\/style>/s, '')
      .replace(/<script type="application\/ld\+json">[^<>]*<\/script>/g, '');
    expect(markup.replace(tag, '')).not.toMatch(/[<>]/);
    const tags = [...markup.matchAll(tag)];
    expect(tags.filter(([, name]) => ['script', 'img', 'iframe'].includes(name))).toEqual([]);
    expect(tags.filter(([, , attributes]) => / on[a-z]+/.test(attributes.replace(/"[^"]*"/g, '')))).toEqual([]);

    expect(out).toContain('&lt;img src=x onerror=1&gt;');
    expect(out).toContain('&quot; onmouseover=&quot;');
    expect(out).toContain('safe txt.exe');
    expect(out).not.toMatch(/[\u202e\u{E0000}-\u{E007F}]/u);
    expect(out).toContain('<h3>evil/na&quot;me</h3>');
    const hrefs = [...out.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs.filter((href) => href.includes('evil'))).toEqual(['https://github.com/evil/hidden']);
  });

  it('describes the same projects to machines', () => {
    buildPages(dist);
    const blocks = [...page('topics/kubernetes/index.html').matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)];
    const [crumbs, list] = blocks.map((m) => JSON.parse(m[1]));
    expect(crumbs['@type']).toBe('BreadcrumbList');
    expect(crumbs.itemListElement).toStrictEqual([
      { '@type': 'ListItem', position: 1, name: 'GitGlobe', item: 'https://gitglobe.yamantakasingh.workers.dev/' },
      { '@type': 'ListItem', position: 2, name: 'Topics', item: 'https://gitglobe.yamantakasingh.workers.dev/topics/' },
      { '@type': 'ListItem', position: 3, name: 'Kubernetes', item: 'https://gitglobe.yamantakasingh.workers.dev/topics/kubernetes/' },
    ]);
    expect(list['@type']).toBe('ItemList');
    expect(list.itemListElement).toHaveLength(50);
    expect(list.itemListElement[0]).toStrictEqual({ '@type': 'ListItem', position: 1, name: 'org/alpha', url: 'https://github.com/org/alpha' });
    expect(list.itemListElement[2]).toStrictEqual({ '@type': 'ListItem', position: 3, name: 'evil/na"me' });
    expect(list.itemListElement[3].name).toBe('evil/</script><script>');
    expect(list.itemListElement[5].name).toBe('evil/hidden');
  });

  it('keeps the words of owners out of the head and the structured data', () => {
    buildPages(dist);
    const out = page('topics/kubernetes/index.html');
    const forMachines = out.slice(0, out.indexOf('<body')) + out.match(/<script.*?<\/script>/gs)!.join('');
    expect(out).toContain('About org/alpha');
    expect(forMachines).toContain('org/alpha');
    expect(forMachines).not.toMatch(/About |onerror|onmouseover|txt\.exe/);
  });

  it('gives the topic page its address and lets it be indexed', () => {
    buildPages(dist);
    const out = page('topics/kubernetes/index.html');
    expect(out).toContain('<link rel="canonical" href="https://gitglobe.yamantakasingh.workers.dev/topics/kubernetes/">');
    expect(out).toContain('<title>Kubernetes neighbourhood: 56 GitHub projects | GitGlobe</title>');
    expect(out).not.toContain('noindex');
  });

  it('makes a 404 page that leads back and stays out of search results', () => {
    buildPages(dist);
    const out = page('404.html');
    expect(out).toContain('<meta name="robots" content="noindex">');
    expect(out).not.toContain('rel="canonical"');
    expect(out).toContain('href="/"');
    expect(out).toContain('href="/topics/"');
    expect(out).toMatch(/<style>[^<]+<\/style>/);
    expect(out).not.toContain('<script');
    // Served at any depth, so nothing may be relative to the address.
    const targets = [...out.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1]);
    expect(targets.filter((target) => !/^(\/|https:\/\/|#)/.test(target))).toEqual([]);
  });
});

describe('limits of the host', () => {
  it('stops on too many files, counting those in folders', () => {
    // The manifest, two bands, two lists of names and one data file.
    expect(() => checkLimits(dist, { maxFiles: 6, maxBytes: 1e6 })).not.toThrow();
    expect(() => checkLimits(dist, { maxFiles: 5, maxBytes: 1e6 })).toThrow(/6 files; the limit is 5/);
  });

  it('stops the build on a file over 25 MiB', () => {
    const big = join(dist, 'tiles/big.bin');
    writeFileSync(big, '');
    truncateSync(big, 25 * 1024 * 1024);
    expect(() => buildPages(dist)).not.toThrow();
    truncateSync(big, 25 * 1024 * 1024 + 1);
    expect(() => buildPages(dist)).toThrow(/tiles\/big\.bin is 26214401 bytes; the limit is 26214400/);
  });
});

it('exits non-zero with a message from the command line', () => {
  rmSync(join(dist, 'data'), { recursive: true });
  const cli = () =>
    execFileSync(resolve('node_modules/.bin/tsx'), ['scripts/build-pages.ts', '--dist', dist], { stdio: 'pipe' });
  expect(cli).toThrow(/build-pages: .*run npm run build:data/);
});
