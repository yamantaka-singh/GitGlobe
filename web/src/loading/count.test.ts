import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COUNTER_SETTINGS, COUNTER_URL } from '../pages/counter';
import { SITE_URL } from '../pages/site';
import { useGlobeStore } from '../store/useGlobeStore';
import { countVisit } from './count';

const store = () => useGlobeStore.getState();
let added: { src?: string; dataset: Record<string, string> }[];

function visit(origin = SITE_URL) {
  added = [];
  vi.stubGlobal('location', { origin });
  vi.stubGlobal('document', { createElement: () => ({ dataset: {} }), head: { append: (tag: (typeof added)[number]) => added.push(tag) } });
}

beforeEach(() => {
  vi.useFakeTimers();
  store().retryLoad();
  visit();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('counting a visit to the map', () => {
  it('waits until the map stands and is calm, and happens once', () => {
    countVisit();
    vi.advanceTimersByTime(5000);
    store().setCanOpen();
    store().setPlanetDrawn();
    store().setRevealed(true);
    expect(added).toEqual([]);

    store().setSettled();
    store().setWantsMap();
    vi.advanceTimersByTime(60_000);
    expect(added).toHaveLength(1);
    expect(added[0]!.src).toBe(COUNTER_URL);
    expect(added[0]!.dataset.cfBeacon).toBe(COUNTER_SETTINGS);
  });

  it('also counts whoever never gets a map, after a while', () => {
    countVisit();
    vi.advanceTimersByTime(60_000);
    expect(added).toHaveLength(1);
  });

  it('counts nothing on a developer’s machine or a copy of the site', () => {
    for (const origin of ['http://localhost:8788', 'https://example.com']) {
      visit(origin);
      countVisit();
      store().setSettled();
      vi.advanceTimersByTime(60_000);
      expect(added).toEqual([]);
    }
  });
});

describe('what the counter is told', () => {
  it('is whose page this is, and to count a page and not each project that is opened on it', () => {
    const { token, ...rest } = JSON.parse(COUNTER_SETTINGS);
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(rest).toEqual({ spa: false });
  });

  it('may load and report, and nothing else from outside may', () => {
    const policy = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8').match(/Content-Security-Policy: (.*)/)![1]!;
    const allowed = (rule: string) => policy.match(new RegExp(`${rule} ([^;]*)`))![1]!.split(' ').filter((s) => s.startsWith('http'));
    expect(allowed('script-src')).toEqual([new URL(COUNTER_URL).origin]);
    expect(allowed('connect-src')).toEqual(['https://cloudflareinsights.com']);
  });
});
