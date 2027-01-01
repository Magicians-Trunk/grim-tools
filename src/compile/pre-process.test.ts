import * as path from 'node:path';
import { compileModel, runSteps, runStepsFrom, startState, stepOutput } from 'scriv-tools';
import { fixtureModel, ordered } from '../../test/fixture-project.ts';
import {
  fixtureGraph,
  levelOf,
  pre,
  toolSettings,
  withPres as graphWithPres,
} from '../../test/graphs.ts';
import { describe, expect, it } from 'vite-plus/test';
import { addPreNode } from '../graph/add-nodes.ts';
import { bypassNode } from '../graph/change-graph.ts';
import { checkGraph } from '../graph/check-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { collapseNodes } from '../graph/collapse-graph.ts';
import { BEFORE_COMPILE } from '../graph/levels.ts';
import { SUCCESS_EXIT_CODE } from '../graph/branches.ts';
import { PreProcessError } from './compile-graph-error.ts';
import type { Runs, ScriptRun } from './chain-path.ts';
import { checkPreProcessed, prePath, preProcessNodes } from './pre-process.ts';

/** The compile's options: the author, and a time that stays the same. */
const OPTIONS = { author: 'Ada', now: new Date(0) };

/** The settings of a pre-process node, for a tool of this name. */
const settingsFor = (name: string) =>
  toolSettings(path.join(path.sep, 'usr', 'local', 'bin', name));

/** Scrivener's graph for the fixture, with pre-process nodes fetch and fill in Before Compile. */
const withPres = (): CompileGraph =>
  graphWithPres({ fetch: pre(settingsFor('fetch').tool), fill: pre(settingsFor('fill').tool) });

/** Puts nodes of Before Compile into a group there. */
const grouped = (graph: CompileGraph, ...ids: string[]) => collapseNodes(graph, ids, 'Steps').graph;

/** A run of a pre-process node whose tool ended with this exit code, and made no files. */
const runWith = (exitCode: number): ScriptRun => ({
  exitCode,
  artifact: stepOutput({ written: [] }),
});

/** The run of each node whose tool ended with the exit code given for it. */
const ended = (codes: Record<string, number>): Runs =>
  new Map(Object.entries(codes).map(([id, code]) => [id, runWith(code)]));

/** A run that succeeded for each of these pre-process nodes. */
const ran = (...ids: string[]) =>
  ended(Object.fromEntries(ids.map((id) => [id, SUCCESS_EXIT_CODE])));

/** The compiled text of the fixture by a graph, given these runs. */
const compiled = async (graph: CompileGraph, runs?: Runs) =>
  await compileModel(ordered(await fixtureModel(), graph, runs), OPTIONS);

/** An exit code of a tool that fails. */
const FAILED = 1;

/** The wire from report to the end of Before Compile. */
const TO_COMPILE = 'report->before-compile';

/** An exit code that a tool ends with when it is busy. */
const BUSY = 75;

describe('the pre-process nodes', () => {
  it("are none for a project with no graph, and are in the graph's order", async () => {
    const graph = withPres();
    expect(preProcessNodes(undefined)).toEqual([]);
    expect(preProcessNodes(graph)).toEqual([
      { id: 'fetch', type: 'pre', settings: settingsFor('fetch') },
      { id: 'fill', type: 'pre', settings: settingsFor('fill') },
    ]);
  });

  it('leave out a bypassed node, and the nodes in a bypassed group', async () => {
    const graph = bypassNode(withPres(), 'fetch', true);
    expect(preProcessNodes(graph).map(({ id }) => id)).toEqual(['fill']);
    const steps = grouped(
      addPreNode(graph, settingsFor('tidy'), { before: 'fetch' }).graph,
      'tidy',
    );
    expect(preProcessNodes(steps).map(({ id }) => id)).toEqual(['tidy', 'fill']);
    expect(preProcessNodes(bypassNode(steps, 'group', true)).map(({ id }) => id)).toEqual(['fill']);
  });
});

describe('a compile with pre-process nodes', () => {
  it('stops before the compile until each one has run, with exit code 1', async () => {
    const model = await fixtureModel();
    const graph = withPres();
    await expect(() => runSteps(ordered(model, graph), OPTIONS)).rejects.toThrow(
      new PreProcessError(['fetch']),
    );
    await expect(() => runSteps(ordered(model, graph, ran('fetch')), OPTIONS)).rejects.toThrow(
      new PreProcessError(['fill']),
    );
    expect(new PreProcessError(['fetch', 'fill']).message).toBe(
      'The compile graph runs these pre-process nodes in Before Compile: "fetch", "fill". This compile has no run of them, which only project compile and project uncompile run. To compile without them, turn each one off with graph bypass.',
    );
  });

  it('compiles as Scrivener does once each one has run, or when each is bypassed', async () => {
    const model = await fixtureModel();
    const alone = await compileModel(model, OPTIONS);
    const graph = withPres();
    expect(await compiled(graph, ran('fetch', 'fill'))).toBe(alone);
    const off = bypassNode(bypassNode(graph, 'fetch', true), 'fill', true);
    expect(await compiled(off)).toBe(alone);
  });

  it('checks them again when it runs from a step onward', async () => {
    const model = await fixtureModel();
    const graph = withPres();
    const waits = ordered(model, graph);
    const start = startState(model, waits.order!.steps, OPTIONS);
    await expect(() => runStepsFrom(waits, 'project', start)).rejects.toThrow(PreProcessError);
    const runs = await runStepsFrom(ordered(model, graph, ran('fetch', 'fill')), 'project', start);
    expect(runs[0]!.id).toBe('project');
  });
});

describe('prePath', () => {
  it('gives each node that has not run, in order, then none', async () => {
    const graph = withPres();
    expect(prePath(undefined, undefined).next).toBeUndefined();
    expect(prePath(graph, undefined).next).toEqual({
      id: 'fetch',
      type: 'pre',
      settings: settingsFor('fetch'),
    });
    expect(prePath(graph, ran('fetch')).next?.id).toBe('fill');
    expect(prePath(graph, ran('fetch', 'fill')).next).toBeUndefined();
  });
});

describe('checkPreProcessed', () => {
  it('passes a graph with no pre-process node, and one whose nodes have run', async () => {
    const graph = withPres();
    expect(() => checkPreProcessed(undefined, undefined)).not.toThrow();
    expect(() => checkPreProcessed(graph, ran('fetch', 'fill'))).not.toThrow();
    expect(() => checkPreProcessed(graph, undefined)).toThrow(PreProcessError);
  });

  it('takes no output of a step script as the run of a pre-process node', async () => {
    const graph = withPres();
    const artifactOnly: Runs = new Map([['fetch', stepOutput({ written: [] })]]);
    expect(() => checkPreProcessed(graph, artifactOnly)).toThrow(new PreProcessError(['fetch']));
  });

  it('passes a graph with no pre-process nodes', () => {
    expect(() => checkPreProcessed(fixtureGraph(), undefined)).not.toThrow();
  });

  it('stops at a node with no wire to the end of the stage, once it has run', () => {
    const graph = graphWithPres({ fetch: pre() }, {});
    expect(() => checkPreProcessed(graph, ran('fetch'))).toThrow(
      new PreProcessError(['fetch'], { stopped: true }),
    );
  });
});

/**
 * Scrivener's graph with fetch and fill in Before Compile, and report on a branch from fetch for how
 * its tool ends, which leads on to the end of the stage.
 */
function withReport(on: 'failure' | number, stopOnFailure = true): CompileGraph {
  const graph = withPres();
  const { nodes, wires } = levelOf(graph, BEFORE_COMPILE);
  nodes.fetch = pre(settingsFor('fetch').tool, { stopOnFailure });
  nodes.report = pre(settingsFor('report').tool);
  wires['fetch->report'] = { from: 'fetch', to: 'report', on };
  wires[TO_COMPILE] = { from: 'report', to: BEFORE_COMPILE };
  expect(checkGraph(graph)).toEqual([]);
  return graph;
}

describe('a chain of pre-process nodes with branches', () => {
  it('goes on after a success, and leaves out the branch for a failure', async () => {
    const graph = withReport('failure');
    expect(prePath(graph, ended({ fetch: SUCCESS_EXIT_CODE })).next?.id).toBe('fill');
    expect(prePath(graph, ran('fetch', 'fill')).next).toBeUndefined();
    expect(() => checkPreProcessed(graph, ran('fetch', 'fill'))).not.toThrow();
  });

  it('goes on to the branch for a failure, and reaches the compile along it', async () => {
    const graph = withReport('failure');
    expect(prePath(graph, ended({ fetch: FAILED })).next?.id).toBe('report');
    const reported = ended({ fetch: FAILED, report: SUCCESS_EXIT_CODE });
    expect(prePath(graph, reported).next).toBeUndefined();
    expect(() => checkPreProcessed(graph, reported)).not.toThrow();
    expect(await compiled(graph, reported)).toBe(await compileModel(await fixtureModel(), OPTIONS));
  });

  it('goes on to the branch for one exit code, and stops on any other failure', async () => {
    const graph = withReport(BUSY);
    expect(prePath(graph, ended({ fetch: BUSY })).next?.id).toBe('report');
    const failed = ended({ fetch: FAILED });
    expect(prePath(graph, failed).next).toBeUndefined();
    expect(() => checkPreProcessed(graph, failed)).toThrow(
      new PreProcessError(['fetch'], { stopped: true, failed: ['fetch'] }),
    );
  });

  it('goes on where the branch joins the chain again', () => {
    const graph = withReport('failure');
    const { wires } = levelOf(graph, BEFORE_COMPILE);
    delete wires[TO_COMPILE];
    wires.join = { from: 'report', to: 'fill' };
    expect(checkGraph(graph)).toEqual([]);
    const reported = ended({ fetch: FAILED, report: SUCCESS_EXIT_CODE });
    expect(() => checkPreProcessed(graph, reported)).toThrow(new PreProcessError(['fill']));
    const all = ended({ fetch: FAILED, report: SUCCESS_EXIT_CODE, fill: SUCCESS_EXIT_CODE });
    expect(() => checkPreProcessed(graph, all)).not.toThrow();
  });

  it('stops before the compile after a failure with no branch for it, and names the node', async () => {
    const graph = withPres();
    const failed = ended({ fetch: FAILED });
    expect(prePath(graph, failed).next).toBeUndefined();
    const error = new PreProcessError(['fetch'], { stopped: true, failed: ['fetch'] });
    await expect(async () =>
      runSteps(ordered(await fixtureModel(), graph, failed), OPTIONS),
    ).rejects.toThrow(error);
    expect(error.stopped).toBe(true);
    expect(error.message).toBe(
      'The chain of pre-process nodes stops at "fetch", before the end of Before Compile, so the compile does not run. The tool of "fetch" failed. Correct what made it fail, or give the node a branch that leads on for how its tool ends.',
    );
  });

  it('goes on after a failure when the node does not stop the chain on one', async () => {
    const graph = withReport('failure', false);
    expect(prePath(graph, ended({ fetch: FAILED })).next?.id).toBe('fill');
    const all = ended({ fetch: FAILED, fill: SUCCESS_EXIT_CODE, report: SUCCESS_EXIT_CODE });
    expect(() => checkPreProcessed(graph, all)).not.toThrow();
  });

  it('stops at a node that is turned off and has no wire on, as a tool that succeeds does', () => {
    const graph = bypassNode(graphWithPres({ fetch: pre() }, {}), 'fetch', true);
    expect(() => checkPreProcessed(graph, undefined)).toThrow(
      new PreProcessError(['fetch'], { stopped: true }),
    );
  });

  it('stops at a branch that leads nowhere, once its node has run', async () => {
    const graph = withReport('failure');
    delete levelOf(graph, BEFORE_COMPILE).wires[TO_COMPILE];
    const reported = ended({ fetch: FAILED, report: SUCCESS_EXIT_CODE });
    expect(() => checkPreProcessed(graph, reported)).toThrow(
      new PreProcessError(['report'], { stopped: true }),
    );
    expect(new PreProcessError(['report'], { stopped: true }).message).toBe(
      'The chain of pre-process nodes stops at "report", before the end of Before Compile, so the compile does not run. "report" has no wire that leads on when its tool succeeds. Add one to the next node, or to "before-compile", the end of the stage.',
    );
  });
});

/** Scrivener's graph with a group in Before Compile that holds fetch, then fill. */
const withGroup = () => grouped(withPres(), 'fetch', 'fill');

describe('a chain of pre-process nodes in a group', () => {
  it('runs inside the group, and leaves it for the compile', async () => {
    const graph = withGroup();
    expect(prePath(graph, undefined).next?.id).toBe('fetch');
    expect(prePath(graph, ran('fetch')).next?.id).toBe('fill');
    expect(() => checkPreProcessed(graph, ran('fetch', 'fill'))).not.toThrow();
  });

  it('stops inside the group, and names the node there', async () => {
    expect(() => checkPreProcessed(withGroup(), ended({ fetch: FAILED }))).toThrow(
      new PreProcessError(['fetch'], { stopped: true, failed: ['fetch'] }),
    );
  });

  it('passes through a group or a node that is turned off', async () => {
    const graph = withGroup();
    expect(() => checkPreProcessed(bypassNode(graph, 'group', true), undefined)).not.toThrow();
    const off = bypassNode(withGroup(), 'fetch', true);
    expect(prePath(off, undefined).next?.id).toBe('fill');
  });
});
