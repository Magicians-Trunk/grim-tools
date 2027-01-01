/** The compile graph without one of a person's own steps, and what each step after it follows then. */
import { changedSoundly, nodeIn, takeOut } from './change-graph.ts';
import type { Followed } from './change-graph.ts';
import type { CompileGraph, GraphNode } from './compile-graph.ts';
import { GraphChangeError } from './graph-change-errors.ts';
import { BEFORE_COMPILE, everyNode } from './levels.ts';
import { WRITE_NODE } from './scrivener-graph.ts';
import { nodeType } from './stage-catalog.ts';
import type { NodeTypeName } from './stage-catalog.ts';
import { keepingCompile, withWaysLost } from './way-to-compile.ts';

/** The types of a person's own steps, which can go. The compile makes every other node. */
const OWN: readonly NodeTypeName[] = ['pre', 'post', 'make-project', 'ingest-script'];

/** Whether a node is a step of a person's own, which they add and can remove. */
export const isOwnStep = (node: GraphNode): boolean => OWN.includes(node.type);

/** The graph without a step, and what each step after it follows then. */
export interface RemovedNode {
  /** The changed graph. */
  graph: CompileGraph;
  /** What each step after the removed one follows then, and each way that goes with it. */
  follows: Followed[];
}

/** Whether a node takes files from the output of the node with this ID. */
const takesFrom = (node: GraphNode, id: string) =>
  (node.type === 'pre' || node.type === 'post' || node.type === 'make-project') &&
  node.settings.inputs.some((source) => 'node' in source && source.node === id);

/** Stops where the node is no step of a person's own, or where another takes its output. */
function refuseRemoval(graph: CompileGraph, id: string): void {
  const { node } = nodeIn(graph, id);
  if (!isOwnStep(node)) {
    const skip = nodeType(node.type).canSkip ? ' To leave this one out, skip it.' : '';
    throw new GraphChangeError(
      (nameOf) =>
        `"${nameOf(id)}" is not a step of your own, so it stays. Only a step of your own can go.${skip}`,
    );
  }
  const takers = everyNode(graph).filter(([, each]) => takesFrom(each, id));
  if (takers.length > 0) {
    throw new GraphChangeError((nameOf) => {
      const named = takers.map(([taker]) => `"${nameOf(taker)}"`).join(', ');
      return `${named} takes the output of "${nameOf(id)}", so "${nameOf(id)}" stays. Take that input out first.`;
    });
  }
}

/**
 * The graph without one of a person's own steps. Each step after it follows the step before it. One
 * that followed on a failure or on an exit code still does so, now of the step before. Any other
 * takes the branch of the wire to the step that goes. The display flag of a step that goes returns to
 * Write.
 *
 * @throws MissingNodeError When the graph has no node with the ID.
 * @throws GraphChangeError When the node is no step of a person's own, when another step takes its
 *   output, when a step that runs on its failure would then always run, or when the compile would no
 *   longer run where every tool works.
 * @returns The changed graph, and what each step after the removed one follows then.
 */
export function removeNode(graph: CompileGraph, id: string): RemovedNode {
  refuseRemoval(graph, id);
  let follows: Followed[] = [];
  const removed = changedSoundly(graph, (copy) => {
    const kept = keepingCompile(copy, () => (follows = takeOut(copy, id)));
    // The compile follows the steps that now lead on to it, and not none.
    const others = follows.filter(({ to, from }) => to !== BEFORE_COMPILE || from !== undefined);
    follows = withWaysLost(copy, kept.length === 0 ? follows : [...others, ...kept]);
    if (copy.display === id) {
      copy.display = WRITE_NODE;
    }
  });
  return { graph: removed, follows };
}
