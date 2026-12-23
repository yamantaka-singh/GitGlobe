import { existsSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Page, reloadOnce } from './Page';

afterEach(() => void vi.unstubAllGlobals());

function visit() {
  const store = new Map<string, string>();
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  return reload;
}

/** Every file that `file` takes in at once, and every package. */
function takenInBy(file: URL, seen = new Set<string>()): Set<string> {
  if (seen.has(file.pathname)) return seen;
  seen.add(file.pathname);
  const lines = readFileSync(file, 'utf8').matchAll(/^(?:import|export) (?!type )(?:[^;]*? from )?'([^']+)'/gm);
  for (const [, from] of lines) {
    if (!from.startsWith('.')) seen.add(from);
    const next = ['.ts', '.tsx'].map((end) => new URL(from + end, file)).find((url) => from.startsWith('.') && existsSync(url));
    if (next) takenInBy(next, seen);
  }
  return seen;
}

describe('the page', () => {
  it('shows the loading screen before the code of the map is here', () => {
    const context = { getExtension: () => null };
    vi.stubGlobal('document', { createElement: () => ({ addEventListener: () => {}, getContext: () => context }) });
    expect(renderToStaticMarkup(createElement(Page))).toContain('Loading the map');
  });

  it('takes neither the map nor three.js into its first file, or the loading screen would wait for them', () => {
    const taken = [...takenInBy(new URL('./main.tsx', import.meta.url))];
    expect(taken.some((name) => name.endsWith('/loading/LoadingScreen.tsx'))).toBe(true);
    expect(taken.filter((name) => /^three|^@react-three|\/App\.tsx$/.test(name))).toEqual([]);
  });
});

describe('a file that is gone after a deploy', () => {
  it('has the page load once more, but not over and over', () => {
    const reload = visit();
    expect(reloadOnce(1_000_000)).toBe(true);
    expect(reloadOnce(1_005_000)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
    expect(reloadOnce(1_100_000)).toBe(true);
  });

  it('is left alone where the page cannot remember that it has done so', () => {
    const reload = visit();
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('denied'); } });
    expect(reloadOnce()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
