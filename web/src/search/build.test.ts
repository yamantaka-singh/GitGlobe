import { describe, expect, it } from 'vitest';

import type { RepoDetails, RepoRow } from '../data/repos';
import { buildIndex, isBeginnerFriendly, isEasySetup } from './build';
import { decodePostings, encodePostings, type Hit } from './postings';
import { scoreQuery, type SearchSources } from './search';
import { shardOf } from './tokenize';

const row = (over: Partial<RepoRow> & { name: string }): RepoRow => ({
  description: null,
  language: null,
  topics: [],
  license: 'MIT',
  stars: 0,
  pushedAt: '2026-08-30',
  archived: false,
  summary: null,
  onboardingEase: 60,
  goodFirstIssues: 2,
  hasContributing: true,
  checkedAt: '2026-09-03',
  ...over,
});

/*
 * Token lengths: name 2,2,2 (avg 2); description 2,3,0 (avg 5/3);
 * topics 1,0,0 (mean 1/3, floored to 1).
 *
 * "cache" in doc 0: 2*2/(0.4+0.6*2*3/5) + 2*1/1 = 4/1.12 + 2 = 5.5714
 *   impact round(255*5.5714/6.7714) = 210
 * "cache" in doc 1: 2/(0.4+0.6*3*3/5) = 2/1.48 = 1.3514, impact 135
 * idf: df 2 -> ln(1+1.5/2.5) = 0.4700; df 1 -> ln(1+2.5/1.5) = 0.9808
 * name term: tf 2 (length equals average), impact round(255*2/3.2) = 159
 */
const CORPUS: RepoDetails[] = [
  // Low onboardingEase (not Easy setup) but valid contributor signals -> flag 1.
  row({ name: 'x/alpha', description: 'cache cache', topics: ['cache'], stars: 999_999, language: 'Zig', onboardingEase: 10 }),
  // High onboardingEase (Easy setup) but no contributing guide -> flag 0.
  row({ name: 'y/beta', description: 'cache server store', stars: 999, onboardingEase: 90, hasContributing: false }),
  { name: 'z/gamma', missing: true },
];

const index = buildIndex(CORPUS);
const postings = (term: string) => index.shards[shardOf(term)][term];

const sources: SearchSources = {
  loadShard: async (n) => index.shards[n],
  loadDocs: async () => index.docs,
  names: () => CORPUS.map((r) => r.name),
};

describe('buildIndex', () => {
  it('matches the hand-computed BM25 impacts and IDF', () => {
    expect(postings('cach')).toEqual([47, 0, 210, 1, 135]);
    expect(postings('serv')).toEqual([98, 1, 135]);
    expect(postings('alpha')).toEqual([98, 0, 159]);
  });

  it('indexes a missing repository by name only', () => {
    expect(postings('gamma')).toEqual([98, 2, 159]);
  });

  it('does not index the language', () => {
    expect(index.shards[shardOf('zig')]).not.toHaveProperty('zig');
  });

  it('always emits 1024 shards', () => {
    expect(index.shards).toHaveLength(1024);
  });

  it('writes log-stars then flags', () => {
    // 999 stars: log10(1000)/6 = 0.5 -> 127.5 rounds to 128.
    // Flag 0/1 comes strictly from isBeginnerFriendly, not onboardingEase.
    expect([...index.docs]).toEqual([255, 128, 0, 1, 0, 0]);
  });

  it('does not mutate its input', () => {
    const before = structuredClone(CORPUS);
    buildIndex(CORPUS);
    expect(CORPUS).toEqual(before);
  });
});

describe('scoring the built index', () => {
  it('combines text share and star prior', async () => {
    const hits = await scoreQuery(sources, 'cache server');
    // doc 0: (0.47*210/255)/1.45 + 1.2;  doc 1: 135/255 + 1.2*128/255
    expect(hits.map((h) => h.ordinal)).toEqual([0, 1]);
    expect(hits[0].score).toBeCloseTo(1.466937, 5);
    expect(hits[1].score).toBeCloseTo(1.131765, 5);
  });

  it('counts an unknown term against every document', async () => {
    const [first] = await scoreQuery(sources, 'cache zzz');
    // (0.47*210/255) / (0.47 + ln 8) + 1.2
    expect(first.score).toBeCloseTo(1.351821, 5);
  });
});

describe('postings', () => {
  it('round-trips ordinals through deltas', () => {
    const hits: Hit[] = [[0, 255], [2, 1], [70_000, 9]];
    const encoded = encodePostings(1.234, hits);
    expect(encoded).toEqual([123, 0, 255, 2, 1, 69_998, 9]);
    expect(decodePostings({ t: encoded }, 't')).toEqual({ idf: 1.23, hits });
  });

  it('ignores inherited properties and rejects malformed lists', () => {
    expect(decodePostings({}, 'constructor')).toBeUndefined();
    expect(() => decodePostings({ t: [1, 2] }, 't')).toThrow(/corrupt/);
  });

  it('indexes and finds `constructor` like any other term', () => {
    const built = buildIndex([row({ name: 'a/b', description: 'constructor' })]);
    const shard = built.shards[shardOf('constructor')];
    expect(decodePostings(shard, 'constructor')?.hits.map(([o]) => o)).toEqual([0]);
  });
});

describe('isBeginnerFriendly', () => {
  const base = row({ name: 'a/b' });

  it.each<[string, Partial<RepoRow>, boolean]>([
    ['pushed exactly 6 months before the check', { pushedAt: '2026-03-03' }, false],
    ['pushed a day inside 6 months', { pushedAt: '2026-03-04' }, true],
    ['clamps month-end across February', { checkedAt: '2026-08-31', pushedAt: '2026-03-01' }, true],
    ['clamps month-end boundary', { checkedAt: '2026-08-31', pushedAt: '2026-02-28' }, false],
    ['no onboardingEase still passes when contributor signals pass', { onboardingEase: null }, true],
    ['zero good first issues', { goodFirstIssues: 0 }, false],
    ['missing goodFirstIssues', { goodFirstIssues: undefined }, false],
    ['null goodFirstIssues', { goodFirstIssues: null }, false],
    ['one good first issue', { goodFirstIssues: 1 }, true],
    ['no contributing guide', { hasContributing: false }, false],
    ['null contributing guide', { hasContributing: null }, false],
    ['missing contributing guide', { hasContributing: undefined }, false],
    ['no license', { license: null }, false],
    ['never pushed', { pushedAt: null }, false],
    ['archived', { archived: true }, false],
  ])('%s', (_, over, expected) => {
    expect(isBeginnerFriendly({ ...base, ...over })).toBe(expected);
  });

  it('rejects missing repositories', () => {
    expect(isBeginnerFriendly({ name: 'a/b', missing: true })).toBe(false);
  });
});

describe('isEasySetup', () => {
  const base = row({ name: 'a/b' });

  it.each<[string, Partial<RepoRow>, boolean]>([
    ['ease 50', { onboardingEase: 50 }, true],
    ['ease just under 50', { onboardingEase: 49.9 }, false],
    ['no ease score', { onboardingEase: null }, false],
  ])('%s', (_, over, expected) => {
    expect(isEasySetup({ ...base, ...over })).toBe(expected);
  });

  it('rejects missing repositories', () => {
    expect(isEasySetup({ name: 'a/b', missing: true })).toBe(false);
  });
});
