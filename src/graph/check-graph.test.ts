import { describe, expect, it } from 'vite-plus/test';
import {
  chain,
  FILL_IN,
  fixtureGraph,
  levelOf,
  nodeOf,
  post,
  pre,
  withPosts,
  withPres,
} from '../../test/graphs.ts';
import { checkGraph, describeProblem, inScrivenerOrder } from './check-graph.ts';
import { collapseNodes } from './collapse-graph.ts';
import { AFTER_COMPILE, BEFORE_COMPILE } from './levels.ts';
import { nodeType, STAGE_CATALOG } from './stage-catalog.ts';

/** The fixture's graph with the steps of Fill in and replace in this order. */
function filledIn(...steps: string[]) {
  const graph = fixtureGraph();
  Object.assign(levelOf(graph, FILL_IN), { wires: chain(...steps) });
  return graph;
}

/** The steps of Fill in and replace, with the replacements after the transformations. */
const LATE_REPLACEMENTS = [
  'statistics',
  'placeholders',
  'format-replacements',
  'late-placeholders',
  'transformations',
  'project-replacements',
];

describe('the checks of a compile graph', () => {
  it('find nothing in a graph that is whole', () => {
    expect(checkGraph(fixtureGraph())).toEqual([]);
  });

  it('find a wire to a node that its group does not hold, and one that comes from none', () => {
    const graph = withPosts({ lint: post('/bin/lint') });
    const { wires } = levelOf(graph, AFTER_COMPILE);
    wires.loose = { from: 'nowhere', to: 'lint' };
    wires.out = { from: 'lint', to: 'write' };
    expect(checkGraph(graph)).toEqual([
      { kind: 'wire-to-nowhere', wire: 'loose', end: 'from', node: 'nowhere' },
      { kind: 'wire-to-nowhere', wire: 'out', end: 'to', node: 'write' },
    ]);
  });

  it('find a wire from inside a group to a node outside it', () => {
    const { graph } = collapseNodes(fixtureGraph(), ['placeholders'], 'Steps');
    levelOf(graph, 'group').wires.out = { from: 'placeholders', to: 'transformations' };
    expect(checkGraph(graph)).toContainEqual({
      kind: 'wire-to-nowhere',
      wire: 'out',
      end: 'to',
      node: 'transformations',
    });
  });

  it('find a loop, with the nodes on its way', () => {
    const graph = fixtureGraph();
    levelOf(graph, FILL_IN).wires.back = { from: 'late-placeholders', to: 'placeholders' };
    expect(checkGraph(graph)).toContainEqual({
      kind: 'loop',
      nodes: ['placeholders', 'project-replacements', 'format-replacements', 'late-placeholders'],
    });
  });

  it('find an ID that names two nodes, in two stages or in a group', () => {
    const graph = withPosts({ styles: post('/bin/styles') });
    expect(checkGraph(graph)).toEqual([{ kind: 'repeated-id', node: 'styles' }]);
  });

  it('find a display flag on no node', () => {
    const graph = fixtureGraph();
    graph.display = 'gone';
    expect(checkGraph(graph)).toEqual([{ kind: 'display-to-nowhere', node: 'gone' }]);
  });

  it('take the display flag on a node inside a group', () => {
    const { graph } = collapseNodes(fixtureGraph(), ['placeholders'], 'Steps');
    graph.display = 'placeholders';
    expect(checkGraph(graph)).toEqual([]);
  });

  it("find steps out of Scrivener's order, which call for the order flag", () => {
    const graph = filledIn(...LATE_REPLACEMENTS);
    expect(inScrivenerOrder(graph)).toBe(false);
    expect(checkGraph(graph)).toEqual([{ kind: 'order-flag', ownOrder: true }]);
    expect(checkGraph({ ...graph, ownOrder: true })).toEqual([]);
  });

  it("find the order flag on steps in Scrivener's order", () => {
    const graph = { ...fixtureGraph(), ownOrder: true };
    expect(checkGraph(graph)).toEqual([{ kind: 'order-flag', ownOrder: false }]);
  });
});

describe('the checks of the wires that keep one order', () => {
  it.each([
    ['the stages', undefined],
    ['"settings"', 'settings'],
    ['"join-and-write"', 'join-and-write'],
    ['"text-to-markdown"', 'text-to-markdown'],
  ])('find another wire in %s', (named, frame) => {
    const graph = fixtureGraph();
    const level = frame === undefined ? graph : levelOf(graph, frame);
    const [first, last] = [Object.keys(level.nodes)[0]!, Object.keys(level.nodes).at(-1)!];
    level.wires.extra = { from: first, to: last };
    const problem = { kind: 'fixed-wires' as const, ...(frame === undefined ? {} : { frame }) };
    expect(checkGraph(graph)).toEqual([problem]);
    expect(describeProblem(problem)).toBe(
      `The wires of ${named} are not those of the compile. Its steps do not move, so put the wires back as graph show prints them for a new graph.`,
    );
  });

  it('find a wire that is gone, and one that goes the other way', () => {
    const graph = fixtureGraph();
    const { wires } = levelOf(graph, 'join-and-write');
    delete wires['separators->write'];
    expect(checkGraph(graph)).toEqual([{ kind: 'fixed-wires', frame: 'join-and-write' }]);
    wires['write->separators'] = { from: 'write', to: 'separators' };
    expect(checkGraph(graph)).toEqual([{ kind: 'fixed-wires', frame: 'join-and-write' }]);
  });
});

describe('the checks of the steps of Fill in and replace', () => {
  it('find steps that are not one chain, there or in a group there', () => {
    const forked = fixtureGraph();
    levelOf(forked, FILL_IN).wires.jump = { from: 'statistics', to: 'transformations' };
    const problem = { kind: 'not-one-chain' as const, frame: FILL_IN };
    expect(checkGraph(forked)).toEqual([problem]);
    expect(describeProblem(problem)).toBe(
      'The steps of "fill-in-and-replace" are not one chain. Each step runs on the text of the step before it, so wire them one after another.',
    );
    const { graph } = collapseNodes(fixtureGraph(), ['statistics', 'placeholders'], 'Steps');
    levelOf(graph, 'group').wires = {};
    expect(checkGraph(graph)).toEqual([{ kind: 'not-one-chain', frame: 'group' }]);
  });

  it('take a group with no steps', () => {
    const graph = fixtureGraph();
    const level = levelOf(graph, FILL_IN);
    level.nodes.empty = {
      type: 'group',
      bypassed: false,
      settings: { name: 'Empty' },
      nodes: {},
      wires: {},
    };
    level.wires.last = { from: 'transformations', to: 'empty' };
    expect(checkGraph(graph)).toEqual([]);
  });

  it('find a step that is not there, and a step that the frame does not hold', () => {
    const graph = fixtureGraph();
    const level = levelOf(graph, FILL_IN);
    delete level.nodes.transformations;
    delete level.wires['late-placeholders->transformations'];
    level.nodes.lint = post('/bin/lint');
    level.nodes.again = { type: 'placeholders', bypassed: false };
    Object.assign(level.wires, chain('late-placeholders', 'lint', 'again'));
    const problems = checkGraph(graph);
    expect(problems).toEqual(
      expect.arrayContaining([
        { kind: 'misplaced-node', node: 'lint', frame: FILL_IN },
        { kind: 'misplaced-node', node: 'again', frame: FILL_IN },
        { kind: 'missing-step', node: 'transformations', frame: FILL_IN },
      ]),
    );
    expect(problems.slice(0, 3).map((problem) => describeProblem(problem))).toEqual([
      '"lint" is in "fill-in-and-replace", which holds no such node. Move it to the stage or the group of steps that holds it.',
      '"again" is in "fill-in-and-replace", which holds no such node. Move it to the stage or the group of steps that holds it.',
      '"fill-in-and-replace" has no "transformations", which it always holds. Put the step back. To leave its work out, skip it.',
    ]);
  });
});

/** Two post nodes, lint and publish. */
const twoPosts = () => ({ lint: post('/bin/lint'), publish: post('/bin/publish') });

describe('the checks of post nodes', () => {
  it('take a branch on success, failure or an exit code from one post node to another', () => {
    const graph = withPosts(
      { ...twoPosts(), report: post('/bin/report'), retry: post('/bin/retry') },
      {
        ...chain('lint', 'publish'),
        failed: { from: 'lint', to: 'report', on: 'failure' },
        busy: { from: 'lint', to: 'retry', on: 75 },
        done: { from: 'report', to: 'publish', on: 'success' },
      },
    );
    expect(checkGraph(graph)).toEqual([]);
  });

  it('find a branch on a wire that does not lead from one post node to another', () => {
    const { graph } = collapseNodes(withPosts(twoPosts()), ['publish'], 'Site');
    levelOf(graph, AFTER_COMPILE).wires['lint->group']!.on = 'failure';
    expect(checkGraph(graph)).toEqual([{ kind: 'branch-off-chain', wire: 'lint->group' }]);
    const steps = fixtureGraph();
    levelOf(steps, FILL_IN).wires['statistics->placeholders']!.on = 'failure';
    expect(checkGraph(steps)).toEqual([
      { kind: 'branch-off-chain', wire: 'statistics->placeholders' },
    ]);
  });

  it('find a step of the compile, or a pre-process node, in After Compile', () => {
    const graph = withPosts(twoPosts());
    const level = levelOf(graph, AFTER_COMPILE);
    level.nodes.fetch = pre('/bin/fetch');
    level.nodes.punctuation = { type: 'transformations', bypassed: false };
    expect(checkGraph(graph)).toEqual([
      { kind: 'misplaced-node', node: 'fetch', frame: AFTER_COMPILE },
      { kind: 'misplaced-node', node: 'punctuation', frame: AFTER_COMPILE },
    ]);
  });

  it('find a failure branch that loops back on its chain', () => {
    const graph = withPosts(twoPosts());
    const back = { from: 'publish', to: 'lint', on: 'failure' as const };
    levelOf(graph, AFTER_COMPILE).wires.again = back;
    expect(checkGraph(graph)).toEqual([{ kind: 'loop', nodes: ['lint', 'publish'] }]);
  });
});

/** Two pre-process nodes, fetch and fill. */
const twoPres = () => ({ fetch: pre('/bin/fetch'), fill: pre('/bin/fill') });

describe('the checks of pre-process nodes', () => {
  it("take a chain of them on to the compile, in Scrivener's order", () => {
    const graph = withPres(twoPres());
    expect(checkGraph(graph)).toEqual([]);
    expect(inScrivenerOrder(graph)).toBe(true);
  });

  it('find a post node, or a step in a group, that is not one', () => {
    const { graph } = collapseNodes(withPres(twoPres()), ['fill'], 'Fill');
    levelOf(graph, 'group').nodes.lint = post('/bin/lint');
    expect(checkGraph(graph)).toEqual([
      { kind: 'misplaced-node', node: 'lint', frame: BEFORE_COMPILE },
    ]);
  });

  it('find a wire to the end of the stage from another stage, and one out of the end', () => {
    const graph = withPosts({ lint: post('/bin/lint') });
    levelOf(graph, AFTER_COMPILE).wires.end = { from: 'lint', to: AFTER_COMPILE };
    expect(checkGraph(graph)).toEqual([
      { kind: 'wire-to-nowhere', wire: 'end', end: 'to', node: AFTER_COMPILE },
    ]);
    const before = withPres(twoPres());
    levelOf(before, BEFORE_COMPILE).wires.start = { from: BEFORE_COMPILE, to: 'fetch' };
    expect(checkGraph(before)).toContainEqual({
      kind: 'wire-to-nowhere',
      wire: 'start',
      end: 'from',
      node: BEFORE_COMPILE,
    });
  });

  it('find a stage with no wire to its end, with the last steps of its chains', () => {
    const graph = withPres(twoPres(), chain('fetch', 'fill'));
    const fault = { kind: 'no-way-on' as const, nodes: ['fill'] };
    expect(checkGraph(graph)).toEqual([fault]);
    expect(checkGraph(withPres(twoPres(), {}))).toEqual([
      { kind: 'no-way-on', nodes: ['fetch', 'fill'] },
    ]);
    expect(describeProblem(fault)).toBe(
      'No wire leads to the end of Before Compile, so the compile never runs. Add a wire to "before-compile" from "fill".',
    );
  });

  it('take a branch on success, failure or an exit code from one to another', () => {
    const graph = withPres(
      { ...twoPres(), report: pre('/bin/report'), retry: pre('/bin/retry') },
      {
        ...chain('fetch', 'fill', BEFORE_COMPILE),
        failed: { from: 'fetch', to: 'report', on: 'failure' },
        busy: { from: 'fetch', to: 'retry', on: 75 },
        done: { from: 'report', to: 'fill', on: 'success' },
        later: { from: 'retry', to: BEFORE_COMPILE },
      },
    );
    expect(checkGraph(graph)).toEqual([]);
  });

  it('find a branch from one to the end, and a branch that loops back on its chain', () => {
    const graph = withPres(twoPres());
    const { wires } = levelOf(graph, BEFORE_COMPILE);
    wires['fill->before-compile']!.on = 'success';
    wires.again = { from: 'fill', to: 'fetch', on: 'failure' };
    expect(checkGraph(graph)).toEqual([
      { kind: 'loop', nodes: ['fetch', 'fill'] },
      { kind: 'branch-off-chain', wire: 'fill->before-compile' },
    ]);
    expect(describeProblem({ kind: 'branch-off-chain', wire: 'in' })).toBe(
      'The wire "in" has a branch, but only a wire between two nodes of After Compile, or from one pre-process node to another, can branch.',
    );
  });
});

/** Each type of node that the fixture's graph holds one of, by whether the compile can skip it. */
const ones = (canSkip: boolean) =>
  Object.keys(STAGE_CATALOG).filter(
    (name) => nodeType(name).canSkip === canSkip && !nodeType(name).repeats,
  );

describe('the check of the steps a compile cannot skip', () => {
  it.each(ones(false))('finds %s bypassed', (id) => {
    const graph = fixtureGraph();
    nodeOf(graph, id).bypassed = true;
    expect(checkGraph(graph)).toEqual([{ kind: 'unskippable-bypassed', node: id }]);
  });

  it.each(ones(true))('takes %s bypassed', (id) => {
    const graph = fixtureGraph();
    nodeOf(graph, id).bypassed = true;
    expect(checkGraph(graph)).toEqual([]);
  });

  it('finds the box of a section type or a layout bypassed, but not the box of a style', () => {
    const graph = fixtureGraph();
    const skipped = ['section-type:T-HEADING', 'layout:L-HEADING'];
    skipped.forEach((id) => {
      nodeOf(graph, id).bypassed = true;
    });
    Object.values(levelOf(graph, 'your-styles').nodes).forEach((node) => {
      node.bypassed = true;
    });
    expect(Object.keys(levelOf(graph, 'your-styles').nodes).length).toBeGreaterThan(0);
    expect(checkGraph(graph)).toEqual(
      skipped.map((node) => ({ kind: 'unskippable-bypassed', node })),
    );
    expect(describeProblem({ kind: 'unskippable-bypassed', node: 'project' })).toBe(
      '"project" is skipped, but its step always runs. Turn it on.',
    );
  });

  it('takes a script in their place, but not a bypass', () => {
    const graph = fixtureGraph();
    graph.nodes.project.script = {
      tool: '/bin/fill',
      arguments: [],
      environment: {},
      shell: false,
    };
    expect(checkGraph(graph)).toEqual([]);
    graph.nodes.project.bypassed = true;
    expect(checkGraph(graph)).toEqual([{ kind: 'unskippable-bypassed', node: 'project' }]);
  });
});

describe("Scrivener's order", () => {
  it('takes post nodes one after another', () => {
    expect(inScrivenerOrder(withPosts({ lint: post(), publish: post() }))).toBe(true);
  });

  it('opens each group, and reads the order of the steps in it', () => {
    const { graph } = collapseNodes(
      fixtureGraph(),
      ['project-replacements', 'format-replacements'],
      'Replacements',
    );
    expect(inScrivenerOrder(graph)).toBe(true);
    levelOf(graph, 'group').wires = chain('format-replacements', 'project-replacements');
    expect(inScrivenerOrder(graph)).toBe(false);
    levelOf(graph, 'group').wires = chain('project-replacements', 'format-replacements');
    levelOf(graph, FILL_IN).wires = chain(
      'statistics',
      'group',
      'placeholders',
      'late-placeholders',
      'transformations',
    );
    expect(inScrivenerOrder(graph)).toBe(false);
  });

  it('passes over a group with no steps, and a wire to nowhere', () => {
    const graph = fixtureGraph();
    levelOf(graph, FILL_IN).nodes.empty = {
      type: 'group',
      bypassed: false,
      settings: { name: 'Empty' },
      nodes: {},
      wires: {},
    };
    levelOf(graph, FILL_IN).wires.loose = { from: 'gone', to: 'placeholders' };
    levelOf(graph, FILL_IN).wires.out = { from: 'placeholders', to: 'gone' };
    expect(inScrivenerOrder(graph)).toBe(true);
  });
});
