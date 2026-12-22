import { describe, expect, it } from 'vitest';

import { inSteps, parseStrings } from './steps';

describe('inSteps', () => {
  it('covers everything once, and in order', async () => {
    const seen: number[][] = [];
    await inSteps(10, 4, (from, to) => void seen.push([from, to]));
    expect(seen).toEqual([[0, 4], [4, 8], [8, 10]]);
    await inSteps(0, 4, () => expect.unreachable());
  });
});

describe('parseStrings', () => {
  it('gives what JSON.parse gives, wherever the pieces end', async () => {
    const names = ['a/b', 'some-one/thing.js', 'x/y_z', '', 'ünï/cödé', 'q"uote/\\slash', 'com,ma', ',",b', 'last/one'];
    for (const text of [JSON.stringify(names), JSON.stringify(names, null, 2)]) {
      for (let step = 1; step < 40; step += 3) expect(await parseStrings(text, step)).toEqual(names);
    }
    expect(await parseStrings('[]')).toEqual([]);
  });

  it('rejects what is not a list of names', async () => {
    for (const text of ['', '<!doctype html>', '["a/b"', '["a/b" "c/d"]']) await expect(parseStrings(text)).rejects.toThrow();
  });
});
