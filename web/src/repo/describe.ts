/**
 * What to say about a project whose README nobody has summarised.
 *
 * GitHub's one-line description is the owner's own words. It is often decorated,
 * and nearly one in twenty is missing.
 */

/** `:rocket:`, but not the middle of `10:30:00` or `std::vec::Vec`. */
const SHORTCODE = /(?<![\w:]):[a-z][a-z0-9_+-]*:(?![\w:])/g;
const PICTURES = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f\u20e3]/gu;
/** Marks that look like pictures to Unicode and like text to a reader. */
const KEEP = /[©®™]/u;
const ENTITIES = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['nbsp', ' '], ['#39', "'"]]);

/** The owner's words without the decoration. */
export function tidy(text: string): string {
  return text
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/&(#?\w+);/g, (whole, name: string) => ENTITIES.get(name) ?? whole)
    .replace(SHORTCODE, ' ')
    .replace(PICTURES, (c) => (KEEP.test(c) ? c : ' '))
    .replace(/\s+/g, ' ')
    .replace(/ ([,.;!?])(?=\s|$)/g, '$1')
    .replace(/^[\s\-–—|•·:,.]+|[\s\-–—|•·:,]+$/g, '');
}

const listed = (words: readonly string[]) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

const MAX_TOPICS = 5;

export interface Described {
  text: string;
  /** False when the owner wrote nothing and this is what the map can tell. */
  own: boolean;
}

export function describe(
  project: { name: string; description: string | null; topics: readonly string[]; language: string | null },
  cluster: string,
): Described {
  const own = tidy(project.description ?? '');
  const bare = project.name.split('/').pop() ?? '';
  if (own && own.toLowerCase() !== bare.toLowerCase()) return { text: own, own: true };

  const topics = project.topics.slice(0, MAX_TOPICS).map((t) => t.replaceAll('-', ' '));
  const about = topics.length > 0 ? ` Its topics are ${listed(topics)}.` : '';
  const near = cluster ? ` It sits among projects about ${cluster}.` : '';
  return { text: `The owner has not described this project.${about || near}`, own: false };
}
