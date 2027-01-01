/** The compile group that a compile starts from, where nobody names another. */
import { DRAFT_GROUP, readKeptGroup } from 'scriv-tools';
import type { CompileGroup, Project } from 'scriv-tools';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { compileGroupIn } from './graph-order.ts';

/**
 * The compile group that a compile starts from: the one that the project's compile graph keeps, else
 * the one that the project keeps, else the Draft folder.
 *
 * @param graph - The project's compile graph, or none where it has none.
 * @param project - The project.
 * @param selected - The binder IDs of the items that the binder has selected. A kept selection names
 *   no items of its own, so it takes these.
 */
export function startGroup(
  graph: CompileGraph | undefined,
  project: Project,
  selected: string[] = [],
): CompileGroup {
  const group = (graph && compileGroupIn(graph)) ?? readKeptGroup(project) ?? DRAFT_GROUP;
  return group.kind === 'selection' && group.ids.length === 0
    ? { kind: 'selection', ids: selected }
    : group;
}
