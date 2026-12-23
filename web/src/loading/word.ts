/**
 * GL, the planet, BE: the word stands in `index.html`, so it is there with the page and
 * before any script. This is how the script gets at it.
 */
const word = (): HTMLElement | null => document.getElementById('word');

export const lettersOf = (): HTMLElement[] => [...(word()?.querySelectorAll<HTMLElement>('.word__letter') ?? [])];

/** Shows the word, or takes it away at once. */
export function showWord(isShown: boolean): void {
  const el = word();
  if (el) el.hidden = !isShown;
}

/** The drawn O makes way for the real planet, or comes back. */
export function showBall(isShown: boolean): void {
  word()?.classList.toggle('word--sky', !isShown);
}
