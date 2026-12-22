import { EDGE_SIMILAR_TO, neighboursOf, type RepoGraph } from './format';

/** Node ordinals, strongest link first. */
export interface RepoLinks {
  dependents: number[];
  dependencies: number[];
  alternatives: number[];
}

/** What the detail panel lists for one repository, read from `graph.bin`. */
export function linksOf(graph: RepoGraph, node: number): RepoLinks {
  const links = neighboursOf(graph, node, Infinity).sort((p, q) => q.weight - p.weight);
  const similar = links.filter((link) => link.kind === EDGE_SIMILAR_TO);
  const depends = links.filter((link) => link.kind !== EDGE_SIMILAR_TO);
  return {
    dependents: depends.filter((link) => !link.outgoing).map((link) => link.node),
    dependencies: depends.filter((link) => link.outgoing).map((link) => link.node),
    alternatives: similar.map((link) => link.node),
  };
}
