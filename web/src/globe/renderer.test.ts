import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { hasWebGL2, makeRenderer } from './renderer';

/** A page whose canvases give out only the contexts in `contexts`. */
function browserWith(contexts: Record<string, unknown>) {
  vi.stubGlobal('document', { createElement: () => ({ getContext: (type: string) => contexts[type] ?? null }) });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a browser is asked for WebGL 2', () => {
  it('and one with WebGL 1 alone is not enough, because three.js cannot draw with it', () => {
    browserWith({ webgl: {} });
    expect(hasWebGL2()).toBe(false);
  });

  it('and such a browser gets the words and the links, not a loading screen without end', () => {
    browserWith({ webgl: {} });
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain('WebGL 2');
    expect(html).toContain('href="/topics/"');
  });

  it('and the context of the question is given back, because a small phone has few', () => {
    const loseContext = vi.fn();
    browserWith({ webgl2: { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null) } });
    expect(hasWebGL2()).toBe(true);
    expect(loseContext).toHaveBeenCalledOnce();
  });

  it('and one that throws at the question has none', () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => { throw new Error('blocked'); } }) });
    expect(hasWebGL2()).toBe(false);
  });
});

describe('the renderer', () => {
  it('says so when it cannot start, so that the page can stop waiting for it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onFail = vi.fn();
    const canvas = { getContext: () => null, addEventListener: () => {}, setAttribute: () => {} } as unknown as HTMLCanvasElement;
    expect(() => makeRenderer({ canvas }, onFail)).toThrow('WebGL');
    expect(onFail).toHaveBeenCalledOnce();
  });
});
