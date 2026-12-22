import { SITE_NAME } from '../pages/site';
import { clusterName } from '../repo/clusters';
import { slugOf } from '../repo/slug';
import type { TileManifest } from '../tile/loader';

/** What the map has open: a project by its number, a topic by its cluster, or nothing. */
export type Place = { kind: 'project'; id: number } | { kind: 'topic'; cluster: number } | null;

type Names = readonly (string | undefined)[];

/** Longer than any name on GitHub, or any topic. */
const MAX_VALUE = 200;

/**
 * The place an address names, or null when it names none that the map knows.
 *
 * Anyone can write an address, so its value is only ever compared with known names.
 */
export function readAddress(search: string, names: Names, manifest: TileManifest | null): Place {
  const params = new URLSearchParams(search.slice(search.indexOf('?') + 1));
  const projects = params.getAll('project');
  const topics = params.getAll('topic');
  // Two places in one address: neither is more right than the other.
  if (projects.length + topics.length !== 1) return null;

  const value = projects[0] ?? topics[0];
  if (value === '' || value.length > MAX_VALUE) return null;
  if (topics.length === 1) {
    const cluster = clusterAt(value, manifest);
    return cluster < 0 ? null : { kind: 'topic', cluster };
  }
  const id = projectCalled(value, names);
  return id < 0 ? null : { kind: 'project', id };
}

/** The project that an address asks for, whether it exists or not, or null. */
export function projectAsked(search: string): string | null {
  const params = new URLSearchParams(search);
  const [name, ...more] = params.getAll('project');
  return name && more.length === 0 && !params.has('topic') && name.length <= MAX_VALUE ? name : null;
}

/** The address of a place, from the site's root. '' for no place, or one without a name. */
export function writeAddress(place: Place, names: Names, manifest: TileManifest | null): string {
  if (place?.kind === 'project') {
    const name = names[place.id];
    // The slash stays readable, as in the links on the topic pages.
    return name ? `/?project=${encodeURIComponent(name).replaceAll('%2F', '/')}` : '';
  }
  if (place?.kind === 'topic') {
    const slug = slugOf(clusterName(manifest, place.cluster));
    // Of two topics that share an address, it leads to the first.
    return slug && clusterAt(slug, manifest) === place.cluster ? `/?topic=${slug}` : '';
  }
  return '';
}

/** The page's title while a place is open, or null when the usual one fits. */
export function titleOf(place: Place, names: Names, manifest: TileManifest | null): string | null {
  if (place?.kind === 'project') {
    const name = names[place.id];
    return name ? `${name} | ${SITE_NAME}` : null;
  }
  const topic = place ? clusterName(manifest, place.cluster) : '';
  return topic ? `${topic} neighbourhood | ${SITE_NAME}` : null;
}

/** By its exact name, or else without regard to case, which GitHub ignores too. */
export function projectCalled(value: string, names: Names): number {
  const exact = names.indexOf(value);
  if (exact >= 0) return exact;
  const lower = value.toLowerCase();
  return names.findIndex((name) => name?.toLowerCase() === lower);
}

/** Not `topicSlugs`: that one stops the build over a bad label, and the map must open all the same. */
function clusterAt(slug: string, manifest: TileManifest | null): number {
  return manifest?.clusters.findIndex((_, cluster) => slugOf(clusterName(manifest, cluster)) === slug) ?? -1;
}
