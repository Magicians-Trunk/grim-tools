/**
 * The order that a compile graph gives a project's compile, for scriv-tools to run: the graph's
 * steps, each bypassed one off, with the output of each script in a step's place and the settings of
 * the Ingest stage. The model that it runs on leaves out the settings of each box that the graph
 * skips.
 */
import type { CompileGroup, CompileOrder, CompileStep, StepScriptOutput } from 'scriv-tools';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { filledIn } from '../graph/levels.ts';
import { ingestSettingsIn } from '../graph/ingest-settings.ts';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import type { Runs } from './chain-path.ts';
import { ScriptedStepError } from './compile-graph-error.ts';
import { checkSteps, isScripted, plannedSteps } from './planned-steps.ts';
import type { PlannedStep } from './planned-steps.ts';
import { checkPreProcessed } from './pre-process.ts';
import { withoutSkipped } from './skipped-boxes.ts';

/** The compile group that a graph keeps, if it keeps one: the part of the project to compile. */
export const compileGroupIn = (graph: CompileGraph): CompileGroup | undefined =>
  graph.nodes['assemble-binder'].nodes['compile-group'].settings?.group;

/**
 * The language and region that a graph keeps for the dates, the times and the number words of its
 * compile. None where they follow the computer's.
 */
export const compileLanguageIn = (graph: CompileGraph): string | undefined =>
  filledIn(graph).flatMap(([, node]) =>
    node.type === 'placeholders' ? [node.settings?.language] : [],
  )[0];

/** The output of the script in a step's place, which stops the compile when there is none. */
function scriptOutput(id: string, runs: Runs): StepScriptOutput {
  const given = runs?.get(id);
  if (given === undefined || 'exitCode' in given) {
    throw new ScriptedStepError(id);
  }
  return given;
}

/** A step of the graph, as the compile runs it. */
function compileStep(step: PlannedStep, runs: Runs): CompileStep {
  if (isScripted(step)) {
    const { script: _script, ...rest } = step;
    return { ...rest, output: () => scriptOutput(step.id, runs) };
  }
  return step;
}

/**
 * The order that a graph gives a project's compile. The compile stops before its first step when
 * the graph bypasses a step that the compile cannot skip, or when a pre-process node on the way to
 * the compile has not run. It stops at a script that has given no output.
 *
 * @param model - The model to compile.
 * @param graph - The compile graph.
 * @param runs - What each tool that has run gave, by its node's ID.
 * @returns The order, for the model's `order`.
 */
export function graphOrder(
  model: GrimSpecModel,
  graph: CompileGraph,
  runs?: Runs,
): CompileOrder & Required<Pick<CompileOrder, 'checkStart' | 'steps'>> {
  return {
    steps: plannedSteps(graph).map((step) => compileStep(step, runs)),
    source: ingestSettingsIn(graph),
    checkStart: () => {
      checkSteps(graph, model.project);
      checkPreProcessed(graph, runs);
    },
  };
}

/**
 * A model whose compile runs by a graph: in its order, in its language where it keeps one, and
 * without the settings of each box that it skips.
 *
 * @param model - The model to compile.
 * @param graph - The compile graph.
 * @param runs - What each tool that has run gave, by its node's ID.
 * @returns The model, with its order.
 */
export const compiledBy = (
  model: GrimSpecModel,
  graph: CompileGraph,
  runs?: Runs,
): GrimSpecModel => ({
  ...withoutSkipped(model, graph),
  language: compileLanguageIn(graph) ?? model.language,
  order: graphOrder(model, graph, runs),
});
