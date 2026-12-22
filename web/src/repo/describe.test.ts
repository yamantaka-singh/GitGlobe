import { describe as group, expect, it } from 'vitest';

import { describe, tidy } from './describe';

group('tidy', () => {
  it.each([
    [':rocket: Fast, tiny router :sparkles:', 'Fast, tiny router'],
    ['🐠 Babel is a compiler.', 'Babel is a compiler.'],
    ['⚡️ Ship it 🇮🇳 👩‍💻', 'Ship it'],
    ['Tom &amp; Jerry&#39;s <b>API</b>', "Tom & Jerry's API"],
    ['- A parser —', 'A parser'],
  ])('%s', (raw, clean) => expect(tidy(raw)).toBe(clean));

  it.each(['Runs at 10:30:00', 'A std::vec::Vec clone', 'Works with C++ & .NET', '一个简单的框架', 'Acme™ client', 'Python 3.11, 100% typed'])(
    'leaves "%s" alone',
    (text) => expect(tidy(text)).toBe(text),
  );
});

group('describe', () => {
  const blank = { name: 'a/thing', description: null, topics: [], language: null };

  it("uses the owner's words", () => {
    expect(describe({ ...blank, description: '🚀 A thing' }, 'React')).toEqual({ text: 'A thing', own: true });
  });

  it('falls back to topics, then to the neighbourhood', () => {
    expect(describe({ ...blank, topics: ['web-server', 'rust'] }, 'Go').text).toBe(
      'The owner has not described this project. Its topics are web server and rust.',
    );
    expect(describe(blank, 'Neovim and Lua').text).toBe(
      'The owner has not described this project. It sits among projects about Neovim and Lua.',
    );
  });

  it('leaves an entity alone that it does not know', () => {
    expect(tidy('a &constructor; of &lt;b&gt; &hellip;')).toBe('a &constructor; of <b> &hellip;');
  });

  it('treats the name repeated, or decoration alone, as no description', () => {
    expect(describe({ ...blank, description: 'Thing' }, '').own).toBe(false);
    expect(describe({ ...blank, description: ':tada: 🎉' }, '').own).toBe(false);
  });
});
