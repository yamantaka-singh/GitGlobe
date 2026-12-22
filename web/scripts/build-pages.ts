/**
 * Writes what needs no JavaScript into `dist/`, after `vite build`: a page for
 * each named topic, the topic index, the about page, `404.html`, and the sitemap,
 * `robots.txt` and `llms.txt`.
 *
 *     npx tsx scripts/build-pages.ts [--dist dir]
 *
 * Everything comes from the files the map itself loads, so page and map agree.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { ROWS_PER_FILE, type RepoDetails, type RepoRow } from '../src/data/repos';
import { isRepoDetails } from '../src/data/row';
import { aboutPage } from '../src/pages/about';
import { llms, robots, sitemap } from '../src/pages/crawlers';
import { plain } from '../src/pages/escape';
import { notFoundPage } from '../src/pages/notFound';
import { topicIndex } from '../src/pages/topicIndex';
import { topicPage } from '../src/pages/topicPage';
import type { Topic, World } from '../src/pages/world';
import { topicSlugs } from '../src/repo/slug';
import { decodeTile } from '../src/tile/format';
import { gather, prepareCentres, type Centre } from '../src/tile/gather';
import type { TileManifest } from '../src/tile/loader';
import { LIMITS, readNames } from './build-data';

const HERE = dirname(fileURLToPath(import.meta.url));

const NEAREST = 6;

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

/** The one place where text by project owners comes in, so the one place that cleans it. */
function clean(row: RepoRow): RepoRow {
  const orNull = (text: string | null) => (text === null ? null : plain(text));
  return {
    ...row,
    name: plain(row.name),
    description: orNull(row.description),
    language: orNull(row.language),
    topics: row.topics.map(plain),
    license: orNull(row.license),
    summary: orNull(row.summary),
  };
}

/** Rows in ordinal order, each checked against the name the tiles have for it. */
function readRows(dist: string, names: readonly string[]): RepoDetails[] {
  const dir = join(dist, 'data/repo');
  if (!existsSync(dir)) throw new Error(`${dir} is missing: run npm run build:data, then build again.`);
  return Array.from({ length: Math.ceil(names.length / ROWS_PER_FILE) }, (_, n) => {
    const rows = readJson(join(dir, `${n}.json`)) as unknown[];
    return names.slice(n * ROWS_PER_FILE, (n + 1) * ROWS_PER_FILE).map((name, i) => {
      const row = rows[i];
      if (!isRepoDetails(row) || row.name !== name) {
        throw new Error(`data/repo/${n}.json does not match the tiles at ${name}: run npm run build:data.`);
      }
      return row;
    });
  }).flat();
}

/** The cluster of every project, by ordinal. The map decides it with the same `gather`. */
function readClusters(tiles: string, manifest: TileManifest): number[] {
  const centres = prepareCentres(manifest.clusters);
  return manifest.bands.flatMap(({ file }) => {
    // A copy, because a small file is a view into a buffer that Node shares.
    const bytes = new Uint8Array(readFileSync(join(tiles, file)));
    return [...gather(decodeTile(bytes.buffer), centres)];
  });
}

/** The cosine of the angle between two places: larger is nearer. */
const closeness = (a: Centre, b: Centre): number =>
  Math.cos(a.theta) * Math.cos(b.theta) + Math.sin(a.theta) * Math.sin(b.theta) * Math.cos(a.phi - b.phi);

const byStars = (a: RepoRow, b: RepoRow): number => b.stars - a.stars || (a.name < b.name ? -1 : 1);

function checkedRange(projects: readonly RepoRow[]): World['checked'] {
  const days = projects.map((project) => project.checkedAt).sort();
  return { from: days[0], to: days[days.length - 1] };
}

function checksByDay(projects: readonly RepoRow[]): World['checks'] {
  const counts = new Map<string, number>();
  for (const { checkedAt } of projects) counts.set(checkedAt, (counts.get(checkedAt) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => (a < b ? 1 : -1)).map(([day, count]) => ({ day, projects: count }));
}

export function readWorld(dist: string): World {
  const tiles = join(dist, 'tiles');
  const manifest = readJson(join(tiles, 'manifest.json')) as TileManifest;
  const slugs = topicSlugs(manifest);
  const names = readNames(tiles);
  const rows = readRows(dist, names);
  const clusterOf = readClusters(tiles, manifest);
  if (clusterOf.length !== names.length) {
    throw new Error(`The tiles hold ${clusterOf.length} projects and ${names.length} names.`);
  }

  const projects = manifest.clusters.map((): RepoRow[] => []);
  rows.forEach((row, ordinal) => {
    if (!row.missing) projects[clusterOf[ordinal]].push(clean(row));
  });
  const regions = manifest.domains.map((name) => plain(name.replace(' (mixed)', '')));
  // A topic with nothing left has no page. It must not stop the daily deploy.
  const listed = [...slugs].filter(([, cluster]) => projects[cluster].length > 0);
  const named = listed.map(([, cluster]) => cluster);

  const topics = listed.map(([slug, cluster]): Topic => {
    const here = manifest.clusters[cluster];
    const own = projects[cluster].sort(byStars);
    const nearness = (other: number) => closeness(here, manifest.clusters[other]);
    return {
      cluster,
      label: plain(here.label),
      slug,
      region: regions[here.domain],
      land: here.domain,
      projects: own,
      near: named
        .filter((other) => other !== cluster)
        .sort((a, b) => nearness(b) - nearness(a))
        .slice(0, NEAREST),
      checked: checkedRange(own),
    };
  });
  const present = projects.flat();
  return {
    topics,
    regions,
    repositories: rows.length,
    gone: rows.length - present.length,
    checked: checkedRange(present),
    checks: checksByDay(present),
  };
}

/** Stops before the host would, and says which limit it was. */
export function checkLimits(dist: string, { maxFiles, maxBytes }: typeof LIMITS = LIMITS): void {
  const files = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  if (files.length > maxFiles) {
    throw new Error(`${dist} holds ${files.length} files; the limit is ${maxFiles}.`);
  }
  for (const file of files) {
    const { size } = statSync(file);
    if (size > maxBytes) throw new Error(`${relative(dist, file)} is ${size} bytes; the limit is ${maxBytes}.`);
  }
}

/** Returns the number of files written. */
export function buildPages(dist: string): number {
  const world = readWorld(dist);
  const byCluster = new Map(world.topics.map((topic) => [topic.cluster, topic]));
  const files: [path: string, body: string][] = [
    ...world.topics.map((topic): [string, string] => [
      `topics/${topic.slug}/index.html`,
      topicPage(topic, topic.near.map((cluster) => byCluster.get(cluster)!)),
    ]),
    ['topics/index.html', topicIndex(world)],
    ['about/index.html', aboutPage(world)],
    ['404.html', notFoundPage()],
    ['sitemap.xml', sitemap(world.topics)],
    ['robots.txt', robots()],
    ['llms.txt', llms(world)],
  ];
  // Topics come and go with the names of the clusters, so none from an earlier run stays.
  rmSync(join(dist, 'topics'), { recursive: true, force: true });
  for (const [path, body] of files) {
    mkdirSync(dirname(join(dist, path)), { recursive: true });
    writeFileSync(join(dist, path), body);
  }
  checkLimits(dist);
  return files.length;
}

function main(): void {
  try {
    const { values } = parseArgs({
      options: { dist: { type: 'string', default: resolve(HERE, '../dist') } },
    });
    console.log(`Wrote ${buildPages(values.dist)} files to ${values.dist}`);
  } catch (error) {
    console.error(`build-pages: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
