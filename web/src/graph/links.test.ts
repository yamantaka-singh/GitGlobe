import { describe, expect, it } from 'vitest';

import { decodeGraph, EDGE_DEPENDS_ON, EDGE_SIMILAR_TO, EDGE_USED_WITH, encodeGraph, KIND_SHIFT, WEIGHT_OUTGOING } from './format';
import { linesOf, linksOf, MAX_LINES, relationsOf } from './links';

const out = (kind: number, weight: number) => WEIGHT_OUTGOING | (kind << KIND_SHIFT) | weight;
const into = (kind: number, weight: number) => (kind << KIND_SHIFT) | weight;

/** Node 0 has every link given; the others are only ever at the far end. */
const graphOf = (links: ReadonlyArray<readonly [node: number, weight: number]>) => {
  const nodes = Math.max(0, ...links.map(([node]) => node)) + 1;
  return decodeGraph(
    encodeGraph({
      rank: new Float32Array(nodes),
      offsets: Uint32Array.from({ length: nodes + 1 }, (_, i) => (i === 0 ? 0 : links.length)),
      targets: Uint32Array.from(links, ([node]) => node),
      weights: Uint16Array.from(links, ([, weight]) => weight),
      ambient: new Uint32Array(0),
      layoutVersion: 2,
    }),
  );
};

describe('linksOf', () => {
  it('takes a link one way for a dependency, and the same link both ways for a shared star', () => {
    const graph = graphOf([
      [1, out(EDGE_DEPENDS_ON, 10)],
      [2, out(EDGE_DEPENDS_ON, 90)],
      [3, into(EDGE_DEPENDS_ON, 5)],
      [4, into(EDGE_DEPENDS_ON, 50)],
      [5, out(EDGE_DEPENDS_ON, 70)],
      [5, into(EDGE_DEPENDS_ON, 70)],
      [6, out(EDGE_SIMILAR_TO, 99)],
    ]);
    expect(linksOf(graph, 0)).toEqual({ dependency: [2, 1], dependent: [4, 3], together: [5] });
  });

  it('keeps a dependency between two projects that the same people also star', () => {
    const uses = graphOf([[1, out(EDGE_DEPENDS_ON, 30)], [1, out(EDGE_DEPENDS_ON, 80)], [1, into(EDGE_DEPENDS_ON, 80)]]);
    expect(linksOf(uses, 0)).toEqual({ dependency: [1], dependent: [], together: [1] });
    const isUsed = graphOf([[1, out(EDGE_DEPENDS_ON, 80)], [1, into(EDGE_DEPENDS_ON, 30)], [1, into(EDGE_DEPENDS_ON, 80)]]);
    expect(linksOf(isUsed, 0)).toEqual({ dependency: [], dependent: [1], together: [1] });
  });

  it('sees that two projects use each other when the two links differ', () => {
    const graph = graphOf([[1, out(EDGE_DEPENDS_ON, 30)], [1, into(EDGE_DEPENDS_ON, 40)]]);
    expect(linksOf(graph, 0)).toEqual({ dependency: [1], dependent: [1], together: [] });
  });

  it('believes a graph that does say which links are shared stars', () => {
    const graph = graphOf([[1, out(EDGE_USED_WITH, 30)], [1, into(EDGE_USED_WITH, 30)], [2, out(EDGE_USED_WITH, 9)]]);
    expect(linksOf(graph, 0)).toEqual({ dependency: [], dependent: [], together: [1, 2] });
  });

  it('keeps every link of a hub', () => {
    const hub = graphOf(Array.from({ length: 1000 }, (_, i) => [i + 1, into(EDGE_DEPENDS_ON, 1)] as const));
    expect(linksOf(hub, 0).dependent).toHaveLength(1000);
  });

  it('is empty for a project with no links', () => {
    expect(linksOf(graphOf([[1, out(EDGE_DEPENDS_ON, 1)]]), 1)).toEqual({ dependency: [], dependent: [], together: [] });
  });
});

describe('relationsOf', () => {
  it('gives each shared star once, and the strongest links first', () => {
    const graph = graphOf([[1, out(EDGE_DEPENDS_ON, 7)], [1, into(EDGE_DEPENDS_ON, 7)], [2, into(EDGE_DEPENDS_ON, 9)]]);
    expect(relationsOf(graph, 0)).toEqual([
      { node: 2, weight: 9, relation: 'dependent' },
      { node: 1, weight: 7, relation: 'together' },
    ]);
  });
});

describe('linesOf', () => {
  it('leaves room for every kind beside a crowd of dependents', () => {
    const crowd = Array.from({ length: 200 }, (_, i) => [i + 1, into(EDGE_DEPENDS_ON, 900)] as const);
    const own = Array.from({ length: 40 }, (_, i) => [i + 201, out(EDGE_DEPENDS_ON, 1)] as const);
    const shared = Array.from({ length: 20 }, (_, i) => [[i + 241, out(EDGE_DEPENDS_ON, 2)], [i + 241, into(EDGE_DEPENDS_ON, 2)]] as const).flat();
    const lines = linesOf(graphOf([...crowd, ...own, ...shared]), 0);
    const count = (relation: string) => lines.filter((l) => l.relation === relation).length;
    expect(lines).toHaveLength(MAX_LINES);
    expect([count('dependency'), count('together'), count('dependent')]).toEqual([32, 16, 16]);
  });

  it('draws all the links of a project with few', () => {
    expect(linesOf(graphOf([[1, into(EDGE_DEPENDS_ON, 3)], [2, out(EDGE_DEPENDS_ON, 3)]]), 0)).toHaveLength(2);
  });
});
