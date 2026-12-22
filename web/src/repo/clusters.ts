import type { TileManifest } from '../tile/loader';

/** What `npm run name:clusters` leaves when it has not been run. */
const UNNAMED = /^cluster-\d+$/;

/** A cluster's name, or '' when it has none worth showing. */
export function clusterName(manifest: TileManifest | null, cluster: number): string {
  const label = manifest?.clusters[cluster]?.label ?? '';
  return UNNAMED.test(label) ? '' : label;
}
