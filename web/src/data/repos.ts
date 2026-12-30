// Repository details, served as static files of 100 rows in ordinal order.

import { cached, fetchJson } from './fetch';

export interface RepoRow {
  name: string;
  missing?: false;
  description: string | null;
  language: string | null;
  topics: string[];
  license: string | null;
  stars: number;
  /** `YYYY-MM-DD`, as is `checkedAt`. */
  pushedAt: string | null;
  archived: boolean;
  summary: string | null;
  onboardingEase: number | null;
  goodFirstIssues?: number | null;
  helpWantedIssues?: number | null;
  hasContributing?: boolean | null;
  checkedAt: string;
}

/** GitHub no longer has it. */
export interface MissingRepo {
  name: string;
  missing: true;
}

export type RepoDetails = RepoRow | MissingRepo;

export const ROWS_PER_FILE = 100;

const files = new Map<number, Promise<RepoDetails[]>>();

async function loadFile(n: number): Promise<RepoDetails[]> {
  const rows = await fetchJson(`repo/${n}.json`);
  if (!Array.isArray(rows)) throw new Error(`data/repo/${n}.json is not a list of repositories.`);
  return rows as RepoDetails[];
}

export async function loadRepo(ordinal: number, name: string): Promise<RepoDetails> {
  if (!Number.isInteger(ordinal) || ordinal < 0) throw new Error('Invalid repository ordinal.');
  const n = Math.floor(ordinal / ROWS_PER_FILE);
  const rows = await cached(files, n, () => loadFile(n));
  const row = rows[ordinal % ROWS_PER_FILE];
  // Guards against data and tiles from different builds.
  if (row?.name !== name) {
    throw new Error(`Repository data does not match ${name}; try reloading the page.`);
  }
  return row;
}
