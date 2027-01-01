import { describe, expect, it } from 'vite-plus/test';
import {
  chain,
  fixtureGraph,
  ingestScript,
  levelOf,
  withIngestScripts,
  wiresOf,
} from '../../test/graphs.ts';
import { outputStep } from '../compile/planned-steps.ts';
import { addIngestNode } from './add-nodes.ts';
import { bypassNode, limitNode } from './change-graph.ts';
import { moveNode } from './move-node.ts';
import { checkGraph, describeProblem } from './check-graph.ts';
import type { CompileGraph } from './compile-graph.ts';
import { collapseNodes } from './collapse-graph.ts';
import { readGraph, writeGraph } from './graph-json.ts';
import { AFTER_INGEST, BEFORE_INGEST, ROUND_TRIP } from './levels.ts';
import { nodeType } from './stage-catalog.ts';

/** The settings of a step of a person's own. */
const { settings: FETCH } = ingestScript('/bin/fetch');

/** A graph with two steps before the ingest and one after it. */
const both = () =>
  withIngestScripts({ fetch: ingestScript(), tidy: ingestScript() }, { mend: ingestScript() });

/** What the checks say of a graph. */
const problems = (graph: CompileGraph) =>
  checkGraph(graph).map((problem) => describeProblem(problem));

describe('the stages around the Ingest stage', () => {
  it('hold steps of your own, and After ingest ends with Check the round trip', () => {
    expect(nodeType(BEFORE_INGEST).holds).toEqual(['ingest-script']);
    expect(nodeType(AFTER_INGEST).holds).toEqual(['ingest-script', ROUND_TRIP]);
    const graph = fixtureGraph();
    expect(levelOf(graph, BEFORE_INGEST)).toMatchObject({ nodes: {}, wires: {} });
    expect(Object.keys(levelOf(graph, AFTER_INGEST).nodes)).toEqual([ROUND_TRIP]);
  });

  it('give a step of your own the settings that its box shows, and refuse the files of a post node', () => {
    const { settings } = nodeType('ingest-script');
    const given = { tool: '/bin/fetch', arguments: ['--latest'], environment: {} };
    expect(settings.parse(given)).toEqual({ ...given, shell: false, stopOnFailure: true });
    expect(settings.safeParse({ ...given, inputs: [] }).success).toBe(false);
    expect(settings.safeParse({ ...given, tool: 'fetch' }).success).toBe(false);
  });

  it('give Check the round trip whether it compiles again, and whether a difference stops the save', () => {
    const { settings } = nodeType(ROUND_TRIP);
    expect(settings.parse({})).toEqual({});
    const given = { compileAgain: false, stopBeforeSave: true };
    expect(settings.parse(given)).toEqual(given);
  });

  it('keep their settings in the file of the graph', () => {
    const graph = withIngestScripts(
      { fetch: ingestScript('/bin/fetch') },
      { mend: ingestScript() },
    );
    graph.nodes[AFTER_INGEST].nodes[ROUND_TRIP] = {
      type: ROUND_TRIP,
      bypassed: false,
      settings: { stopBeforeSave: true },
    };
    expect(readGraph(writeGraph(graph))).toMatchObject({
      nodes: {
        [BEFORE_INGEST]: { nodes: { fetch: { settings: FETCH } } },
        [AFTER_INGEST]: { nodes: { [ROUND_TRIP]: { settings: { stopBeforeSave: true } } } },
      },
    });
  });

  it('are no part of the compile', () => {
    const graph = withIngestScripts({ fetch: ingestScript() });
    for (const id of [BEFORE_INGEST, 'fetch', AFTER_INGEST, ROUND_TRIP]) {
      expect(outputStep(graph, id)).toBeUndefined();
    }
  });
});

describe('a new step of your own around the ingest', () => {
  it('goes at the end of Before ingest, named for its tool', () => {
    const one = addIngestNode(fixtureGraph(), FETCH);
    const two = addIngestNode(one.graph, FETCH);
    expect([one.id, two.id]).toEqual(['fetch', 'fetch-2']);
    expect(wiresOf(two.graph, BEFORE_INGEST)).toEqual(['fetch -> fetch-2']);
    expect(checkGraph(two.graph)).toEqual([]);
    expect(addIngestNode(fixtureGraph(), { ...FETCH, tool: '/' }).id).toBe('ingest-script');
  });

  it('goes before Check the round trip at the end of After ingest', () => {
    const { graph } = addIngestNode(
      addIngestNode(fixtureGraph(), FETCH, { before: AFTER_INGEST }).graph,
      FETCH,
      { before: AFTER_INGEST },
    );
    expect(wiresOf(graph, AFTER_INGEST)).toEqual(['fetch -> fetch-2', `fetch-2 -> ${ROUND_TRIP}`]);
    expect(checkGraph(graph)).toEqual([]);
  });

  it('goes beside another step, but never after Check the round trip or in a stage of the compile', () => {
    const { graph } = addIngestNode(withIngestScripts({ tidy: ingestScript() }), FETCH, {
      before: 'tidy',
    });
    expect(wiresOf(graph, BEFORE_INGEST)).toEqual(['fetch -> tidy']);
    expect(() => addIngestNode(graph, FETCH, { after: ROUND_TRIP })).toThrow(
      'After ingest ends with "check-the-round-trip", so no step goes after it.',
    );
    for (const before of ['before-compile', 'write']) {
      expect(() => addIngestNode(graph, FETCH, { before })).toThrow(
        `"${before}" is in no stage that holds a step of your own around the ingest: Before ingest or After ingest.`,
      );
    }
  });
});

describe('a move of a step around the ingest', () => {
  it('goes along its chain', () => {
    const moved = moveNode(both(), 'tidy', { before: 'fetch' });
    expect(wiresOf(moved, BEFORE_INGEST)).toEqual(['tidy -> fetch']);
    expect(wiresOf(moveNode(moved, 'tidy', { before: BEFORE_INGEST }), BEFORE_INGEST)).toEqual([
      'fetch -> tidy',
    ]);
  });

  it('goes between the two stages of the tab, and joins what it leaves', () => {
    const after = moveNode(both(), 'fetch', { before: AFTER_INGEST });
    expect(Object.keys(levelOf(after, BEFORE_INGEST).nodes)).toEqual(['tidy']);
    expect(wiresOf(after, AFTER_INGEST)).toEqual([`fetch -> ${ROUND_TRIP}`, 'mend -> fetch']);
    const before = moveNode(after, 'mend', { after: BEFORE_INGEST });
    expect(wiresOf(before, BEFORE_INGEST)).toEqual(['tidy -> mend']);
    expect(checkGraph(before)).toEqual([]);
    const alone = moveNode(withIngestScripts({}, { mend: ingestScript() }), 'mend', {
      before: BEFORE_INGEST,
    });
    expect(checkGraph(alone)).toEqual([]);
  });

  it('leaves the tab for no stage of the compile, and the other way round', () => {
    expect(() => moveNode(both(), 'fetch', { before: 'before-compile' })).toThrow(
      `"fetch" does not move to "before-compile". A step around the ingest can't become a step of the compile. It moves only between Before ingest and After ingest.`,
    );
    expect(() => moveNode(both(), 'placeholders', { before: 'fetch' })).toThrow(
      '"placeholders" does not move to "before-ingest".',
    );
  });

  it('never moves Check the round trip, or a step after it', () => {
    expect(() => moveNode(both(), ROUND_TRIP, { before: 'mend' })).toThrow(
      `"${ROUND_TRIP}" keeps its place.`,
    );
    expect(() => moveNode(both(), 'mend', { after: ROUND_TRIP })).toThrow('no step goes after it');
  });
});

describe('the checks of the stages around the ingest', () => {
  it('want one chain in each, with no branch', () => {
    const steps = { fetch: ingestScript(), tidy: ingestScript() };
    expect(problems(withIngestScripts(steps, {}, {}))).toEqual([
      'The steps of "before-ingest" are not one chain. Each step runs after the step before it, so wire them one after another.',
    ]);
    const branch = { a: { from: 'fetch', to: 'tidy', on: 'failure' as const } };
    expect(problems(withIngestScripts(steps, {}, branch))).toEqual([
      'The wire "a" has a branch, but only a wire between two nodes of After Compile, or from one pre-process node to another, can branch.',
    ]);
  });

  it('want Check the round trip last', () => {
    const graph = withIngestScripts({}, { mend: ingestScript() });
    graph.nodes[AFTER_INGEST].wires = chain(ROUND_TRIP, 'mend');
    expect(problems(graph)).toEqual([
      '"check-the-round-trip" is not the last step of "after-ingest", which ends with it. Put its wires back at the end of the chain.',
    ]);
  });

  it('let a step be skipped and limited, but not Check the round trip, which has its own switch', () => {
    const graph = withIngestScripts({ fetch: ingestScript() });
    expect(checkGraph(bypassNode(graph, 'fetch', true))).toEqual([]);
    expect(problems(bypassNode(graph, ROUND_TRIP, true))).toEqual([
      '"check-the-round-trip" is skipped, but its step always runs. Turn it on.',
    ]);
    expect(limitNode(graph, 'fetch', 5).nodes[BEFORE_INGEST].nodes.fetch!.settings.timeLimit).toBe(
      5,
    );
  });

  it('take no group', () => {
    const graph = withIngestScripts({ fetch: ingestScript() });
    expect(() => collapseNodes(graph, ['fetch'], 'Mine')).toThrow('"fetch" keeps its place');
  });
});
