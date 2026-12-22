/** Milliseconds between two looks at the graphics chip. */
const LOOK_MS = 8;

/**
 * Resolves when the graphics chip has done all it was asked to do so far.
 *
 * The page hands its work over and goes on at once. A slow phone is then busy for a
 * second or more, and whatever should move in that time stutters.
 */
export function whenFinished(context: WebGL2RenderingContext): Promise<void> {
  const fence = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
  context.flush();
  return new Promise((resolve) => {
    const look = () => {
      const isDone =
        fence === null || context.isContextLost() || context.getSyncParameter(fence, context.SYNC_STATUS) === context.SIGNALED;
      if (!isDone) {
        setTimeout(look, LOOK_MS);
        return;
      }
      context.deleteSync(fence);
      resolve();
    };
    setTimeout(look, LOOK_MS);
  });
}
