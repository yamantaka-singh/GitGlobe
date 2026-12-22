import type { TileManifest } from '../tile/loader';
import { clusterName } from './clusters';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A topic's name as it appears in an address: 'C++ and Compilers' to 'c-plus-plus-and-compilers'. */
export function slugOf(label: string): string {
  return label
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\+/g, '-plus')
    .replace(/#/g, '-sharp')
    .replace(/(?<!\S)\.(?=[a-z0-9])/g, 'dot-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Address to cluster index, for the clusters that have a name. Throws unless each has its own. */
export function topicSlugs(manifest: TileManifest): ReadonlyMap<string, number> {
  const slugs = new Map<string, number>();
  manifest.clusters.forEach((_, cluster) => {
    const label = clusterName(manifest, cluster);
    if (!label) return;
    const slug = slugOf(label);
    if (!SLUG.test(slug)) throw new Error(`The topic "${label}" cannot be written as an address.`);
    const other = slugs.get(slug);
    if (other !== undefined) {
      throw new Error(`The topics "${clusterName(manifest, other)}" and "${label}" share the address ${slug}.`);
    }
    slugs.set(slug, cluster);
  });
  return slugs;
}
