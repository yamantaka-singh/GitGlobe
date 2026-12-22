// Shared by the index builder and the browser: a term stemmed differently on the
// two sides is a term that silently never matches. Ported from the measured
// prototype, so change neither rule nor order without re-running the eval.

export const SHARD_COUNT = 1024;

const MAX_TERM_LENGTH = 40;
// `c++` and `c#` must survive, or both collapse into the useless term `c`.
const WORD = /[\p{L}\p{N}]+(?:\+\+|#)?/gu;
const STOP = new Set(
  'a an and for in of on or the to with is it that this by from as at be your you'.split(' '),
);

/** Code points, as the prototype counted; `.length` counts astral letters twice. */
const size = (word: string): number => [...word].length;

export function stem(word: string): string {
  if (size(word) > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  let w = word;
  if (size(w) > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (size(w) > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (size(w) > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (size(w) > 4 && w.endsWith('er')) w = w.slice(0, -2);
  return size(w) > 4 && w.endsWith('e') ? w.slice(0, -1) : w;
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(WORD) ?? [])
    .filter((word) => !STOP.has(word))
    .map(stem)
    .filter((term) => size(term) <= MAX_TERM_LENGTH);
}

/** FNV-1a, 32-bit, over UTF-8 bytes. */
export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return hash >>> 0;
}

export const shardOf = (term: string): number => fnv1a(term) % SHARD_COUNT;
