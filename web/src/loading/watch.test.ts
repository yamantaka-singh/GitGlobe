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
  useGlobeStore.setState({ dprScale: 1 });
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
    expect(store().dprScale).toBe(1);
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
    draw(200, 200);
    expect(onReady).toHaveBeenCalledOnce();
  });

  it('keeps the picture for a phone that needs long to make the planet', () => {
    visit(true);
    const onReady = vi.fn();
    watchLoad(onReady);
    store().setCanOpen();
    // Twenty seconds.
    draw(200, 100);
    expect(onReady).not.toHaveBeenCalled();

    store().setPlanetDrawn();
    draw(5);
    expect(onReady).toHaveBeenCalledOnce();
  });

  it('does not count the time in which nobody looks at the page', () => {
    visit(true);
    const onReady = vi.fn();
    watchLoad(onReady);
    store().setCanOpen();
    draw(5);
    // Without a frame for a minute: the visitor is in another tab.
    draw(1, 60_000);
    draw(20);
    expect(onReady).not.toHaveBeenCalled();

    store().setPlanetDrawn();
    draw(5);
    expect(onReady).toHaveBeenCalledOnce();
    expect(store().dprScale).toBe(1);
  });

  it('gives a lighter planet to a phone that takes long, and to no computer', () => {
    for (const isTouch of [true, false]) {
      store().retryLoad();
      useGlobeStore.setState({ dprScale: 1 });
      visit(isTouch);
      const stop = watchLoad(() => {});
      store().setCanOpen();
      draw(110);
      store().setPlanetDrawn();
      draw(5);
      expect(store().dprScale < 1).toBe(isTouch);
      stop();
    }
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
