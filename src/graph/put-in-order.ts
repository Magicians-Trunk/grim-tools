/** The compile graph with the steps of Fill in and replace back in the order that Scrivener runs them. */
import { changed } from './change-graph.ts';
import { inScrivenerOrder } from './check-graph.ts';
import { isGroup } from './compile-graph.ts';
import type { CompileGraph, GraphNode, Level } from './compile-graph.ts';
import { GraphChangeError } from './graph-change-errors.ts';
import { FILL_IN, wiredOrder } from './levels.ts';
import { nodeType } from './stage-catalog.ts';
import { wiresBetween } from './wires.ts';

/** The place of a step in Scrivener's order. That of a group is the place of its first step there. */
const rankOf = (node: GraphNode): number =>
  isGroup(node)
    ? Math.min(...Object.values(node.nodes).map(rankOf))
    : nodeType(FILL_IN).holds.indexOf(node.type);

/** Puts the steps of a level, and of the groups in it, in Scrivener's order. */
function sortSteps(level: Level): void {
  const order = wiredOrder(level).toSorted(
    (one, other) => rankOf(level.nodes[one]!) - rankOf(level.nodes[other]!),
  );
  level.wires = wiresBetween(order.slice(1).map((id, at) => [order[at]!, id]));
  Object.values(level.nodes).filter(isGroup).forEach(sortSteps);
}

/**
 * The graph with the steps of Fill in and replace in the order that Scrivener compiles them, those of
 * each group in it too. A skipped step stays skipped.
 *
 * @throws GraphChangeError When a group holds steps that Scrivener runs others between.
 */
export function putInOrder(graph: CompileGraph): CompileGraph {
  const sorted = changed(graph, (copy) => sortSteps(copy.nodes.settings.nodes[FILL_IN]));
  if (!inScrivenerOrder(sorted)) {
    throw new GraphChangeError(
      (nameOf) =>
        `A group in "${nameOf(FILL_IN)}" holds steps that Scrivener runs other steps between, so its steps can't go back in Scrivener's order.`,
    );
  }
  return sorted;
}
