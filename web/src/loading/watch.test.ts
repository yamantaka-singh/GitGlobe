import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useGlobeStore } from '../store/useGlobeStore';
import { watchLoad } from './watch';

const store = () => useGlobeStore.getState();
const GOOD_FRAME = 16;

let frames: Map<number, FrameRequestCallback>;
let clock: number;

/** Draws `count` frames, each this many milliseconds after the one before. */
function draw(count: number, ms = GOOD_FRAME) {
  for (let i = 0; i < count; i++) {
    clock += ms;
    const due = [...frames.values()];
    frames.clear();
    for (const frame of due) frame(clock);
  }
}

function visit(isTouch = false) {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: isTouch }) });
}

beforeEach(() => {
  frames = new Map();
  clock = 1000;
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => (frames.set(++id, frame), id));
  vi.stubGlobal('cancelAnimationFrame', (gone: number) => frames.delete(gone));
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  visit();
  store().retryLoad();
  useGlobeStore.setState({ isSlow: false });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('watchLoad', () => {
  it('waits for the map, has the planet made, and says when it is there and calm', async () => {
    const onReady = vi.fn();
    watchLoad(onReady);
    await Promise.resolve();
    expect(store().planetWanted).toBe(false);

    store().setCanOpen();
    expect(store().planetWanted).toBe(true);
    draw(20);
    expect(onReady).not.toHaveBeenCalled();

    store().setPlanetDrawn();
    draw(5);
    expect(onReady).toHaveBeenCalledOnce();
    expect(store().isSlow).toBe(false);
  });

  it('starts at once when the map was here first', async () => {
    store().setCanOpen();
    store().setPlanetDrawn();
    const onReady = vi.fn();
    watchLoad(onReady);
    await Promise.resolve();
    draw(5);
    expect(onReady).toHaveBeenCalledOnce();
  });

  it('lets the visitor in when the planet never reports, and when no frame is good', () => {
    const onReady = vi.fn();
    watchLoad(onReady);
    store().setCanOpen();
    draw(100, 200);
    expect(onReady).toHaveBeenCalledOnce();
  });

  it('gives a lighter planet to a phone that takes long, and to no computer', () => {
    for (const isTouch of [true, false]) {
      store().retryLoad();
      useGlobeStore.setState({ isSlow: false });
      visit(isTouch);
      const stop = watchLoad(() => {});
      store().setCanOpen();
      draw(60);
      store().setPlanetDrawn();
      draw(5);
      expect(store().isSlow).toBe(isTouch);
      stop();
    }
  });

  it('says when the data is here, and gives the letters the time they ask for before the planet is made', () => {
    vi.useFakeTimers();
    const onData = vi.fn(() => 300);
    const stop = watchLoad(() => {}, onData);
    expect(onData).not.toHaveBeenCalled();
    store().setCanOpen();
    expect(onData).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(290);
    expect(store().planetWanted).toBe(false);
    vi.advanceTimersByTime(20);
    expect(store().planetWanted).toBe(true);
    stop();
    vi.useRealTimers();
  });

  it('says nothing more once it is stopped', () => {
    const onReady = vi.fn();
    const stop = watchLoad(onReady);
    store().setCanOpen();
    store().setPlanetDrawn();
    stop();
    draw(20);
    expect(onReady).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });
});
