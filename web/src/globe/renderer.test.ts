import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Page } from '../Page';
import { makeRenderer } from './renderer';
import { findTrouble } from './trouble';

const BLOCKED = 'Web page caused context loss and was blocked';

/** A canvas that gives out only the contexts in `contexts`, and says `reason` when it has none. */
function canvasWith(contexts: Record<string, unknown>, reason = '') {
  const heard: ((event: { statusMessage: string }) => void)[] = [];
  return {
    addEventListener: (type: string, listener: (event: { statusMessage: string }) => void) => {
      if (type === 'webglcontextcreationerror') heard.push(listener);
    },
    setAttribute: () => {},
    getContext: (type: string) => {
      if (!contexts[type]) for (const tell of heard) tell({ statusMessage: reason });
      return contexts[type] ?? null;
    },
  };
}

const browserWith = (contexts: Record<string, unknown>, reason?: string) =>
  vi.stubGlobal('document', { createElement: () => canvasWith(contexts, reason) });

const page = () => renderToStaticMarkup(createElement(Page));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a browser is asked for WebGL 2', () => {
  it('and one with WebGL 1 alone is not enough, because three.js cannot draw with it', () => {
    browserWith({ webgl: {} });
    expect(findTrouble()?.cause).toBe('missing');
  });

  it('and such a browser gets the words and the links, not a loading screen without end', () => {
    browserWith({ webgl: {} });
    expect(page()).toContain('needs WebGL 2');
    expect(page()).toContain('href="/topics/"');
  });

  it('and one that took it away after a crash is not said to lack it', () => {
    browserWith({}, BLOCKED);
    expect(findTrouble()).toEqual({ cause: 'stopped', reason: BLOCKED });
    expect(page()).toContain('stopped while the map was loading');
    expect(page()).toContain(BLOCKED);
    expect(page()).not.toContain('needs WebGL 2');
  });

  it('and the context of the question is given back, because a small phone has few', () => {
    const loseContext = vi.fn();
    browserWith({ webgl2: { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null) } });
    expect(findTrouble()).toBeNull();
    expect(loseContext).toHaveBeenCalledOnce();
  });

  it('and one that throws at the question has none', () => {
    vi.stubGlobal('document', { createElement: () => { throw new Error('denied'); } });
    expect(findTrouble()?.cause).toBe('missing');
  });
});

describe('the renderer', () => {
  it('says why it cannot start, so that the page can stop waiting for it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onFail = vi.fn();
    const canvas = canvasWith({}, BLOCKED) as unknown as HTMLCanvasElement;
    expect(() => makeRenderer({ canvas }, onFail)).toThrow('WebGL');
    expect(onFail).toHaveBeenCalledExactlyOnceWith({ cause: 'stopped', reason: BLOCKED });
  });
});
