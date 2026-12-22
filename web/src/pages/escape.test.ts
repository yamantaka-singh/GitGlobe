import { describe, expect, it } from 'vitest';

import { seeded } from '../globe/seeded';
import { html, jsonLd, plain, repoUrl, xmlText, type HtmlValue } from './escape';

const FRAGMENTS = [
  '<', '>', '"', "'", '&', '/', '=', '`', ' ', '\n', '\0', '\u202e', '\u2028', '\u2029', '\\', '$&', '${x}',
  '</script>', '<script>', '<!--', '-->', ']]>', '" onmouseover="', "' onfocus='", '&lt;', '&#60;', '&amp;',
  '<img src=x onerror=1>', 'javascript:', 'é', '日本', '🐠', 'word',
];

/** The same 500 hostile texts on every run. */
function hostileTexts(): string[] {
  const random = seeded(7);
  return Array.from({ length: 500 }, () =>
    Array.from({ length: 1 + Math.floor(random() * 8) }, () => FRAGMENTS[Math.floor(random() * FRAGMENTS.length)]).join(''),
  );
}

/** What a browser does with the entities the template may write. */
const decode = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[name]!);

describe('html', () => {
  it('escapes text and attribute values', () => {
    const text = `</p><script>"a" & 'b'`;
    expect(html`<p title="${text}">${text}</p>`.html).toBe(
      '<p title="&lt;/p&gt;&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;">&lt;/p&gt;&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;</p>',
    );
  });

  it('escapes an entity instead of trusting it', () => {
    expect(html`${'&lt;img src=x onerror=1&gt;'}`.html).toBe('&amp;lt;img src=x onerror=1&amp;gt;');
  });

  it('keeps markup it made itself, alone or in a list', () => {
    const items = ['a<', 'b'].map((x) => html`<li>${x}</li>`);
    expect(html`<ul>${items}</ul>${html`<hr>`}${3}`.html).toBe('<ul><li>a&lt;</li><li>b</li></ul><hr>3');
  });

  it('refuses an object that only looks like markup', () => {
    const fake = JSON.parse('{"html":"<script>"}') as HtmlValue;
    expect(() => html`<p>${fake}</p>`).toThrow(TypeError);
    expect(() => html`<p>${[fake] as unknown as HtmlValue}</p>`).toThrow(TypeError);
  });

  it('never lets text add a tag or an attribute, and keeps what it says', () => {
    for (const text of hostileTexts()) {
      const match = /^<p title="([^"<>]*)">([^"<>]*)<\/p>$/.exec(html`<p title="${text}">${text}</p>`.html);
      expect(match, JSON.stringify(text)).not.toBeNull();
      expect(decode(match![1])).toBe(text);
      expect(decode(match![2])).toBe(text);
    }
  });
});

describe('plain', () => {
  it('drops control, text-direction and invisible characters', () => {
    expect(plain('a\u0000b\u001b[31m\u009fc')).toBe('ab[31mc');
    expect(plain('\u202aa\u202e\u2066b\u2069\u200e\u200f\u061c')).toBe('ab');
    expect(plain('x\u200b\u{E0001}\u{E0049}\u{E006E}\u{E007F}y\u{E0100}\u{E01EF}z\ue000')).toBe('xyz');
    // Variation selectors, a joiner, Hangul fillers and unassigned tags.
    expect(plain('p\ufe00\ufe0f\u034f\u115f\u3164\u{E0000}\u{E0002}\u{E001F}q')).toBe('pq');
  });

  it('turns every kind of white space into spaces, so words stay apart', () => {
    expect(plain('one\ntwo\tthree\u2028four\u00a0five')).toBe('one two three four five');
  });

  it('leaves ordinary writing alone', () => {
    expect(plain('Ünïcode 日本 שלום 🐠 <b> & "q"')).toBe('Ünïcode 日本 שלום 🐠 <b> & "q"');
  });
});

describe('jsonLd', () => {
  it('cannot be closed from inside', () => {
    expect(jsonLd({ name: '</script><script>&\u2028\u2029' }).html).toBe(
      '<script type="application/ld+json">{"name":"\\u003c/script\\u003e\\u003cscript\\u003e\\u0026\\u2028\\u2029"}</script>',
    );
  });

  it('gives back the original strings when parsed', () => {
    const texts = hostileTexts();
    const out = jsonLd({ texts }).html;
    const body = out.slice('<script type="application/ld+json">'.length, -'</script>'.length);
    expect(body).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(body)).toStrictEqual({ texts });
  });
});

describe('xmlText', () => {
  it('escapes the five marks and drops what XML forbids', () => {
    expect(xmlText(`<a href="x">'&'\u0000\u0008\uffff</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
  });
});

describe('repoUrl', () => {
  it('links a repository on GitHub', () => {
    expect(repoUrl('kubernetes/kubernetes')).toBe('https://github.com/kubernetes/kubernetes');
    expect(repoUrl('a-b/c_d.js')).toBe('https://github.com/a-b/c_d.js');
  });

  it.each([
    'evil/na"me', 'a/b/c', 'a', '/b', 'a/', 'a/b?x=1', 'a/b#c', 'a/b\n', 'a b/c', 'é/b', '../..', 'a/..', './b',
    'javascript:alert(1)//x', '</script>/x',
  ])('gives no link for %j', (name) => {
    expect(repoUrl(name)).toBeNull();
  });
});
