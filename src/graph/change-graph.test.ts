import { describe, expect, it } from 'vite-plus/test';
import { addMakeProjectNode, addPostNode, addPreNode } from './add-nodes.ts';
import { chainEnds } from './chain-ends.ts';
import { branchWire, bypassNode, limitNode, scriptNode } from './change-graph.ts';
import { moveNode } from './move-node.ts';
import { checkGraph } from './check-graph.ts';
import { collapseNodes, collapseProblem } from './collapse-graph.ts';
import { HIGHEST_EXIT_CODE } from './compile-graph.ts';
import { GraphChangeError, MissingNodeError, MissingWireError } from './graph-change-errors.ts';
import { readGraph, writeGraph } from './graph-json.ts';
import { AFTER_COMPILE, BEFORE_COMPILE } from './levels.ts';
import { MINUTE_MS, TIME_LIMIT_MAX } from './post-settings.ts';
import {
  chain,
  FILL_IN,
  fixtureGraph,
  levelOf,
  nodeOf,
  post,
  pre,
  projectSettings,
  toolSettings,
  wiresOf,
  withPosts,
  withPres,
} from '../../test/graphs.ts';

const SETTINGS = toolSettings('/usr/local/bin/prettier', { arguments: ['--write', '.'] });

describe('a bypass', () => {
  it('turns a step off, and on again, and leaves the graph it was given as it was', () => {
    const graph = fixtureGraph();
    const bypassed = bypassNode(graph, 'transformations', true);
    expect(nodeOf(bypassed, 'transformations').bypassed).toBe(true);
    expect(nodeOf(graph, 'transformations').bypassed).toBe(false);
    expect(bypassNode(bypassed, 'transformations', false)).toEqual(graph);
  });

  it('stops on an ID that names no node', () => {
    expect(() => bypassNode(fixtureGraph(), 'gone', true)).toThrow(MissingNodeError);
  });
});

describe('a move in Fill in and replace', () => {
  it('puts a step after another, joins up its old place, and sets the order flag', () => {
    const moved = moveNode(fixtureGraph(), 'project-replacements', {
      after: 'format-replacements',
    });
    expect(wiresOf(moved, FILL_IN)).toEqual([
      'format-replacements -> project-replacements',
      'late-placeholders -> transformations',
      'placeholders -> format-replacements',
      'project-replacements -> late-placeholders',
      'statistics -> placeholders',
    ]);
    expect(moved.ownOrder).toBe(true);
    expect(checkGraph(moved)).toEqual([]);
  });

  it("puts a step before another, back in Scrivener's order", () => {
    const graph = fixtureGraph();
    const moved = moveNode(graph, 'format-replacements', { before: 'project-replacements' });
    expect(moved.ownOrder).toBe(true);
    const back = moveNode(moved, 'project-replacements', { before: 'format-replacements' });
    expect(back).toEqual(graph);
    expect(back.ownOrder).toBe(false);
  });

  it('puts a step first and last', () => {
    const first = moveNode(fixtureGraph(), 'transformations', { before: 'statistics' });
    expect(wiresOf(first, FILL_IN)).toContain('transformations -> statistics');
    expect(checkGraph(first)).toEqual([]);
    const last = moveNode(first, 'statistics', { after: 'late-placeholders' });
    expect(wiresOf(last, FILL_IN)).toContain('late-placeholders -> statistics');
    expect(checkGraph(last)).toEqual([]);
  });

  it('moves a step inside a group', () => {
    const { graph } = collapseNodes(
      fixtureGraph(),
      ['project-replacements', 'format-replacements'],
      'Replacements',
    );
    const moved = moveNode(graph, 'format-replacements', { before: 'project-replacements' });
    expect(wiresOf(moved, 'group')).toEqual(['format-replacements -> project-replacements']);
    expect(moved.ownOrder).toBe(true);
  });

  it('adds no wire that the chain has already, or that joins a node to itself', () => {
    const fanned = fixtureGraph();
    const joined = { from: 'statistics', to: 'project-replacements' };
    levelOf(fanned, FILL_IN).wires['statistics->project-replacements'] = joined;
    const moved = moveNode(fanned, 'placeholders', { after: 'transformations' });
    expect(
      wiresOf(moved, FILL_IN).filter((wire) => wire === 'statistics -> project-replacements'),
    ).toHaveLength(1);
    const looped = fixtureGraph();
    const back = { from: 'placeholders', to: 'statistics' };
    levelOf(looped, FILL_IN).wires['placeholders->statistics'] = back;
    const out = moveNode(looped, 'placeholders', { after: 'transformations' });
    expect(wiresOf(out, FILL_IN)).not.toContain('statistics -> statistics');
  });

  it('stops on a place in another group, on the node itself, and on no node', () => {
    const { graph } = collapseNodes(fixtureGraph(), ['statistics'], 'Counts');
    expect(() => moveNode(graph, 'statistics', { after: 'placeholders' })).toThrow(
      new GraphChangeError('"statistics" and "placeholders" are not in the same frame or group.'),
    );
    expect(() => moveNode(graph, 'placeholders', { after: 'placeholders' })).toThrow(
      new GraphChangeError('"placeholders" cannot move next to itself.'),
    );
    expect(() => moveNode(graph, 'placeholders', { after: 'gone' })).toThrow(
      new MissingNodeError('gone'),
    );
  });

  it.each(['styles', 'section-types', 'write', 'images', 'general-options', 'project'])(
    'stops on %s, which keeps its place',
    (id) => {
      expect(() => moveNode(fixtureGraph(), id, { after: 'placeholders' })).toThrow(
        new GraphChangeError(
          `"${id}" keeps its place. Only the steps of Fill in and replace and your own steps move.`,
        ),
      );
    },
  );

  it('stops on a stage that holds no such step', () => {
    const graph = withPosts({ lint: post('/bin/lint') });
    expect(() => moveNode(graph, 'placeholders', { after: 'lint' })).toThrow(
      new GraphChangeError(
        '"placeholders" does not move to "after-compile". Only a step of your own moves to another stage: between Before Compile and After Compile, or between Before ingest and After ingest.',
      ),
    );
    expect(() => moveNode(graph, 'lint', { after: 'placeholders' })).toThrow(
      /"lint" does not move to "fill-in-and-replace"/,
    );
  });
});

/** Fetch, whose failure goes to fix, then report. */
const pres = () =>
  withPres(
    { fetch: pre('/bin/fetch'), fix: pre('/bin/fix'), report: pre('/bin/report') },
    {
      'fetch->fix': { from: 'fetch', to: 'fix', on: 'failure' },
      ...chain('fix', 'report', BEFORE_COMPILE),
    },
  );

describe('a move in Before Compile', () => {
  it("keeps the branch of the wire to a step's old place, and of each wire to its new one", () => {
    const moved = moveNode(pres(), 'fix', { before: 'fetch' });
    expect(wiresOf(moved, BEFORE_COMPILE)).toEqual([
      'fetch -> report on failure',
      'fix -> fetch',
      'report -> before-compile',
    ]);
  });

  it('puts a step at the end of the stage, before the compile', () => {
    const graph = withPres({ fetch: pre('/bin/fetch'), fill: pre('/bin/fill') });
    const moved = moveNode(graph, 'fetch', { before: BEFORE_COMPILE });
    expect(wiresOf(moved, BEFORE_COMPILE)).toEqual(['fetch -> before-compile', 'fill -> fetch']);
    expect(checkGraph(moved)).toEqual([]);
  });

  it('puts a step after the last one at the end of a stage that no wire led to', () => {
    const nodes = { fetch: pre('/bin/fetch'), fill: pre('/bin/fill') };
    const moved = moveNode(withPres(nodes, chain('fetch', 'fill')), 'fetch', {
      before: BEFORE_COMPILE,
    });
    expect(wiresOf(moved, BEFORE_COMPILE)).toEqual(['fetch -> before-compile', 'fill -> fetch']);
    expect(checkGraph(moved)).toEqual([]);
  });

  it('leaves no branch to the end of the stage where a step on a branch moves away', () => {
    const graph = withPres(
      { fetch: pre('/bin/fetch'), report: pre('/bin/report') },
      {
        ...chain('fetch', BEFORE_COMPILE),
        ...chain('report', BEFORE_COMPILE),
        failed: { from: 'fetch', to: 'report', on: 'failure' },
      },
    );
    const moved = moveNode(graph, 'report', { after: AFTER_COMPILE });
    expect(wiresOf(moved, BEFORE_COMPILE)).toEqual(['fetch -> before-compile']);
    expect(checkGraph(moved)).toEqual([]);
  });
});

/** Lint, then publish. A failure of lint goes to report, then mail. */
const tree = () =>
  withPosts(
    {
      lint: post('/bin/lint'),
      publish: post('/bin/publish'),
      report: post('/bin/report'),
      mail: post('/bin/mail'),
    },
    {
      ...chain('lint', 'publish'),
      ...chain('report', 'mail'),
      'lint->report': { from: 'lint', to: 'report', on: 'failure' },
    },
  );

describe('a move in After Compile', () => {
  it('takes the steps after the step with it, and what followed the place follows them', () => {
    const graph = tree();
    const moved = moveNode(graph, 'report', { after: 'lint' });
    expect(wiresOf(moved, AFTER_COMPILE)).toEqual([
      'lint -> report',
      'mail -> publish',
      'report -> mail',
    ]);
    expect(checkGraph(moved)).toEqual([]);
  });

  it('goes before a step, and takes the branch that led there', () => {
    const graph = withPosts(
      { lint: post('/bin/lint'), report: post('/bin/report'), tidy: post('/bin/tidy') },
      { 'lint->report': { from: 'lint', to: 'report', on: 'failure' } },
    );
    const moved = moveNode(graph, 'tidy', { before: 'report' });
    expect(wiresOf(moved, AFTER_COMPILE)).toEqual(['lint -> tidy on failure', 'tidy -> report']);
  });

  it.each([
    [{ after: 'c' }, ['a -> c', 'b -> d', 'c -> b', 'd -> e']],
    [{ before: 'c' }, ['a -> b', 'b -> c', 'b -> d', 'c -> d', 'd -> e']],
  ])('makes no loop where two branches join, at %j', (place, wires) => {
    const nodes = Object.fromEntries(
      ['a', 'b', 'c', 'd', 'e'].map((id) => [id, post(`/bin/${id}`)]),
    );
    const joined = withPosts(nodes, { ...chain('a', 'b', 'd', 'e'), ...chain('a', 'c', 'd') });
    const moved = moveNode(joined, 'b', place);
    expect(wiresOf(moved, AFTER_COMPILE)).toEqual(wires);
    expect(checkGraph(moved)).toEqual([]);
  });

  it('goes to the end of the stage, or starts its first chain there', () => {
    const graph = withPosts({ lint: post('/bin/lint'), tidy: post('/bin/tidy') }, {});
    const moved = moveNode(graph, 'lint', { after: AFTER_COMPILE });
    expect(wiresOf(moved, AFTER_COMPILE)).toEqual(['tidy -> lint']);
    const alone = withPosts({ lint: post('/bin/lint') });
    expect(moveNode(alone, 'lint', { after: AFTER_COMPILE })).toEqual(alone);
  });

  it('stops on a step that comes after it, and on a stage with more than one end', () => {
    expect(() => moveNode(tree(), 'lint', { after: 'mail' })).toThrow(
      new GraphChangeError(
        '"mail" comes after "lint", so it moves with it. Give a step that does not follow "lint".',
      ),
    );
    const forked = withPosts({ a: post('/bin/a'), b: post('/bin/b'), c: post('/bin/c') }, {});
    expect(() => moveNode(forked, 'a', { after: AFTER_COMPILE })).toThrow(
      new GraphChangeError(
        'After Compile ends at more than one step: "b", "c". Name the step to go after.',
      ),
    );
  });
});

describe('a move between Before Compile and After Compile', () => {
  it('takes the step alone, and gives it the type of its new stage', () => {
    const graph = withPosts({
      lint: post('/bin/lint'),
      tidy: post('/bin/tidy'),
      publish: post('/bin/publish'),
    });
    const moved = moveNode(graph, 'tidy', { before: BEFORE_COMPILE });
    expect(wiresOf(moved, AFTER_COMPILE)).toEqual(['lint -> publish']);
    expect(wiresOf(moved, BEFORE_COMPILE)).toEqual(['tidy -> before-compile']);
    expect(nodeOf(moved, 'tidy')).toEqual(pre('/bin/tidy'));
    expect(checkGraph(moved)).toEqual([]);
    const back = moveNode(moved, 'tidy', { after: 'lint' });
    expect(back).toEqual(graph);
  });

  it('starts the first chain of After Compile', () => {
    const graph = withPres({ fetch: pre('/bin/fetch') });
    const moved = moveNode(graph, 'fetch', { after: AFTER_COMPILE });
    expect(levelOf(moved, BEFORE_COMPILE)).toMatchObject({ nodes: {}, wires: {} });
    expect(levelOf(moved, AFTER_COMPILE)).toMatchObject({
      nodes: { fetch: post('/bin/fetch') },
      wires: {},
    });
  });

  it('does not take a group', () => {
    const { graph } = collapseNodes(withPosts({ lint: post('/bin/lint') }), ['lint'], 'Checks');
    expect(() => moveNode(graph, 'group', { before: BEFORE_COMPILE })).toThrow(
      /"group" does not move to "before-compile"/,
    );
  });
});

describe('the end of the chain in After Compile', () => {
  it('is none with no post nodes, and the last post node of a chain', () => {
    expect(chainEnds(fixtureGraph())).toEqual([]);
    const graph = withPosts(
      { lint: post('/bin/lint'), report: post('/bin/report') },
      { 'lint->report': { from: 'lint', to: 'report', on: 'failure' } },
    );
    expect(chainEnds(graph)).toEqual(['lint']);
  });

  it('is each end where the chain forks, each once where it joins again', () => {
    const nodes = { a: post('/bin/a'), b: post('/bin/b'), c: post('/bin/c') };
    expect(chainEnds(withPosts(nodes, { ...chain('a', 'c'), ...chain('b', 'c') }))).toEqual(['c']);
    expect(chainEnds(withPosts(nodes, chain('a', 'b')))).toEqual(['c', 'b']);
  });
});

describe('a new post node', () => {
  it('starts a chain, or goes into the chain after a node, by the name of its tool', () => {
    const { graph, id } = addPostNode(fixtureGraph(), SETTINGS);
    expect(id).toBe('prettier');
    expect(nodeOf(graph, 'prettier')).toEqual({
      type: 'post',
      bypassed: false,
      settings: SETTINGS,
    });
    const again = addPostNode(graph, SETTINGS, { after: 'prettier' });
    expect(again.id).toBe('prettier-2');
    expect(wiresOf(again.graph, AFTER_COMPILE)).toEqual(['prettier -> prettier-2']);
    expect(checkGraph(again.graph)).toEqual([]);
    const misplaced = addPostNode(graph, SETTINGS, { after: 'placeholders' });
    expect(checkGraph(misplaced.graph)).toContainEqual({
      kind: 'misplaced-node',
      node: 'prettier-2',
      frame: FILL_IN,
    });
  });

  it('hangs off a post node on a branch, and leaves its chain as it was', () => {
    const chained = withPosts({ lint: post('/bin/lint'), prettier: post() });
    const { graph, id } = addPostNode(chained, toolSettings('/'), { after: 'lint', on: 3 });
    expect(id).toBe('post');
    expect(wiresOf(graph, AFTER_COMPILE)).toEqual(['lint -> post on 3', 'lint -> prettier']);
    expect(checkGraph(graph)).toEqual([]);
  });

  it('makes a Make Project node, in the chain after a node, or on a branch', () => {
    const settings = projectSettings();
    const chained = withPosts({ prettier: post() });
    const added = addMakeProjectNode(chained, settings, { after: 'prettier' });
    expect(added.id).toBe('make-project');
    expect(nodeOf(added.graph, added.id)).toEqual({
      type: 'make-project',
      bypassed: false,
      settings,
    });
    const again = addMakeProjectNode(added.graph, settings, { after: added.id, on: 'failure' });
    expect(wiresOf(again.graph, AFTER_COMPILE)).toEqual([
      'make-project -> make-project-2 on failure',
      'prettier -> make-project',
    ]);
    expect(checkGraph(again.graph)).toEqual([]);
    const read = readGraph(writeGraph(again.graph));
    expect(nodeOf(read, 'make-project-2')).toEqual(nodeOf(again.graph, 'make-project-2'));
  });

  it('keeps a Make Project node in After Compile, with no time limit', () => {
    const { graph, id } = addMakeProjectNode(fixtureGraph(), projectSettings());
    expect(() => moveNode(graph, id, { before: BEFORE_COMPILE })).toThrow(GraphChangeError);
    expect(() => limitNode(graph, id, 1)).toThrow('so it has no time limit');
  });

  it('stops on a node to follow that the graph does not have', () => {
    expect(() => addPostNode(fixtureGraph(), SETTINGS, { after: 'gone' })).toThrow(
      MissingNodeError,
    );
  });
});

/** Prettier, then lint, in a chain of post nodes. */
const posts = () => withPosts({ prettier: post(), lint: post('/bin/lint') });

describe("a wire's branch", () => {
  it('sets a branch on a wire between post nodes, changes it, and takes it off', () => {
    const graph = posts();
    const failure = branchWire(graph, 'prettier->lint', 'failure');
    expect(wiresOf(failure, AFTER_COMPILE)).toEqual(['prettier -> lint on failure']);
    expect(wiresOf(graph, AFTER_COMPILE)).toEqual(['prettier -> lint']);
    expect(checkGraph(failure)).toEqual([]);
    const three = branchWire(failure, 'prettier->lint', 3);
    expect(wiresOf(three, AFTER_COMPILE)).toEqual(['prettier -> lint on 3']);
    expect(branchWire(failure, 'prettier->lint', undefined)).toEqual(graph);
  });

  it('sets a branch on a wire inside a group', () => {
    const { graph } = collapseNodes(posts(), ['prettier', 'lint'], 'Steps');
    const branched = branchWire(graph, 'prettier->lint', 'success');
    expect(wiresOf(branched, 'group')).toEqual(['prettier -> lint on success']);
  });

  it('stops on a wire that cannot branch, with the reason, and on a wire that is not there', () => {
    const graph = withPres({ fetch: pre('/bin/fetch') });
    expect(() => branchWire(graph, 'fetch->before-compile', 'failure')).toThrow(
      new GraphChangeError(
        'The wire "fetch->before-compile" has a branch, but only a wire between two nodes of After Compile, or from one pre-process node to another, can branch.',
      ),
    );
    expect(() => branchWire(posts(), 'gone', 'failure')).toThrow(new MissingWireError('gone'));
    const tooHigh = HIGHEST_EXIT_CODE + 1;
    expect(() => branchWire(posts(), 'prettier->lint', tooHigh)).toThrow(
      new GraphChangeError(
        `${tooHigh} is no exit code. An exit code is a whole number from 0 to ${HIGHEST_EXIT_CODE}.`,
      ),
    );
    expect(new MissingWireError('gone').message).toBe(
      'The compile graph has no wire with the ID "gone".',
    );
  });
});

describe('a new pre-process node', () => {
  it('goes to the end of the stage, then after a node or before one, by the name of its tool', () => {
    const fetch = toolSettings('/bin/fetch');
    const first = addPreNode(fixtureGraph(), fetch);
    expect(first.id).toBe('fetch');
    expect(nodeOf(first.graph, 'fetch')).toEqual({ type: 'pre', bypassed: false, settings: fetch });
    const second = addPreNode(first.graph, toolSettings('/bin/fill'), { after: 'fetch' });
    const third = addPreNode(second.graph, toolSettings('/'), { before: 'fetch' });
    expect(third.id).toBe('pre');
    expect(wiresOf(third.graph, BEFORE_COMPILE)).toEqual([
      'fetch -> fill',
      'fill -> before-compile',
      'pre -> fetch',
    ]);
    expect(checkGraph(third.graph)).toEqual([]);
  });

  it('hangs off a pre-process node on a branch, and leaves its chain as it was', () => {
    const fetch = withPres({ fetch: pre('/bin/fetch') });
    const report = toolSettings('/bin/report');
    const branched = addPreNode(fetch, report, { after: 'fetch', on: 'failure' });
    expect(branched.id).toBe('report');
    expect(wiresOf(branched.graph, BEFORE_COMPILE)).toEqual([
      'fetch -> before-compile',
      'fetch -> report on failure',
      'report -> before-compile',
    ]);
    expect(checkGraph(branched.graph)).toEqual([]);
  });

  it('hangs off a node in a group on a branch, and leaves the group as its last node', () => {
    const { graph, id } = collapseNodes(withPres({ fetch: pre('/bin/fetch') }), ['fetch'], 'Mine');
    const place = { after: 'fetch', on: 'failure' as const };
    const branched = addPreNode(graph, toolSettings('/bin/report'), place);
    expect(wiresOf(branched.graph, id)).toEqual(['fetch -> report on failure']);
    expect(checkGraph(branched.graph)).toEqual([]);
  });

  it('stops on a place that the graph does not have', () => {
    expect(() => addPreNode(fixtureGraph(), SETTINGS, { before: 'gone' })).toThrow(
      MissingNodeError,
    );
  });
});

describe('scriptNode', () => {
  const script = { tool: '/bin/stand-in', arguments: ['--fast'], environment: {}, shell: false };

  it.each(['transformations', 'project', 'assemble-binder', 'styles', 'text-to-markdown', 'write'])(
    'puts a script in the place of %s, and takes it out again',
    (id) => {
      const graph = fixtureGraph();
      const scripted = scriptNode(graph, id, script);
      expect(nodeOf(scripted, id)).toEqual({ ...nodeOf(graph, id), script });
      expect(nodeOf(graph, id)).not.toHaveProperty('script');
      expect(checkGraph(scripted)).toEqual([]);
      expect(scriptNode(scripted, id, undefined)).toEqual(graph);
    },
  );

  it('stops on a node that is no step, with the step it is a part of, and on no node', () => {
    const graph = withPosts({ lint: post('/bin/lint') });
    expect(() => scriptNode(graph, 'lint', script)).toThrow(
      new GraphChangeError(
        '"lint" is a post node, so no script can stand in for it. A script stands in for a step.',
      ),
    );
    expect(() => scriptNode(graph, 'links', script)).toThrow(
      new GraphChangeError(
        '"links" is a links node, so no script can stand in for it. A script stands in for a step. It is a part of the step "text-to-markdown".',
      ),
    );
    expect(() => scriptNode(graph, 'layouts', script)).toThrow(GraphChangeError);
    expect(() => scriptNode(graph, 'nothing', script)).toThrow(MissingNodeError);
  });
});

/** Scrivener's graph with one post node, lint. */
const lint = () => withPosts({ lint: post('/bin/lint') });

describe('limitNode', () => {
  it("sets a post node's or a pre-process node's time limit, and takes it off again", () => {
    const graph = withPres({ fetch: pre('/bin/fetch') }, undefined, lint());
    const limited = limitNode(limitNode(graph, 'lint', 30), 'fetch', 5);
    expect(nodeOf(limited, 'lint')).toEqual(post('/bin/lint', { timeLimit: 30 }));
    expect(nodeOf(limited, 'fetch')).toEqual(pre('/bin/fetch', { timeLimit: 5 }));
    expect(nodeOf(graph, 'lint')).toEqual(post('/bin/lint'));
    expect(limitNode(limitNode(limited, 'lint', undefined), 'fetch', undefined)).toEqual(graph);
  });

  it('stops on a node that runs no tool, and on an ID that names no node', () => {
    expect(() => limitNode(fixtureGraph(), 'write', 5)).toThrow(
      new GraphChangeError(
        '"write" is a write node, so it has no time limit. Only a node that runs a tool has one.',
      ),
    );
    expect(() => limitNode(fixtureGraph(), 'nothing', 5)).toThrow(MissingNodeError);
  });

  it('takes the longest time limit a timer can wait, and none longer', () => {
    // The longest wait a timer takes, 2^31 - 1 milliseconds, holds the limit, and no minute more.
    expect(TIME_LIMIT_MAX * MINUTE_MS).toBeLessThanOrEqual(2 ** 31 - 1);
    expect((TIME_LIMIT_MAX + 1) * MINUTE_MS).toBeGreaterThan(2 ** 31 - 1);
    expect(nodeOf(limitNode(lint(), 'lint', TIME_LIMIT_MAX), 'lint')).toEqual(
      post('/bin/lint', { timeLimit: TIME_LIMIT_MAX }),
    );
    expect(() => limitNode(lint(), 'lint', TIME_LIMIT_MAX + 1)).toThrow(
      new GraphChangeError(
        `${TIME_LIMIT_MAX + 1} minutes is no time limit. A time limit is a whole number of minutes from 1 to ${TIME_LIMIT_MAX}.`,
      ),
    );
  });

  it.each([0, -1, 1.5, Number.NaN])('stops on a time limit of %s minutes', (minutes) => {
    expect(() => limitNode(lint(), 'lint', minutes)).toThrow(
      new GraphChangeError(
        `${minutes} minutes is no time limit. A time limit is a whole number of minutes from 1 to ${TIME_LIMIT_MAX}.`,
      ),
    );
  });
});

describe('a collapse to a group', () => {
  it('puts a run of steps into a new group in their place, in their order, with their wires', () => {
    const graph = fixtureGraph();
    const { graph: collapsed, id } = collapseNodes(
      graph,
      ['transformations', 'late-placeholders'],
      'Text',
    );
    expect(id).toBe('group');
    expect(Object.keys(levelOf(collapsed, FILL_IN).nodes)).toEqual([
      'statistics',
      'placeholders',
      'project-replacements',
      'format-replacements',
      'group',
    ]);
    expect(wiresOf(collapsed, FILL_IN)).toContain('format-replacements -> group');
    const group = nodeOf(collapsed, 'group');
    expect(group).toMatchObject({ type: 'group', bypassed: false, settings: { name: 'Text' } });
    expect(Object.keys(levelOf(collapsed, 'group').nodes)).toEqual([
      'late-placeholders',
      'transformations',
    ]);
    expect(wiresOf(collapsed, 'group')).toEqual(['late-placeholders -> transformations']);
    expect(collapsed.ownOrder).toBe(false);
    expect(checkGraph(collapsed)).toEqual([]);
    expect(graph).toEqual(fixtureGraph());
  });

  it('takes steps of Before Compile, and the wire on to the compile', () => {
    const graph = withPres({ fetch: pre('/bin/fetch'), fill: pre('/bin/fill') });
    const { graph: collapsed } = collapseNodes(graph, ['fetch', 'fill'], 'Fetch');
    expect(wiresOf(collapsed, BEFORE_COMPILE)).toEqual(['group -> before-compile']);
    expect(wiresOf(collapsed, 'group')).toEqual(['fetch -> fill']);
    expect(checkGraph(collapsed)).toEqual([]);
  });

  it('collapses one step, inside a group, by an ID that no other node has', () => {
    const outer = collapseNodes(
      fixtureGraph(),
      ['late-placeholders', 'transformations'],
      'Steps',
    ).graph;
    const { graph: collapsed, id } = collapseNodes(outer, ['transformations'], 'Last');
    expect(id).toBe('group-2');
    expect(wiresOf(collapsed, 'group')).toEqual(['late-placeholders -> group-2']);
    expect(checkGraph(collapsed)).toEqual([]);
  });

  it('stops on no node, on nodes in two levels, on steps that keep their place, and on no run', () => {
    const graph = fixtureGraph();
    expect(() => collapseNodes(graph, [], 'None')).toThrow(GraphChangeError);
    expect(() => collapseNodes(graph, ['absent'], 'None')).toThrow(MissingNodeError);
    expect(() => collapseNodes(graph, ['placeholders', 'styles'], 'Two')).toThrow(
      /not all in the same frame or group/,
    );
    expect(() => collapseNodes(graph, ['separators'], 'Part')).toThrow(/keeps its place/);
    expect(() => collapseNodes(graph, ['project'], 'Stage')).toThrow(/keeps its place/);
    expect(() => collapseNodes(graph, ['placeholders', 'transformations'], 'Gap')).toThrow(
      /not one run of their chain/,
    );
  });

  it('stops on steps whose wires fork, join or loop at the run', () => {
    const nodes = { a: post('/bin/a'), b: post('/bin/b'), c: post('/bin/c') };
    const into = withPosts(nodes, { ...chain('a', 'b', 'c'), ...chain('a', 'c') });
    expect(() => collapseNodes(into, ['b', 'c'], 'Into')).toThrow(/not one run/);
    expect(() => collapseNodes(into, ['a', 'b'], 'Out')).toThrow(/not one run/);
    const loop = withPosts(nodes, chain('a', 'b', 'c', 'a'));
    expect(() => collapseNodes(loop, ['a', 'b', 'c'], 'Loop')).toThrow(/not one run/);
    const forked = withPosts(nodes, { ...chain('a', 'b'), ...chain('a', 'c') });
    expect(() => collapseNodes(forked, ['a', 'b', 'c'], 'Fork')).toThrow(/not one run/);
    const apart = withPosts(nodes, { ...chain('b', 'c', 'b'), ...chain('a', 'a') });
    expect(() => collapseNodes(apart, ['a', 'b', 'c'], 'Apart')).toThrow(/not one run/);
    const inner = withPosts(
      { ...nodes, d: post('/bin/d') },
      { ...chain('b', 'c', 'd'), ...chain('d', 'c') },
    );
    expect(() => collapseNodes(inner, ['a', 'b', 'c', 'd'], 'Inner')).toThrow(/not one run/);
  });

  it('stops on a group that a branch would lead into, as the checks find', () => {
    const graph = withPosts({ a: post('/bin/a'), b: post('/bin/b'), c: post('/bin/c') });
    levelOf(graph, AFTER_COMPILE).wires['a->b']!.on = 0;
    expect(() => collapseNodes(graph, ['b'], 'G')).toThrow(
      'The wire "a->group" has a branch, but only a wire between two nodes of After Compile, or from one pre-process node to another, can branch.',
    );
    delete levelOf(graph, AFTER_COMPILE).wires['a->b']!.on;
    const { graph: collapsed } = collapseNodes(graph, ['b'], 'G');
    expect(wiresOf(collapsed, AFTER_COMPILE)).toEqual(['a -> group', 'group -> c']);
    expect(checkGraph(collapsed)).toEqual([]);
  });

  it('keeps a fault that the graph had before the collapse', () => {
    const graph = fixtureGraph();
    nodeOf(graph, 'write').bypassed = true;
    const { graph: collapsed } = collapseNodes(graph, ['transformations'], 'G');
    expect(checkGraph(collapsed)).toEqual([{ kind: 'unskippable-bypassed', node: 'write' }]);
  });
});

describe('why a collapse cannot be made', () => {
  it('says why, or nothing where the run can collapse, and changes nothing', () => {
    const graph = fixtureGraph();
    expect(collapseProblem(graph, ['placeholders', 'statistics'])).toBeUndefined();
    expect(collapseProblem(graph, [])).toEqual({ kind: 'no-nodes' });
    expect(collapseProblem(graph, ['placeholders', 'gone'])).toEqual({
      kind: 'missing-node',
      node: 'gone',
    });
    expect(collapseProblem(graph, ['placeholders', 'styles'])).toEqual({ kind: 'two-levels' });
    expect(collapseProblem(graph, ['images', 'links'])).toEqual({
      kind: 'keeps-place',
      node: 'images',
    });
    expect(collapseProblem(graph, ['placeholders', 'transformations'])).toEqual({
      kind: 'not-a-run',
    });
    expect(graph).toEqual(fixtureGraph());
  });

  it('says that a step beside a loop makes no run with it', () => {
    const steps = { alone: post('/bin/alone'), lint: post('/bin/lint'), mail: post('/bin/mail') };
    const graph = withPosts(steps, { ...chain('lint', 'mail'), ...chain('mail', 'lint') });
    expect(collapseProblem(graph, ['alone', 'lint', 'mail'])).toEqual({ kind: 'not-a-run' });
  });
});
