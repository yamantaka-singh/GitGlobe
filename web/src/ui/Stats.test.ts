import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Stats } from './Stats';

const shown = renderToStaticMarkup(
  createElement(Stats, { projects: 198_731, links: 1_234_567, regions: 12 }),
).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('the Stats panel', () => {
  it('says how much is on the map, and lets a visitor stop the turning globe', () => {
    expect(shown).toMatch(/Projects 198,731 Links between projects 1,234,567 Regions 12/);
    expect(shown).toContain('Turn the globe slowly');
  });

  it('leaves out what only its makers can use', () => {
    expect(shown).not.toMatch(/pagerank|main lines|dot size|layers|tier|frames|speed test|percentile/i);
  });
});
