import { describe, expect, it } from 'vitest';

import { fnv1a, shardOf, stem, tokenize } from './tokenize';

describe('stem', () => {
  it.each([
    ['libraries', 'library'],
    ['ties', 'tie'], // too short for the `ies` rule, so only the `s` goes
    ['testing', 'test'],
    ['sing', 'sing'],
    ['string', 'str'],
    ['parse', 'pars'],
    ['parser', 'pars'],
    ['parsed', 'pars'],
    ['parses', 'pars'],
    ['servers', 'serv'],
    ['class', 'class'],
    ['used', 'used'],
    ['c++', 'c++'],
    ['c#', 'c#'],
  ])('%s -> %s', (word, stemmed) => {
    expect(stem(word)).toBe(stemmed);
  });
});

describe('tokenize', () => {
  it('lowercases, keeps c++ and c#, drops stop words', () => {
    expect(tokenize('The C++ and C# parsers, for Node.js!')).toEqual([
      'c++', 'c#', 'pars', 'node', 'js',
    ]);
  });

  it('splits on punctuation and keeps non-Latin words', () => {
    expect(tokenize('snake_case-数据库')).toEqual(['snak', 'case', '数据库']);
  });

  it('drops terms longer than 40 characters', () => {
    expect(tokenize(`${'a'.repeat(40)} ${'b'.repeat(41)}`)).toEqual(['a'.repeat(40)]);
  });
});

describe('shard hash', () => {
  // Published FNV-1a 32-bit vectors.
  it.each([
    ['', 0x811c9dc5, 453],
    ['a', 0xe40c292c, 300],
    ['foobar', 0xbf9cf968, 360],
  ])('%j', (text, hash, shard) => {
    expect(fnv1a(text)).toBe(hash);
    expect(shardOf(text)).toBe(shard);
  });
});
