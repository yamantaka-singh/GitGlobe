const ACTIVE_DAYS = 60;
const DAY_MS = 86_400_000;

/** `2026-09-03` to "3 Sep 2026". UTC, or the day shifts west of Greenwich. */
export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * How alive a repository was when it was last checked.
 *
 * Measured against `checkedAt`, never the visitor's clock: static data ages, and
 * a busy project checked in September must not read as four months idle.
 */
export function activityLabel(pushedAt: string, checkedAt: string): string {
  const days = (Date.parse(checkedAt) - Date.parse(pushedAt)) / DAY_MS;
  return days < ACTIVE_DAYS ? 'Active' : `Last push ${formatDay(pushedAt)}`;
}
