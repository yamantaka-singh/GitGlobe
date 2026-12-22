import { afterEach, describe, expect, it, vi } from 'vitest';

/** The module remembers its answer, so each test starts with a new one. */
const fresh = async () => {
  vi.resetModules();
  return import('./lite');
};

function storage(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
}

afterEach(() => vi.unstubAllGlobals());

describe('the map with less detail', () => {
  it('is not what a visitor starts with', async () => {
    vi.stubGlobal('localStorage', storage());
    expect((await fresh()).isLite()).toBe(false);
  });

  it('stays on for the next visit, once the graphics have stopped', async () => {
    vi.stubGlobal('localStorage', storage());
    (await fresh()).goLite();
    expect((await fresh()).isLite()).toBe(true);
  });

  it('works for this visit where nothing can be stored', async () => {
    const refuse = () => {
      throw new Error('denied');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    const lite = await fresh();
    expect(lite.isLite()).toBe(false);
    lite.goLite();
    expect(lite.isLite()).toBe(true);
  });
});
