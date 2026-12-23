import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const tileUrlWith = async (version?: string) => {
  vi.stubGlobal('__TILES_VERSION__', version);
  return (await import('./files')).tileUrl;
};

describe('the address of a tile', () => {
  it('names the version, so that the browser can keep the file and still get new tiles at once', async () => {
    expect((await tileUrlWith('abc123'))('band-1.bin')).toBe('/tiles/band-1.bin?v=abc123');
  });

  it('is kept for a day and not for good, because a deploy can answer with a tile of the one before', () => {
    const rules = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
    expect(rules).toMatch(/^\/tiles\/\*\n {2}Cache-Control: public, max-age=86400$/m);
  });

  it('has no version on the dev server, which must not have old tiles kept', async () => {
    expect((await tileUrlWith())('manifest.json')).toBe('/tiles/manifest.json');
  });
});
