import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { hasSeen, noticeHardRefresh, remember, standStill } from './seen';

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

  let clock = 1_800_000_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  let onKey: (keys: object) => void = () => {};
  vi.stubGlobal('addEventListener', (type: string, listener: typeof onKey) => type === 'keydown' && (onKey = listener));
  noticeHardRefresh();
  return {
    press: (keys: object) => onKey({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...keys }),
    /** The page is asked for `afterMs` from now, and the server takes `answerMs`. */
    open: ({ afterMs = 60_000, answerMs = 50 } = {}) => {
      clock += afterMs + answerMs;
      classes.clear();
      runInNewContext(script, { ...all, Date: { now: () => clock }, performance: { now: () => answerMs } });
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

describe('a hard refresh', () => {
  const HARD = [
    { metaKey: true, shiftKey: true, code: 'KeyR', key: 'r' }, // Chrome and Firefox on a Mac
    { metaKey: true, altKey: true, code: 'KeyR', key: '®' }, // Safari
    { ctrlKey: true, shiftKey: true, code: 'KeyR', key: 'R' },
    { ctrlKey: true, code: 'F5', key: 'F5' },
    { shiftKey: true, code: 'F5', key: 'F5' },
    { metaKey: true, shiftKey: true, code: 'KeyO', key: 'r' }, // R on another keyboard layout
  ];
  const OTHER = [
    { metaKey: true, code: 'KeyR', key: 'r' },
    { ctrlKey: true, code: 'KeyR', key: 'r' },
    { code: 'F5', key: 'F5' },
    { shiftKey: true, code: 'KeyR', key: 'R' }, // someone types
    { metaKey: true, shiftKey: true, code: 'KeyT', key: 't' },
  ];

  it('plays the start again, however long the server takes to answer', () => {
    for (const keys of HARD) {
      for (const answerMs of [50, 9000]) {
        const { open, press } = browser({ stored: '1' });
        press(keys);
        open({ afterMs: 40, answerMs });
        expect(hasSeen(), JSON.stringify(keys)).toBe(false);
      }
    }
  });

  it('is not what a normal refresh is, nor any other key', () => {
    for (const keys of OTHER) {
      const { open, press } = browser({ stored: '1' });
      press(keys);
      open({ afterMs: 40 });
      expect(hasSeen(), JSON.stringify(keys)).toBe(true);
    }
  });

  it('is over by the next refresh, and was none when the keys did something else', () => {
    const { open, press } = browser({ stored: '1' });
    press(HARD[0]!);
    open({ afterMs: 5000 });
    expect(hasSeen()).toBe(true);
  });

  it('does not count as having seen the burst', () => {
    const { open, press } = browser();
    press(HARD[0]!);
    open({ afterMs: 5000 });
    expect(hasSeen()).toBe(false);
  });

  it('plays nothing for a visitor who wants no motion', () => {
    const { open, press } = browser({ stored: '1', wantsNoMotion: true });
    press(HARD[0]!);
    open({ afterMs: 40 });
    expect(hasSeen()).toBe(true);
  });

  it('is no error in a browser that stores nothing', () => {
    const { press } = browser({ storesNothing: true });
    expect(() => press(HARD[0]!)).not.toThrow();
  });
});

describe('the script before the first paint', () => {
  it('is the one that the security policy allows, by its fingerprint', () => {
    const print = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
    expect(read('public/_headers')).toContain(`script-src 'self' ${print} `);
  });
});
