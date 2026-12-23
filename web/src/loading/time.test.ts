import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useGlobeStore } from '../store/useGlobeStore';
import { whenTime } from './time';

const store = () => useGlobeStore.getState();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('location', { search: '' });
  store().retryLoad();
  store().setStage('still');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the time to make the map', () => {
  it('comes half a second after the first screen for someone who comes back', () => {
    const onTime = vi.fn();
    whenTime(onTime);
    vi.advanceTimersByTime(499);
    expect(onTime).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onTime).toHaveBeenCalledOnce();
  });

  it('never comes on a page that is left before that', () => {
    const onTime = vi.fn();
    const stop = whenTime(onTime);
    vi.advanceTimersByTime(300);
    stop();
    vi.advanceTimersByTime(5000);
    store().setWantsMap();
    expect(onTime).not.toHaveBeenCalled();
  });

  it('comes at once for someone who asks for the map, and only once', () => {
    const onTime = vi.fn();
    whenTime(onTime);
    vi.advanceTimersByTime(100);
    store().setWantsMap();
    expect(onTime).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(5000);
    expect(onTime).toHaveBeenCalledOnce();
  });

  it('comes at once when the address leads to a place on the map', () => {
    vi.stubGlobal('location', { search: '?project=vuejs/vue' });
    const onTime = vi.fn();
    whenTime(onTime);
    expect(onTime).toHaveBeenCalledOnce();
  });

  it('waits for the end of the show on a first visit, whether the map is asked for or not, and then no longer', () => {
    for (const isAsked of [false, true]) {
      store().retryLoad();
      store().setStage('word');
      const onTime = vi.fn();
      whenTime(onTime);
      if (isAsked) store().setWantsMap();
      store().setStage('show');
      vi.advanceTimersByTime(5000);
      expect(onTime).not.toHaveBeenCalled();
      store().setStage('still');
      expect(onTime).toHaveBeenCalledOnce();
    }
  });

  it('comes right after a show that was shorter than the wait of someone who comes back', () => {
    store().setStage('show');
    const onTime = vi.fn();
    whenTime(onTime);
    vi.advanceTimersByTime(100);
    store().setStage('still');
    expect(onTime).toHaveBeenCalledOnce();
  });
});
