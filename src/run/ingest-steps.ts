/** The run of a person's own steps around the ingest: those of Before ingest, or of After ingest. */
import { levelPath, runOf } from '../compile/chain-path.ts';
import type { ScriptRun } from '../compile/chain-path.ts';
import { CompileGraphError } from '../compile/compile-graph-error.ts';
import { SUCCESS_EXIT_CODE } from '../graph/branches.ts';
import type { CompileGraph, GraphNode, Level } from '../graph/compile-graph.ts';
import type { AFTER_INGEST, BEFORE_INGEST } from '../graph/levels.ts';
import { OWN_PLACES, takesGrimspec } from '../graph/post-arguments.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { runChain } from './run-chain.ts';
import type { ChainRun } from './run-chain.ts';
import type { ChainTools } from './tools.ts';

/** A stage of a person's own steps around the ingest. */
export type AroundIngest = typeof BEFORE_INGEST | typeof AFTER_INGEST;

/** The settings of a step around the ingest as the runner takes them: it gets no files, and makes none. */
const runSettings = (settings: NodeSettings<'ingest-script'>): NodeSettings<'post'> => ({
  ...settings,
  inputs: [],
  runFor: 'all-files',
});

/** A step around the ingest as the runner takes it. */
const asRun = (node: GraphNode): GraphNode =>
  node.type === 'ingest-script'
    ? { ...node, type: 'post', settings: runSettings(node.settings) }
    : node;

/** The steps of a stage around the ingest that are on, by their IDs, with their settings as they run. */
export const ingestTools = (
  { nodes }: CompileGraph,
  stage: AroundIngest,
): [id: string, settings: NodeSettings<'post'>][] =>
  Object.entries(nodes[stage].nodes).flatMap(([id, node]): [string, NodeSettings<'post'>][] =>
    node.type === 'ingest-script' && !node.bypassed ? [[id, runSettings(node.settings)]] : [],
  );

/** A step around the ingest whose tool failed. */
export interface FailedStep {
  /** The step's ID. */
  id: string;
  /** The full path of its tool. */
  tool: string;
  /** Whether its failure stopped the chain, so that nothing after it runs. */
  stops: boolean;
}

/** How the steps of a stage around the ingest ended. */
export interface IngestRun extends ChainRun {
  /** The full path of the tool of each step that was on as the run started, by the step's ID. */
  tools: Record<string, string>;
}

/** Each step whose tool failed in a run, in the order that they ran. */
export const failedSteps = ({ nodes, stopped, tools }: IngestRun): FailedStep[] =>
  Object.entries(nodes)
    .filter(([, { exitCode }]) => exitCode !== SUCCESS_EXIT_CODE)
    .map(([id]) => ({ id, tool: tools[id]!, stops: stopped.includes(id) }));

/** Where the steps around an ingest run. */
export interface IngestStepsPlace {
  /** The full path of the project's `.scriv`. */
  project: string;
  /** The folder that the ingest reads, where a step with no folder of its own runs. */
  outputFolder: string;
  /** The full path of the project's `.grimspec`, which `<$grimspecfolder>` stands for. */
  grimspec: string | undefined;
}

/** Stops where a step takes the `.grimspec` of a project that has none. */
function refuseNoGrimspec(steps: ReturnType<typeof ingestTools>, grimspec: string | undefined) {
  const taker = steps.find(([, settings]) => takesGrimspec(settings.arguments));
  if (grimspec === undefined && taker !== undefined) {
    const { grimspec: named } = OWN_PLACES;
    throw new CompileGraphError(
      `No step around the ingest ran, because "${taker[0]}" takes ${named}, and the project has no .grimspec. Take ${named} out of its arguments, or put the project in a .grimspec.`,
    );
  }
}

/** Where the chain of a stage around the ingest has got to. It stops only where a step says so. */
function stepPath({ nodes, wires }: Level, runs: ReadonlyMap<string, ScriptRun>) {
  const { waiting, ends } = levelPath({ nodes, wires }, ['post'], runs);
  const [next] = waiting;
  const stops = (id: string) => {
    const node = nodes[id]!;
    const failed = (runOf(runs, id)?.exitCode ?? SUCCESS_EXIT_CODE) !== SUCCESS_EXIT_CODE;
    return failed && node.type === 'post' && node.settings.stopOnFailure;
  };
  return { ...(next === undefined ? {} : { next }), stopped: ends.filter(stops) };
}

/**
 * Runs a person's own steps before or after the ingest, one after another, as `runPostNodes` runs the
 * post nodes. Check the round trip runs no tool, so the chain passes it.
 *
 * @param graph - The compile graph.
 * @param stage - The stage, by its ID.
 * @param place - The project, and the folder that the ingest reads.
 * @param tools - What the run needs of its caller.
 * @param stop - A person's stop, which ends the run under way.
 * @returns How each step that ran ended, the step where the chain stopped on a failure, and the tools
 *   of the stage.
 * @throws {@link CompileGraphError} Before any step runs, where one takes `<$grimspecfolder>` and the
 *   project has no `.grimspec`.
 */
export async function runIngestSteps(
  graph: CompileGraph,
  stage: AroundIngest,
  place: IngestStepsPlace,
  tools: ChainTools,
  stop: AbortSignal,
): Promise<IngestRun> {
  const steps = ingestTools(graph, stage);
  refuseNoGrimspec(steps, place.grimspec);
  const { nodes, wires } = graph.nodes[stage];
  const level: Level = {
    nodes: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, asRun(node)])),
    wires,
  };
  const saved = { ...place, savedAs: place.outputFolder, written: [], toFolder: true };
  const ran = await runChain((runs) => stepPath(level, runs), saved, tools, stop);
  return { ...ran, tools: Object.fromEntries(steps.map(([id, { tool }]) => [id, tool])) };
}
