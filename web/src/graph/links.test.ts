import { describe, expect, it } from 'vitest';

import {
  decodeGraph,
  EDGE_DEPENDS_ON,
  EDGE_SIMILAR_TO,
  EDGE_USED_WITH,
  encodeGraph,
  KIND_SHIFT,
  WEIGHT_OUTGOING,
} from './format';
import { linksOf } from './links';

const out = (kind: number, weight: number) => WEIGHT_OUTGOING | (kind << KIND_SHIFT) | weight;
const into = (kind: number, weight: number) => (kind << KIND_SHIFT) | weight;

/** Node 0 has every edge; nodes 1-5 are only ever targets. */
const graph = decodeGraph(
  encodeGraph({
    rank: new Float32Array(6),
    offsets: Uint32Array.from([0, 5, 5, 5, 5, 5, 5]),
    targets: Uint32Array.from([1, 2, 3, 4, 5]),
    weights: Uint16Array.from([
      out(EDGE_DEPENDS_ON, 10),
      out(EDGE_USED_WITH, 90),
      into(EDGE_DEPENDS_ON, 5),
      into(EDGE_DEPENDS_ON, 50),
      out(EDGE_SIMILAR_TO, 99),
    ]),
    ambient: new Uint32Array(0),
    layoutVersion: 2,
  }),
);

describe('linksOf', () => {
  it('splits links by direction and kind, strongest first', () => {
    expect(linksOf(graph, 0)).toEqual({
      dependents: [4, 3],
      dependencies: [2, 1],
      alternatives: [5],
    });
  });

  it('lists a repository once when several links reach it', () => {
    const twice = decodeGraph(
      encodeGraph({
        rank: new Float32Array(2),
        offsets: Uint32Array.from([0, 2, 2]),
        targets: Uint32Array.from([1, 1]),
        weights: Uint16Array.from([out(EDGE_DEPENDS_ON, 1), out(EDGE_USED_WITH, 9)]),
        ambient: new Uint32Array(0),
        layoutVersion: 2,
      }),
    );
    expect(linksOf(twice, 0).dependencies).toEqual([1]);
  });

  it('keeps every link of a hub', () => {
    const n = 1_000;
    const hub = decodeGraph(
      encodeGraph({
        rank: new Float32Array(n + 1),
        offsets: Uint32Array.from({ length: n + 2 }, (_, i) => (i === 0 ? 0 : n)),
        targets: Uint32Array.from({ length: n }, (_, i) => i + 1),
        weights: new Uint16Array(n).fill(into(EDGE_DEPENDS_ON, 1)),
        ambient: new Uint32Array(0),
        layoutVersion: 2,
      }),
    );
    expect(linksOf(hub, 0).dependents).toHaveLength(n);
  });

  it('is empty for a repository with no links', () => {
    expect(linksOf(graph, 3)).toEqual({ dependents: [], dependencies: [], alternatives: [] });
  });
});
