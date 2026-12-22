/**
 * Everything that stands between text written by strangers and the pages.
 *
 * Repository names, descriptions and topics belong to their owners, and real
 * ones hold `<script>` and invisible characters. Escaping is always the last
 * step, because `tidy()` in `repo/describe.ts` turns `&lt;` back into `<`.
 */

/** Markup that may go into a page as it is. Only `html` and `jsonLd` should make one. */
export class Html {
  // A private member, so the type checker refuses a look-alike object too.
  readonly #html: string;

  constructor(markup: string) {
    this.#html = markup;
  }

  get html(): string {
    return this.#html;
  }
}

export type HtmlValue = string | number | Html | readonly Html[];

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

const escapeText = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c]);

function render(value: HtmlValue): string {
  if (typeof value === 'string') return escapeText(value);
  if (typeof value === 'number') return String(value);
  if (value instanceof Html) return value.html;
  if (Array.isArray(value) && value.every((item) => item instanceof Html)) {
    return value.map((item) => item.html).join('');
  }
  throw new TypeError('Only text, numbers and Html can go into a page.');
}

/** Escapes every value that is not `Html`. Attribute values in the template need double quotes. */
export function html(parts: TemplateStringsArray, ...values: readonly HtmlValue[]): Html {
  return new Html(parts.reduce((out, part, i) => out + render(values[i - 1]) + part));
}

/**
 * Text without characters that hide or reorder it. White space becomes spaces.
 *
 * Besides control and text-direction characters this drops the invisible ones
 * (tags, zero-width marks, variation selectors): nobody sees them, and a language
 * model that reads the page would.
 */
export function plain(text: string): string {
  return text.replace(/\s/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Default_Ignorable_Code_Point}]/gu, '');
}

const JSON_ESCAPES = /[<>&\u2028\u2029]/g;

/** A whole script element of structured data. Parsing it gives back the same strings. */
export function jsonLd(data: object): Html {
  const json = JSON.stringify(data).replace(
    JSON_ESCAPES,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return new Html(`<script type="application/ld+json">${json}</script>`);
}

export function xmlText(text: string): string {
  return escapeText(plain(text).replace(/[\ufffe\uffff]/g, ''));
}

/** A repository's page on GitHub, or null when the name is not one GitHub could have given. */
export function repoUrl(fullName: string): string | null {
  const isName = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fullName);
  const climbs = fullName.split('/').some((part) => /^\.+$/.test(part));
  return isName && !climbs ? `https://github.com/${fullName}` : null;
}
