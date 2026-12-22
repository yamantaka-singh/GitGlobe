import { EDGE_SIMILAR_TO, type Neighbour, neighboursOf, type RepoGraph } from './format';

/** Node ordinals, strongest link first, each at most once. */
export interface RepoLinks {
  dependents: number[];
  dependencies: number[];
  alternatives: number[];
}

/** Two repositories can share several links; the panel lists repositories. */
const nodesOf = (links: readonly Neighbour[]): number[] => [
  ...new Set(links.map((link) => link.node)),
];

/** What the detail panel lists for one repository, read from `graph.bin`. */
export function linksOf(graph: RepoGraph, node: number): RepoLinks {
  const links = neighboursOf(graph, node, Infinity).sort((p, q) => q.weight - p.weight);
  const similar = links.filter((link) => link.kind === EDGE_SIMILAR_TO);
  const depends = links.filter((link) => link.kind !== EDGE_SIMILAR_TO);
  return {
    dependents: nodesOf(depends.filter((link) => !link.outgoing)),
    dependencies: nodesOf(depends.filter((link) => link.outgoing)),
    alternatives: nodesOf(similar),
  };
}
