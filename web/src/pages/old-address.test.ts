import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { SITE_URL } from './site';

const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));

describe('the old address on Vercel', () => {
  it('sends every path to the same path on the live site, for good', () => {
    expect(config.redirects).toEqual([{ source: '/(.*)', destination: `${SITE_URL}/$1`, permanent: true }]);
  });

  it('builds nothing, because the site needs data that Vercel does not have', () => {
    expect(config).toMatchObject({ framework: null, installCommand: '', buildCommand: '' });
  });
});
