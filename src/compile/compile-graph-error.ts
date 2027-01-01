/** The compile graphs that no project can compile by. */
import { NamePatternError, OrderError } from 'scriv-tools';
import { BEFORE_COMPILE } from '../graph/levels.ts';

/**
 * A compile graph that a project cannot compile by: one that bypasses a step that it cannot skip,
 * puts a script in place of a step that the compile has no output from, or runs a pre-process
 * node that has not run.
 */
export class CompileGraphError extends OrderError {}

/**
 * Does the work of a node, and names the node where a name pattern of it stops the work.
 *
 * @param node - The node's ID.
 * @param work - The work.
 * @throws {@link CompileGraphError} Where a pattern is too long, or takes too many steps to match.
 */
export async function forNode<Result>(node: string, work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof NamePatternError) {
      throw new CompileGraphError(`The compile graph can't run "${node}". ${error.message}`, {
        cause: error,
      });
    }
    throw error;
  }
}

/** The end of a run of the graph's tools on copies, which changed nothing of the project. */
export class UnchangedError extends CompileGraphError {
  /** Why the run ended, as a clause with no full stop. */
  readonly clause: string;
  /** What follows the clause, such as what a tool printed, from the space before it. */
  readonly more: string;

  constructor(clause: string, more = '') {
    super(`Nothing changed, because ${clause}.${more}`);
    this.clause = clause;
    this.more = more;
  }
}

/**
 * A compile graph that puts a script in place of a step, when the compile has no output from it.
 */
export class ScriptedStepError extends CompileGraphError {
  /** The node ID of the step that the script stands in for. */
  readonly step: string;

  constructor(step: string) {
    super(
      `The compile graph puts a script in place of the step "${step}". This compile has no output from the script, which only project compile and project uncompile run. To compile without it, take the script out with graph script --undo.`,
    );
    this.name = 'ScriptedStepError';
    this.step = step;
  }
}

/** How to get the chain on from a node that ends it: its tool failed, or no wire leads on from it. */
const wayOn = (node: string, failed: boolean) =>
  failed
    ? `The tool of "${node}" failed. Correct what made it fail, or give the node a branch that leads on for how its tool ends.`
    : `"${node}" has no wire that leads on when its tool succeeds. Add one to the next node, or to "${BEFORE_COMPILE}", the end of the stage.`;

/**
 * A compile graph whose chain of pre-process nodes does not reach the compile: nodes on its path have
 * not run, or the path stops before the end of the stage.
 */
export class PreProcessError extends CompileGraphError {
  /**
   * The IDs of the pre-process nodes on the path that have not run, in the graph's order. When the
   * path stops, the IDs of the nodes that end it.
   */
  readonly nodes: readonly string[];
  /** The path stops before the compile, at `nodes`, which have all run. */
  readonly stopped: boolean;
  /** The IDs of those of `nodes` whose tool failed, where the path stops. */
  readonly failed: readonly string[];

  constructor(
    nodes: readonly string[],
    { stopped = false, failed = [] }: { stopped?: boolean; failed?: readonly string[] } = {},
  ) {
    const named = nodes.map((node) => `"${node}"`).join(', ');
    super(
      stopped
        ? `The chain of pre-process nodes stops at ${named}, before the end of Before Compile, so the compile does not run. ${nodes.map((node) => wayOn(node, failed.includes(node))).join(' ')}`
        : `The compile graph runs these pre-process nodes in Before Compile: ${named}. This compile has no run of them, which only project compile and project uncompile run. To compile without them, turn each one off with graph bypass.`,
    );
    this.name = 'PreProcessError';
    this.nodes = nodes;
    this.stopped = stopped;
    this.failed = failed;
  }
}
