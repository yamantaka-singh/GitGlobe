/**
 * Names the map's clusters after what their projects say they are about.
 *
 *   npm run name:clusters
 *
 * Reads the topics that owners put on their repositories, finds the ones a
 * cluster has far more of than the rest of the map, and writes the result to
 * `label` in the tile manifest. Run it after every pipeline build, which leaves
 * the labels as `cluster-0`, `cluster-1` and so on. Only labels change.
 */
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

import { nameClusters, type TopicCounts } from '../src/data/cluster-names';
import { decodeTile } from '../src/tile/format';
import { gather, prepareCentres } from '../src/tile/gather';
import type { TileManifest } from '../src/tile/loader';

const path = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const MANIFEST = path('public/tiles/manifest.json');

const text = readFileSync(MANIFEST, 'utf8');
const manifest = JSON.parse(text) as TileManifest;
const centres = prepareCentres(manifest.clusters);

const clusterOf = new Map<string, number>();
for (const band of manifest.bands) {
  if (!band.names) throw new Error(`Band ${band.band} has no names, so its projects cannot be matched.`);
  const file = readFileSync(path(`public/tiles/${band.file}`));
  const tile = decodeTile(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  const names = JSON.parse(readFileSync(path(`public/tiles/${band.names}`), 'utf8')) as string[];
  gather(tile, centres).forEach((c, i) => clusterOf.set(names[i], c));
}

const counts: TopicCounts[] = manifest.clusters.map((c) => ({
  region: manifest.domains[c.domain],
  size: 0,
  topics: new Map(),
}));
const lines = createInterface({ input: createReadStream(path('data/snapshot.jsonl.gz')).pipe(createGunzip()) });
for await (const line of lines) {
  const row = JSON.parse(line) as { name?: string; topics?: string[]; language?: string | null };
  const cluster = row.name === undefined ? undefined : clusterOf.get(row.name);
  if (cluster === undefined) continue;
  const c = counts[cluster];
  c.size++;
  for (const t of new Set(row.topics ?? [])) c.topics.set(t, (c.topics.get(t) ?? 0) + 1);
}

const labels = nameClusters(counts);
manifest.clusters.forEach((c, i) => {
  // The form the pipeline uses, which the site knows not to show.
  c.label = labels[i] || `cluster-${i}`;
});
// Keep the file's own layout: the pipeline writes it on one line or indented.
writeFileSync(MANIFEST, JSON.stringify(manifest, null, text.includes('\n  ') ? 2 : undefined) + (text.endsWith('\n') ? '\n' : ''));
if (process.argv.includes('--print')) labels.forEach((l, i) => console.log(i, manifest.domains[manifest.clusters[i].domain].slice(0, 12), '|', l));
console.log(`Named ${labels.filter(Boolean).length} of ${labels.length} clusters.`);
