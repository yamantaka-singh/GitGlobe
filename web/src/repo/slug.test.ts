import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import type { TileManifest } from '../tile/loader';
import { slugOf, topicSlugs } from './slug';

const manifestOf = (...labels: string[]) =>
  ({ clusters: labels.map((label, id) => ({ id, label })) }) as unknown as TileManifest;

describe('slugOf', () => {
  it.each([
    ['Kubernetes', 'kubernetes'],
    ['C++ and Compilers', 'c-plus-plus-and-compilers'],
    ['Go and C#', 'go-and-c-sharp'],
    ['ASP.NET', 'asp-net'],
    ['Go and .NET', 'go-and-dot-net'],
    ['WebGL and three.js', 'webgl-and-three-js'],
    ['CSS and Résumés', 'css-and-resumes'],
    ['CI/CD', 'ci-cd'],
    ['  ../../etc/passwd?<b>&"', 'etc-passwd-b'],
    ['日本語', ''],
  ])('turns %j into %j', (label, slug) => {
    expect(slugOf(label)).toBe(slug);
  });
});

describe('topicSlugs', () => {
  it('leaves out clusters without a name', () => {
    expect([...topicSlugs(manifestOf('Go', 'cluster-1', 'C#'))]).toEqual([['go', 0], ['c-sharp', 2]]);
  });

  it('names both topics when two share an address', () => {
    expect(() => topicSlugs(manifestOf('Node.js', 'Rust', 'Node JS'))).toThrow(/"Node\.js" and "Node JS".*node-js/);
  });

  it('refuses a name that leaves no address', () => {
    expect(() => topicSlugs(manifestOf('日本語'))).toThrow(/"日本語"/);
  });

  it('gives every named topic of the real map its own address', () => {
    const path = new URL('../../public/tiles/manifest.json', import.meta.url);
    const slugs = topicSlugs(JSON.parse(readFileSync(path, 'utf8')) as TileManifest);
    expect(slugs.size).toBe(381);
    expect(new Set(slugs.values()).size).toBe(381);
    expect([...slugs.keys()].filter((slug) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))).toEqual([]);
    expect(slugs.get('kubernetes')).toBe(196);
  });
});
