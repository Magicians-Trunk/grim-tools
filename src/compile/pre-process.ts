/**
 * The pre-process nodes of the compile graph, and the pieces that their runner needs, such as
 * `runPreNodes`. A pre-process node runs a person's own tool before the compile, and the tool
 * can change the project. The runner runs each node that `prePath` gives, with the
 * program, arguments and files that `postProgram`, `postRuns` and `postInputFiles` give. It
 * keeps each node's run, by the node's ID: its tool's exit code, and its output artifact. Wires
 * between pre-process nodes branch as post nodes' do, so the next node follows from how the tool
 * ended. Once the path reaches the end of the stage, the runner reads the model again, since the
 * compile reads the project as the pre-process nodes left it, and compiles.
 */
import type { CompileGraph, Level } from '../graph/compile-graph.ts';
import { isGroup } from '../graph/compile-graph.ts';
import { BEFORE_COMPILE, wiredOrder } from '../graph/levels.ts';
import { SUCCESS_EXIT_CODE } from '../graph/branches.ts';
import { levelPath, runOf } from './chain-path.ts';
import type { ChainNode, ChainPath, Runs } from './chain-path.ts';
import { PreProcessError } from './compile-graph-error.ts';

/** A pre-process node, by its ID, with its settings. */
export type PreProcessNode = ChainNode<'pre'>;

/** The pre-process nodes of a level that are on, in the order its wires give, each group opened. */
function levelNodes(level: Level, bypassed: boolean): PreProcessNode[] {
  return wiredOrder(level).flatMap((id): PreProcessNode[] => {
    const node = level.nodes[id]!;
    const off = bypassed || node.bypassed;
    if (isGroup(node)) {
      return levelNodes(node, off);
    }
    return node.type === 'pre' && !off ? [{ id, type: node.type, settings: node.settings }] : [];
  });
}

/**
 * The pre-process nodes that run before the compile, in the graph's order. A bypassed node, or one in
 * a bypassed group, does not run, so the list leaves it out.
 *
 * @param graph - The compile graph, if the project has one.
 * @returns The nodes, or none for a project with no graph.
 */
export function preProcessNodes(graph: CompileGraph | undefined): PreProcessNode[] {
  return graph === undefined ? [] : levelNodes(graph.nodes[BEFORE_COMPILE], false);
}

/**
 * The chain's path through Before Compile to the end of the stage: the nodes on it that wait to run,
 * and the nodes where it stops, once none waits and none leads to the end. A stage with no node
 * leads on to the compile.
 */
function pathToCompile(graph: CompileGraph | undefined, runs: Runs): ChainPath<'pre'> {
  if (graph === undefined) {
    return { waiting: [], ends: [] };
  }
  const { waiting, ends, reached } = levelPath(graph.nodes[BEFORE_COMPILE], ['pre'], runs);
  return { waiting, ends: reached.has(BEFORE_COMPILE) ? [] : ends };
}

/** Where the chain of pre-process nodes has got to, from the runs so far. */
export interface PrePath {
  /** The first pre-process node on the path that has not run, in the graph's order, or none. */
  next?: PreProcessNode;
  /** The IDs of the nodes where the path stops before the end of the stage. */
  stopped: string[];
}

/**
 * The path of the pre-process nodes to the compile, from the runs so far, as `postPath` gives that of
 * the post nodes after it.
 *
 * @param graph - The compile graph, if the project has one.
 * @param runs - The run of each node so far, by its ID.
 * @returns The next node to run, and the nodes where the path stops.
 */
export function prePath(graph: CompileGraph | undefined, runs: Runs): PrePath {
  const { waiting, ends } = pathToCompile(graph, runs);
  const [next] = waiting;
  return { ...(next === undefined ? {} : { next }), stopped: ends };
}

/**
 * Checks that the chain of pre-process nodes reaches the compile: no node on its path waits to run,
 * and the path does not stop before it.
 *
 * @param graph - The compile graph, if the project has one.
 * @param runs - The run of each node so far, by its ID.
 * @throws {@link PreProcessError} When a node on the path has not run, or the path stops before
 *   the compile, with the nodes that end it.
 */
export function checkPreProcessed(graph: CompileGraph | undefined, runs: Runs): void {
  const { waiting, ends } = pathToCompile(graph, runs);
  if (waiting.length > 0) {
    throw new PreProcessError(waiting.map(({ id }) => id));
  }
  if (ends.length > 0) {
    const failed = ends.filter(
      (id) => (runOf(runs, id)?.exitCode ?? SUCCESS_EXIT_CODE) !== SUCCESS_EXIT_CODE,
    );
    throw new PreProcessError(ends, { stopped: true, failed });
  }
}
