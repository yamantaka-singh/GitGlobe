import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type News, play, type Size } from './play';

const SIZE: Size = { width: 390, height: 844, ratio: 1 };

/** Takes every call and draws nothing. */
const context = (canvas: object) =>
  new Proxy({}, { get: (_, name) => (name === 'canvas' ? canvas : () => ({ addColorStop: () => undefined })), set: () => true });
const canvasOf = () => {
  const canvas = { width: 0, height: 0, getContext: () => context(canvas) };
  return canvas as unknown as HTMLCanvasElement;
};

let frame: ((now: number) => void) | null;
let now: number;
let news: [News, number][];

/** Runs the clock for `seconds`, at 60 frames a second. */
const run = (seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60) && frame; i++) {
    const next = frame;
    frame = null;
    now += 1000 / 60;
    next(now);
  }
};
const start = (isStill = false) => play(canvasOf(), SIZE, isStill, (item) => news.push([item, now / 1000]));

beforeEach(() => {
  frame = null;
  now = 0;
  news = [];
  vi.stubGlobal('requestAnimationFrame', (next: (now: number) => void) => ((frame = next), 1));
  vi.stubGlobal('cancelAnimationFrame', () => (frame = null));
  vi.stubGlobal('OffscreenCanvas', class {
    getContext = () => context({ width: 1, height: 1 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('play', () => {
  it('breaks the glass in under three seconds when the map is here, and then stops', () => {
    start().tell({ progress: 1, isHere: true });
    run(6);
    expect(news.map(([item]) => item)).toEqual(['loose', 'gone']);
    expect(news[0]![1]).toBeLessThan(3);
    expect(frame).toBeNull();
  });

  it('holds as long as the map is not here, however long that is', () => {
    const player = start();
    player.tell({ progress: 0.99 });
    run(30);
    expect(news).toEqual([]);
    player.tell({ isHere: true });
    run(3);
    expect(news.map(([item]) => item)).toEqual(['loose', 'gone']);
  });

  it('says once that it stands still when the page is busy, and strikes no blow until that is over', () => {
    const player = start();
    player.tell({ progress: 1, isBusy: true });
    run(5);
    expect(news.map(([item]) => item)).toEqual(['still']);
    player.tell({ isBusy: false, isHere: true });
    run(5);
    expect(news.map(([item]) => item)).toEqual(['still', 'loose', 'gone']);
  });

  it('stays as it is after a failed load', () => {
    start().tell({ progress: 1, isHere: true, hasFailed: true });
    run(5);
    expect(news).toEqual([]);
  });

  it('is over at once without motion', () => {
    start(true).tell({ progress: 1, isHere: true });
    run(0.2);
    expect(news.map(([item]) => item)).toEqual(['loose', 'gone']);
  });

  it('gives back the memory of its canvas when it is stopped', () => {
    const canvas = canvasOf();
    const player = play(canvas, SIZE, false, () => {});
    expect(canvas.width).toBe(390);
    player.stop();
    expect([canvas.width, frame]).toEqual([0, null]);
  });
});
