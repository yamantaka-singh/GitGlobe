/** Work that comes after the map has opened, in pieces short enough that nothing on it stutters. */

/** The longest a piece waits for a quiet moment. */
const LATEST_MS = 300;

/** Waits for a moment in which the page has nothing to draw. */
export const quietMoment = (): Promise<void> =>
  new Promise((resolve) => {
    // Safari has no `requestIdleCallback`.
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: LATEST_MS });
    else setTimeout(resolve, 16);
  });

/** Runs `work` over 0 up to `count`, `size` at a time. */
export async function inSteps(count: number, size: number, work: (from: number, to: number) => void | Promise<void>): Promise<void> {
  for (let from = 0; from < count; from += size) {
    await quietMoment();
    await work(from, Math.min(count, from + size));
  }
}

/** Characters parsed at a time: about 3 ms on a phone. */
const TEXT_STEP = 200_000;

/** Parses a JSON list of strings in pieces. A piece ends after a string, at `",`. */
export async function parseStrings(text: string, step = TEXT_STEP): Promise<string[]> {
  const from = text.indexOf('[') + 1;
  const to = text.lastIndexOf(']');
  if (from === 0 || to < from) throw new SyntaxError('Not a list.');
  const all: string[] = [];
  for (let at = from; at < to; ) {
    await quietMoment();
    const end = at + step < to ? text.indexOf('",', at + step) : -1;
    const stop = end < 0 ? to : end + 1;
    try {
      for (const name of JSON.parse(`[${text.slice(at, stop)}]`) as string[]) all.push(name);
    } catch {
      // A string with `",` in it was cut in two. No name on GitHub has one.
      return JSON.parse(text) as string[];
    }
    at = stop + 1;
  }
  return all;
}
