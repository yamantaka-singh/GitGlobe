import { describe, expect, it } from 'vitest';

import { cameFromCache } from './cached';

describe('cameFromCache', () => {
  it('knows a file that the browser already had', () => {
    expect(cameFromCache({ transferSize: 0, encodedBodySize: 65_000 })).toBe(true);
  });

  it('knows a file from the network: a first visit, a new version or a hard refresh', () => {
    expect(cameFromCache({ transferSize: 65_300, encodedBodySize: 65_000 })).toBe(false);
  });

  it('takes the file for new when the browser does not say', () => {
    expect(cameFromCache(undefined)).toBe(false);
    expect(cameFromCache({})).toBe(false);
    expect(cameFromCache({ transferSize: 0, encodedBodySize: 0 })).toBe(false);
  });
});
