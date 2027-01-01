/**
 * The path of the post nodes after the compile, for their runner, such as `runPostNodes`. After
 * the compile, it runs each node that `postPath` gives next, with the program, arguments and
 * files that `postProgram`, `postRuns` and `postInputFiles` give. For a Make Project node, it
 * calls `makeProject`. It keeps each node's run, by the node's ID: its exit code, and its output
 * artifact. Wires between the nodes branch on success, failure or an exit code, as pipes in a
 * shell do, so the next node follows from how each one ended.
 */
import type { CompileGraph } from '../graph/compile-graph.ts';
import { SUCCESS_EXIT_CODE } from '../graph/branches.ts';
import { AFTER_COMPILE } from '../graph/levels.ts';
import { levelPath, runOf } from './chain-path.ts';
import type { ChainNode, Runs } from './chain-path.ts';

/** A node of After Compile that a runner runs: a post node, or a Make Project node. */
type AfterNode = ChainNode<'post' | 'make-project'>;

/** Where the chain of post nodes has got to, from the runs so far. */
export interface PostPath {
  /** The first post node or Make Project node on the path that has not run, in the graph's order, or none. */
  next?: AfterNode;
  /**
   * The IDs of the post nodes where the path stops: each node whose tool failed, and from which
   * no wire carries the chain on. None when every tool on the path succeeded, or a branch took
   * each failure on.
   */
  stopped: string[];
}

/** Whether a node ran, and its tool failed. */
function failed(runs: Runs, id: string): boolean {
  const run = runOf(runs, id);
  return run !== undefined && run.exitCode !== SUCCESS_EXIT_CODE;
}

/**
 * The path of the post nodes after the compile, from the runs so far. The path starts at each post node that
 * follows no other. From a post node that ran, it goes along each wire that `carriesOn`
 * gives for the tool's exit code. A bypassed node passes the path on along its wires with no
 * branch.
 *
 * @param graph - The compile graph, if the project has one.
 * @param runs - The run of each post node so far, by its ID.
 * @returns The next post node to run, and the nodes where the path stops. The chain is done when
 *   no node is next.
 */
export function postPath(graph: CompileGraph | undefined, runs: Runs): PostPath {
  if (graph === undefined) {
    return { stopped: [] };
  }
  const { waiting, ends } = levelPath(graph.nodes[AFTER_COMPILE], ['post', 'make-project'], runs);
  const [next] = waiting;
  return {
    ...(next === undefined ? {} : { next }),
    stopped: ends.filter((id) => failed(runs, id)),
  };
}
