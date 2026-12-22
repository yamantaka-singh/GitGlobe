import { describe, expect, it } from 'vitest';

import { activityLabel, formatDay } from './activity';

describe('activityLabel', () => {
  it('judges activity as of the check, not today', () => {
    expect(activityLabel('2020-01-10', '2020-01-31')).toBe('Active');
  });

  it('switches to a date at 60 days', () => {
    expect(activityLabel('2026-01-02', '2026-03-02')).toBe('Active'); // 59 days
    expect(activityLabel('2026-01-01', '2026-03-02')).toBe('Last push 1 Jan 2026'); // 60 days
  });

  it('treats a push after the check as active', () => {
    expect(activityLabel('2026-09-04', '2026-09-03')).toBe('Active');
  });
});

describe('formatDay', () => {
  it('keeps the calendar day in every timezone', () => {
    expect(formatDay('2026-09-03')).toMatch(/^3 Sept? 2026$/);
    expect(formatDay('2026-12-31')).toBe('31 Dec 2026');
  });
});
