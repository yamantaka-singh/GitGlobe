// What the pages are made from. Types only: `scripts/build-pages.ts` fills them.

import type { RepoRow } from '../data/repos';

/** A named cluster of the map. */
export interface Topic {
  /** Index into the manifest's clusters. */
  cluster: number;
  label: string;
  slug: string;
  region: string;
  /** The number of its region, which is also that of its land in `globe/palette.ts`. */
  land: number;
  /** Most stars first, then by name. Those no longer on GitHub are left out. */
  projects: readonly RepoRow[];
  /** Cluster indexes of the six nearest named topics, nearest first. */
  near: readonly number[];
  /** The oldest and the newest `checkedAt` of its projects. */
  checked: { from: string; to: string };
}

export interface World {
  /** In cluster order. A topic with no project left on GitHub is not among them. */
  topics: readonly Topic[];
  regions: readonly string[];
  /** Everything on the map, including the ones GitHub no longer has. */
  repositories: number;
  /** The oldest and the newest `checkedAt` of those it still has. */
  checked: { from: string; to: string };
  /** How many of those were last checked on which day, newest first. */
  checks: readonly { day: string; projects: number }[];
}
