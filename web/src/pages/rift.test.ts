import { describe, expect, it } from 'vitest';

import { rift } from './rift';

const drawing = (picture: string): string => decodeURIComponent(picture.slice('url(data:image/svg+xml,'.length, -1));

describe('rift', () => {
  it.each(['down', 'across'] as const)('can stand in a style as it is, running %s', (direction) => {
    expect(rift(direction)).toMatch(/^url\(data:image\/svg\+xml,[^()"'&<>\s]+\)$/);
  });

  it('repeats without a seam: it leaves where it came in', () => {
    const course = drawing(rift('down')).match(/<path d="([^"]*)" stroke="#ff6a1f"/)![1];
    expect(course.startsWith('M16 0L')).toBe(true);
    expect(course.endsWith('L16 480')).toBe(true);
  });

  it('lies on its side when it runs across', () => {
    expect(drawing(rift('down'))).toContain('width="32" height="480"');
    expect(drawing(rift('across'))).toContain('width="480" height="32"');
  });
});
