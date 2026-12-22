import { EDGE_SIMILAR_TO, EDGE_USED_WITH, neighboursOf, type RepoGraph } from './format';

/** What another project is to this one: it uses this one, this one uses it, or the same people star both. */
export type Relation = 'dependent' | 'dependency' | 'together';

export interface Link {
  node: number;
  weight: number;
  relation: Relation;
}

/**
 * Every link of a project except likeness, strongest first.
 *
 * `graph.bin` marks every link as a dependency. It still tells the two kinds apart: the
 * pipeline writes a shared star both ways with one weight (`replace_used_with_edges`),
 * and a dependency one way. So a link out and a link back of the same weight are a
 * shared star, and what is left over is a dependency. Two projects can have both.
 *
 * Weights are rounded, most of them to 0. So two projects that use each other, which is
 * rare, look like a shared star. Only a graph that keeps the kind can tell.
 */
export function relationsOf(graph: RepoGraph, node: number): Link[] {
  const links = neighboursOf(graph, node, Infinity).filter((link) => link.kind !== EDGE_SIMILAR_TO);
  /** Weights of the links in, for each project. */
  const back = new Map<number, number[]>();
  for (const { node: other, weight, outgoing } of links) {
    if (!outgoing) back.set(other, [...(back.get(other) ?? []), weight]);
  }

  const found: Link[] = [];
  for (const { node: other, weight, outgoing, kind } of links) {
    if (!outgoing) continue;
    const weights = back.get(other) ?? [];
    const pair = weights.indexOf(weight);
    if (pair >= 0) back.set(other, weights.filter((_, i) => i !== pair));
    found.push({ node: other, weight, relation: pair >= 0 || kind === EDGE_USED_WITH ? 'together' : 'dependency' });
  }
  for (const [other, weights] of back) for (const weight of weights) found.push({ node: other, weight, relation: 'dependent' });
  return found.sort((p, q) => q.weight - p.weight);
}

/** Lines drawn for one project. A hub has over a thousand links, and all of them at once hide the map. */
export const MAX_LINES = 64;
/** What a project uses, and what the same people star, get a fair share, however many projects use it. */
const MAX_DEPENDENCIES = 32;
const MAX_TOGETHER = 16;

/** The links of a project that the globe draws. */
export function linesOf(graph: RepoGraph, node: number): Link[] {
  const links = relationsOf(graph, node);
  const some = (relation: Relation, most: number) => links.filter((l) => l.relation === relation).slice(0, most);
  const own = [...some('dependency', MAX_DEPENDENCIES), ...some('together', MAX_TOGETHER)];
  return [...own, ...some('dependent', MAX_LINES - own.length)];
}

/** Node ordinals, strongest link first, each at most once. */
export type RepoLinks = Readonly<Record<Relation, readonly number[]>>;

/** What the detail panel lists for one project. */
export function linksOf(graph: RepoGraph, node: number): RepoLinks {
  const links = relationsOf(graph, node);
  const nodesOf = (relation: Relation) => [...new Set(links.filter((l) => l.relation === relation).map((l) => l.node))];
  return { dependent: nodesOf('dependent'), dependency: nodesOf('dependency'), together: nodesOf('together') };
}
