import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { whenFinished } from './finished';

/** A context whose graphics chip is done once `finish` is called. */
function chip({ canFence = true } = {}) {
  let isDone = false;
  let isLost = false;
  const context = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    SYNC_STATUS: 2,
    SIGNALED: 3,
    fenceSync: () => (canFence ? {} : null),
    flush: vi.fn(),
    deleteSync: vi.fn(),
    isContextLost: () => isLost,
    getSyncParameter: () => (isDone ? 3 : 4),
  };
  return {
    context: context as unknown as WebGL2RenderingContext & typeof context,
    finish: () => (isDone = true),
    lose: () => (isLost = true),
  };
}

/** Whether `promise` has settled after `ms`. */
async function isSettledAfter(promise: Promise<void>, ms: number) {
  let isSettled = false;
  void promise.then(() => (isSettled = true));
  await vi.advanceTimersByTimeAsync(ms);
  return isSettled;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('the graphics chip has finished', () => {
  it('only once it says so, however long the page has nothing left to do', async () => {
    const { context, finish } = chip();
    const done = whenFinished(context);
    expect(context.flush).toHaveBeenCalledOnce(); // or the chip may never hear of it
    expect(await isSettledAfter(done, 3000)).toBe(false);
    finish();
    expect(await isSettledAfter(done, 50)).toBe(true);
    expect(context.deleteSync).toHaveBeenCalledOnce();
  });

  it('when it is gone, or cannot say: nobody waits for ever', async () => {
    const lost = chip();
    const done = whenFinished(lost.context);
    lost.lose();
    expect(await isSettledAfter(done, 50)).toBe(true);
    expect(await isSettledAfter(whenFinished(chip({ canFence: false }).context), 50)).toBe(true);
  });
});
