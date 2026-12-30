// Validates snapshot rows before the builder trusts them.

import type { RepoDetails } from './repos';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Check = (value: unknown) => boolean;

const isText: Check = (v) => typeof v === 'string';
const isNumber: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const isNonNegInt: Check = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isBool: Check = (v) => typeof v === 'boolean';
const isDate: Check = (v) => typeof v === 'string' && DATE.test(v);
const orNull = (check: Check): Check => (v) => v === null || check(v);
const optional = (check: Check): Check => (v) => v === undefined || check(v);

const ROW_CHECKS: Record<string, Check> = {
  description: orNull(isText),
  language: orNull(isText),
  topics: (v) => Array.isArray(v) && v.every(isText),
  license: orNull(isText),
  stars: (v) => isNumber(v) && (v as number) >= 0,
  pushedAt: orNull(isDate),
  archived: isBool,
  summary: orNull(isText),
  onboardingEase: orNull(isNumber),
  goodFirstIssues: optional(orNull(isNonNegInt)),
  helpWantedIssues: optional(orNull(isNonNegInt)),
  hasContributing: optional(orNull(isBool)),
  checkedAt: isDate,
};

export function isRepoDetails(value: unknown): value is RepoDetails {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  if (typeof row.name !== 'string' || row.name === '') return false;
  if (row.missing === true) return true;
  return row.missing === undefined && Object.entries(ROW_CHECKS).every(([k, ok]) => ok(row[k]));
}
