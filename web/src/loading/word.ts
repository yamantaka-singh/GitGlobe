import type { Word } from './light';

/**
 * GLOBE stands in `index.html`, so it is there with the page and before any script. This is
 * how the script gets at it.
 */
const word = (): HTMLElement | null => document.getElementById('word');

export function wordOf(): Word {
  const all = [...(word()?.querySelectorAll<HTMLElement>('.word__letter') ?? [])];
  return {
    letters: all.filter((letter) => letter.dataset.letter !== 'O'),
    o: all.find((letter) => letter.dataset.letter === 'O') ?? null,
  };
}

/** Shows the word, or takes it away at once. */
export function showWord(isShown: boolean): void {
  const el = word();
  if (el) el.hidden = !isShown;
}
