/** GLOBE in `index.html`, its letters in order, and the O once more. */
export interface Word {
  letters: readonly HTMLElement[];
  o: HTMLElement | null;
}

/** GLOBE stands in `index.html`, so it is there with the page and before any script. This is how the script gets at it. */
const word = (): HTMLElement | null => document.getElementById('word');

export function wordOf(): Word {
  const letters = [...(word()?.querySelectorAll<HTMLElement>('.word__letter') ?? [])];
  return { letters, o: letters.find((letter) => letter.dataset.letter === 'O') ?? null };
}

/** Takes the word away at once. */
export function hideWord(): void {
  const el = word();
  if (el) el.hidden = true;
}
