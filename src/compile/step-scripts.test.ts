import * as path from 'node:path';
import { fixtureModel, keepingGraph, ordered } from '../../test/fixture-project.ts';
import { fixtureGraph } from '../../test/graphs.ts';
import { describe, expect, it } from 'vite-plus/test';
import { bypassNode, scriptNode } from '../graph/change-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { scrivenerGraph, WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { StepScript } from '../graph/step-script.ts';
import {
  compileModel,
  runSteps,
  startState,
  stateBefore,
  stateDocument,
  STEP_STATE_VERSION,
  stepInputSchema,
  stepOutput,
  stepText,
} from 'scriv-tools';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import type { StepRun, StepScriptOutput } from 'scriv-tools';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import { ScriptedStepError } from './compile-graph-error.ts';
import type { Runs, ScriptRun } from './chain-path.ts';
import { checkSteps, isScripted, plannedSteps } from './planned-steps.ts';
import { stepInput } from './step-scripts.ts';

/** The compile's options: the author, and a time that stays the same. */
const OPTIONS = { author: 'Ada', now: new Date(0) };

/** A script in a step's place. */
const SCRIPT: StepScript = {
  tool: '/usr/local/bin/stand-in',
  arguments: [],
  environment: {},
  shell: false,
};

/** The text after the last step of a run. */
const lastText = (runs: StepRun[]) => stepText(runs.at(-1)!.state);

/** The run of the step with this ID, in a compile by Scrivener's graph of the project. */
const scrivenerRun = async (model: GrimSpecModel, id: string) =>
  (await runSteps(ordered(model, await scrivenerGraph(model)), OPTIONS)).find(
    (run) => run.id === id,
  )!;

/** The output of each script, by its step's ID. */
const given = (outputs: [string, StepScriptOutput | ScriptRun][]): Runs => new Map(outputs);

/** Runs the compile by a graph, given what each tool that has run gave. */
const runBy = async (model: GrimSpecModel, graph: CompileGraph, runs?: Runs) =>
  await runSteps(ordered(model, graph, runs), OPTIONS);

/** The output of a script that does what its step does in Scrivener's order. */
const sameAs = async (model: GrimSpecModel, id: string): Promise<StepScriptOutput> => ({
  version: STEP_STATE_VERSION,
  state: stateDocument((await scrivenerRun(model, id)).state),
});

describe('a script in place of a step', () => {
  it('stops the compile when the compile has no output from it', async () => {
    const model = await fixtureModel();
    const graph = scriptNode(await scrivenerGraph(model), 'transformations', SCRIPT);
    await expect(() => runBy(model, graph)).rejects.toThrow(
      new ScriptedStepError('transformations'),
    );
    expect(new ScriptedStepError('transformations').message).toBe(
      'The compile graph puts a script in place of the step "transformations". This compile has no output from the script, which only project compile and project uncompile run. To compile without it, take the script out with graph script --undo.',
    );
  });

  it('takes no run of a pre-process or post node as its output', async () => {
    const model = await fixtureModel();
    const graph = scriptNode(await scrivenerGraph(model), 'transformations', SCRIPT);
    await expect(() =>
      runBy(model, graph, given([['transformations', { exitCode: 0 }]])),
    ).rejects.toThrow(new ScriptedStepError('transformations'));
  });

  it('runs the steps before it, and gives the state before it as its input', async () => {
    const model = await fixtureModel();
    const graph = scriptNode(await scrivenerGraph(model), 'transformations', SCRIPT);
    const step = plannedSteps(graph).find(isScripted)!;
    expect(step).toMatchObject({ id: 'transformations', type: 'punctuation', script: SCRIPT });
    const before = await stateBefore(ordered(model, graph), 'transformations', OPTIONS);
    const input = stepInput(step, before);
    expect(input).toEqual({
      version: STEP_STATE_VERSION,
      project: model.project.dir,
      step: { id: 'transformations', type: 'punctuation' },
      state: stateDocument(before),
    });
    expect(stepInputSchema.parse(JSON.parse(JSON.stringify(input)))).toEqual(input);
    expect(stateDocument(before)).toEqual(
      stateDocument((await scrivenerRun(model, 'late-placeholders')).state),
    );
  });

  it('carries the compile on from its output', async () => {
    const model = await fixtureModel();
    const graph = scriptNode(await scrivenerGraph(model), 'transformations', SCRIPT);
    const done = await runBy(
      model,
      graph,
      given([['transformations', await sameAs(model, 'transformations')]]),
    );
    expect(await lastText(done)).toBe(await compileModel(model, OPTIONS));
    const skipped = given([['transformations', await sameAs(model, 'late-placeholders')]]);
    const bypassed = bypassNode(await scrivenerGraph(model), 'transformations', true);
    expect(await lastText(await runBy(model, graph, skipped))).toBe(
      await lastText(await runBy(model, bypassed)),
    );
  });

  it.each(['assemble-binder', 'styles', 'text-to-markdown'])(
    'stands in for the stage or the group %s, with its boxes inside it',
    async (id) => {
      const model = await fixtureModel();
      const graph = scriptNode(await scrivenerGraph(model), id, SCRIPT);
      const steps = plannedSteps(graph);
      expect(steps.filter(isScripted).map((step) => step.id)).toEqual([id]);
      const output = given([[id, await sameAs(model, id)]]);
      expect(await lastText(await runBy(model, graph, output))).toBe(
        await compileModel(model, OPTIONS),
      );
    },
  );

  it("takes Write's output artifact, and keeps the state before Write", async () => {
    const model = await fixtureModel();
    const graph = scriptNode(await scrivenerGraph(model), WRITE_NODE, SCRIPT);
    const artifact = stepOutput({ written: [path.join(path.sep, 'out', 'Notes.md')] });
    const runs = await runBy(model, graph, given([[WRITE_NODE, artifact]]));
    expect(runs.at(-1)!.id).toBe(WRITE_NODE);
    expect(await lastText(runs)).toBe(await compileModel(model, OPTIONS));
  });

  it('needs no output when its step is bypassed', async () => {
    const model = await fixtureModel();
    const graph = bypassNode(
      scriptNode(await scrivenerGraph(model), 'transformations', SCRIPT),
      'transformations',
      true,
    );
    expect(await lastText(await runBy(model, graph))).toContain('Hello “world” — fine… – it’s');
  });
});

/** The fixture's model, opened through a `.grimspec` that keeps this graph. */
const keeping = async (graph: CompileGraph) => keepingGraph(await fixtureModel(), graph);

describe('the check of the steps', () => {
  it('never lets a stage that the compile needs be bypassed, and names the graph file', async () => {
    const scripted = scriptNode(fixtureGraph(), 'assemble-binder', SCRIPT);
    const kept = await keeping(scripted);
    const file = path.join(kept.project.grimspec!, COMPILE_GRAPH_FILE);
    const bypassed = bypassNode(scripted, 'assemble-binder', true);
    expect(() => checkSteps(bypassed, kept.project)).toThrow(
      `The compile graph in ${file} skips the steps "assemble-binder"`,
    );
  });
});

describe('stepInput', () => {
  it("names a layout step's section type", async () => {
    const model = await fixtureModel();
    const step = { id: 'layout:part', type: 'layout' as const, bypassed: false, sectionType: 'T' };
    const input = stepInput(step, startState(model, [step], OPTIONS));
    expect(input.step).toEqual({ id: 'layout:part', type: 'layout', sectionType: 'T' });
    expect(input.state.branchedLayouts).toEqual(['T']);
  });
});
