import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { hasSeen, remember, standStill } from './seen';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
/** The script in the head that runs before the first paint. */
const script = read('index.html').match(/<script>([\s\S]*?)<\/script>/)![1]!;

function browser({ stored = null as string | null, wantsNoMotion = false, storesNothing = false } = {}) {
  const store = new Map(stored === null ? [] : [['gitglobe.seen', stored]]);
  const classes = new Set<string>();
  const localStorage = {
    getItem: (key: string) => {
      if (storesNothing) throw new Error('denied');
      return store.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (storesNothing) throw new Error('denied');
      store.set(key, value);
    },
  };
  const documentElement = { classList: { add: (name: string) => void classes.add(name), contains: (name: string) => classes.has(name) } };
  const all = { localStorage, document: { documentElement }, matchMedia: () => ({ matches: wantsNoMotion }) };
  for (const [name, value] of Object.entries(all)) vi.stubGlobal(name, value);
  return { open: () => runInNewContext(script, all) };
}

afterEach(() => void vi.unstubAllGlobals());

describe('whether the burst has been seen', () => {
  it('is no on a first visit, and yes on the next one, whatever the browser tells of its cache', () => {
    const { open } = browser();
    open();
    expect(hasSeen()).toBe(false);
    remember();
    open();
    expect(hasSeen()).toBe(true);
  });

  it('is yes for a visitor who wants no motion', () => {
    browser({ wantsNoMotion: true }).open();
    expect(hasSeen()).toBe(true);
  });

  it('is yes for a visitor who wants no motion, also where nothing can be stored', () => {
    browser({ wantsNoMotion: true, storesNothing: true }).open();
    expect(hasSeen()).toBe(true);
  });

  it('is no, and no error, in a browser that stores nothing', () => {
    const { open } = browser({ storesNothing: true });
    expect(open).not.toThrow();
    expect(remember).not.toThrow();
    expect(hasSeen()).toBe(false);
  });

  it('has the poster stand as it does for someone who comes back, once the show is over', () => {
    browser();
    standStill();
    expect(hasSeen()).toBe(true);
  });

  it('is no where there is no page, as in a test', () => {
    expect(hasSeen()).toBe(false);
  });
});

describe('the script before the first paint', () => {
  it('is the one that the security policy allows, by its fingerprint', () => {
    const print = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
    expect(read('public/_headers')).toContain(`script-src 'self' ${print};`);
  });
});
