import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { allMade, compiled, inBites, make } from './making';

/** A graphics chip that needs `ms` for each piece, and does one after the other. */
function chip(ms: number) {
  let isLost = false;
  let doneAt = 0;
  let waiting = 0;
  let most = 0;
  const drawn: number[] = [];
  const context = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3,
    fenceSync: () => ({ at: doneAt }),
    flush: () => {},
    deleteSync: () => {
      waiting = 0;
    },
    isContextLost: () => isLost,
    getSyncParameter: (fence: { at: number }) => (performance.now() >= fence.at ? 3 : 4),
  };
  const pieces = Array.from({ length: 200 }, (_, i) => () => {
    drawn.push(i);
    doneAt = Math.max(doneAt, performance.now()) + ms;
    waiting += ms;
    most = Math.max(most, waiting);
  });
  return { context: context as unknown as WebGL2RenderingContext, pieces, drawn, most: () => most, lose: () => (isLost = true) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('work for the graphics chip', () => {
  it('goes out in order, and on a slow chip with little of it in the queue', async () => {
    const { context, pieces, drawn, most } = chip(30);
    const done = inBites(context, pieces, () => false);
    await vi.runAllTimersAsync();
    await done;
    expect(drawn).toEqual(pieces.map((_, i) => i));
    expect(most()).toBeLessThanOrEqual(60);
  });

  it('goes out in ever larger bites to a fast one, so that it takes no longer than it must', async () => {
    const { context, pieces, drawn } = chip(0.05);
    const from = performance.now();
    const done = inBites(context, pieces, () => false);
    await vi.runAllTimersAsync();
    await done;
    expect(drawn).toHaveLength(200);
    expect(performance.now() - from).toBeLessThan(400);
  });

  it('stops where it is when nobody needs it any more, or when the graphics are gone', async () => {
    const one = chip(30);
    let isGone = false;
    const stopped = inBites(one.context, one.pieces, () => isGone);
    await vi.advanceTimersByTimeAsync(200);
    isGone = true;
    await vi.runAllTimersAsync();
    await stopped;
    expect(one.drawn.length).toBeLessThan(20);

    const two = chip(30);
    const lost = inBites(two.context, two.pieces, () => false);
    await vi.advanceTimersByTimeAsync(200);
    two.lose();
    await vi.runAllTimersAsync();
    await lost;
    expect(two.drawn.length).toBeLessThan(20);
  });
});

describe('the shader programs of a scene', () => {
  it('are made for the place where it will be drawn, and leave the renderer as it was', async () => {
    const screen = { name: 'before' };
    const target = { name: 'ground' };
    let at: [unknown, number] = [screen, 4];
    let madeFor: unknown = null;
    let finish = () => {};
    const gl = {
      getRenderTarget: () => at[0],
      getActiveCubeFace: () => at[1],
      setRenderTarget: (to: unknown, face = 0) => (at = [to, face]),
      compileAsync: () => {
        madeFor = at[0];
        return new Promise<void>((resolve) => (finish = resolve));
      },
    };
    let isDone = false;
    const args = [gl, {}, {}, target] as unknown as Parameters<typeof compiled>;
    void compiled(...args).then(() => (isDone = true));

    // Other work goes on meanwhile, so all is put back before the programs are there.
    expect(madeFor).toBe(target);
    expect(at).toEqual([screen, 4]);
    await vi.advanceTimersByTimeAsync(10);
    expect(isDone).toBe(false);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(isDone).toBe(true);
  });
});

describe('the jobs of the start', () => {
  const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  it('are done when the last one is, also one that starts meanwhile', async () => {
    let isDone = false;
    make(async () => {
      await after(50);
      make(() => after(100));
    });
    void allMade().then(() => (isDone = true));
    await vi.advanceTimersByTimeAsync(100);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(isDone).toBe(true);
  });

  it('do not keep the map away when one of them fails, and say so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    make(() => Promise.reject(new Error('no')));
    await allMade();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('hear when they are stopped', async () => {
    let heard = false;
    const stop = make(async (isGone) => {
      await after(10);
      heard = isGone();
    });
    stop();
    await vi.advanceTimersByTimeAsync(20);
    expect(heard).toBe(true);
  });
});
