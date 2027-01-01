import { describe, expect, it } from 'vite-plus/test';
import { bypassNode } from './change-graph.ts';
import { moveNode } from './move-node.ts';
import { checkGraph } from './check-graph.ts';
import { collapseNodes } from './collapse-graph.ts';
import type { Wire } from './compile-graph.ts';
import { GraphChangeError, MissingNodeError } from './graph-change-errors.ts';
import { AFTER_COMPILE, AFTER_INGEST, BEFORE_COMPILE, BEFORE_INGEST } from './levels.ts';
import { removeNode } from './remove-node.ts';
import {
  chain,
  fixtureGraph,
  ingestScript,
  levelOf,
  makeProject,
  post,
  pre,
  wiresOf,
  withIngestScripts,
  withPosts,
  withPres,
} from '../../test/graphs.ts';

const posts = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, post(`/bin/${id}`)]));
const pres = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, pre(`/bin/${id}`)]));
/** A wire on a branch, by its ID. */
const on = (from: string, to: string, branch: NonNullable<Wire['on']>) => ({
  [`${from}->${to}`]: { from, to, on: branch },
});

describe('the removal of a step', () => {
  it('has what came after it follow the step before it, and says so', () => {
    const graph = withPosts(posts('a', 'b', 'c'));
    const { graph: removed, follows } = removeNode(graph, 'b');
    expect(wiresOf(removed, AFTER_COMPILE)).toEqual(['a -> c']);
    expect(Object.keys(levelOf(removed, AFTER_COMPILE).nodes)).toEqual(['a', 'c']);
    expect(follows).toEqual([{ from: 'a', to: 'c' }]);
    expect(checkGraph(removed)).toEqual([]);
    expect(graph).toEqual(withPosts(posts('a', 'b', 'c')));
  });

  it.each([
    [undefined, undefined, 'build -> next'],
    ['failure', undefined, 'build -> next on failure'],
    ['failure', 'success', 'build -> next on failure'],
    ['failure', 0, 'build -> next on failure'],
    ['success', 'failure', 'build -> next on failure'],
    [undefined, 'failure', 'build -> next on failure'],
    ['success', 7, 'build -> next on 7'],
  ] as const)('joins a step on %s and a follower on %s as one wire', (into, out, wire) => {
    const wires = {
      'build->gone': { from: 'build', to: 'gone', ...(into === undefined ? {} : { on: into }) },
      'gone->next': { from: 'gone', to: 'next', ...(out === undefined ? {} : { on: out }) },
    };
    const { graph } = removeNode(withPosts(posts('build', 'gone', 'next'), wires), 'gone');
    expect(wiresOf(graph, AFTER_COMPILE)).toEqual([wire]);
    expect(checkGraph(graph)).toEqual([]);
  });

  it('refuses where a follower on a failure would start a chain, and names it', () => {
    const graph = withPosts(posts('a', 'alert'), on('a', 'alert', 'failure'));
    expect(() => removeNode(graph, 'a')).toThrow(
      new GraphChangeError(
        '"alert" runs only when "a" fails, and no step comes before "a". Without "a", it would always run. Move or remove "alert" first.',
      ),
    );
    const coded = withPosts(posts('a', 'alert'), on('a', 'alert', 7));
    expect(() => removeNode(coded, 'a')).toThrow(/runs only when "a" ends with exit code 7,/);
  });

  it('takes the first step away where its follower has another step before it', () => {
    const graph = withPosts(posts('a', 'b', 'alert'), {
      ...on('a', 'alert', 'failure'),
      ...on('b', 'alert', 'failure'),
    });
    const { graph: removed, follows } = removeNode(graph, 'a');
    expect(wiresOf(removed, AFTER_COMPILE)).toEqual(['b -> alert on failure']);
    expect(follows).toEqual([]);
  });

  it('refuses where two ways from one step would lead to one follower', () => {
    const graph = withPosts(posts('a', 'b', 'c'), {
      ...chain('a', 'b', 'c'),
      ...on('a', 'c', 'failure'),
    });
    expect(() => removeNode(graph, 'b')).toThrow(
      new GraphChangeError(
        '"c" follows "a" on another way already, and one wire joins two steps. Move or remove "c" first.',
      ),
    );
    const same = withPosts(posts('a', 'b', 'c'), { ...chain('a', 'b', 'c'), ...chain('a', 'c') });
    expect(wiresOf(removeNode(same, 'b').graph, AFTER_COMPILE)).toEqual(['a -> c']);
  });

  it('starts a chain with each follower of a first step, and says that they follow none', () => {
    const { graph, follows } = removeNode(withPosts(posts('a', 'b')), 'a');
    expect(wiresOf(graph, AFTER_COMPILE)).toEqual([]);
    expect(follows).toEqual([{ to: 'b' }]);
  });

  it('refuses while a later step takes the output of the step', () => {
    const graph = withPosts({
      make: post('/bin/make', { output: { files: ['x.md'] } }),
      site: post('/bin/site', { inputs: [{ node: 'make' }] }),
      book: makeProject({ inputs: [{ node: 'make' }] }),
    });
    expect(() => removeNode(graph, 'make')).toThrow(
      new GraphChangeError(
        '"site", "book" takes the output of "make", so "make" stays. Take that input out first.',
      ),
    );
  });

  it('gives the display flag back to Write', () => {
    const graph = { ...withPosts(posts('a')), display: 'a' };
    expect(removeNode(graph, 'a').graph.display).toBe('write');
  });
});

describe('the removal of a step before the compile or in a group', () => {
  it('leads on to the end of Before Compile, and follows on to the compile', () => {
    const { graph, follows } = removeNode(withPres(pres('fetch', 'fill')), 'fill');
    expect(wiresOf(graph, BEFORE_COMPILE)).toEqual(['fetch -> before-compile']);
    expect(follows).toEqual([{ from: 'fetch', to: BEFORE_COMPILE }]);
    const empty = removeNode(graph, 'fetch').graph;
    expect(levelOf(empty, BEFORE_COMPILE)).toMatchObject({ nodes: {}, wires: {} });
    expect(checkGraph(empty)).toEqual([]);
  });

  it('has the compile follow the step before, where the last one ran on its success', () => {
    const graph = withPres(pres('fetch', 'fill'), {
      ...on('fetch', 'fill', 'success'),
      ...chain('fill', BEFORE_COMPILE),
    });
    const { graph: removed, follows } = removeNode(graph, 'fill');
    expect(wiresOf(removed, BEFORE_COMPILE)).toEqual(['fetch -> before-compile']);
    expect(follows).toEqual([{ from: 'fetch', to: BEFORE_COMPILE }]);
  });

  it('takes a group away with its last step, so the chain goes on past its place', () => {
    const grouped = collapseNodes(withPres(pres('fetch', 'tidy', 'fill')), ['tidy'], 'Tidy').graph;
    const { graph, follows } = removeNode(grouped, 'tidy');
    expect(wiresOf(graph, BEFORE_COMPILE)).toEqual(['fetch -> fill', 'fill -> before-compile']);
    expect(follows).toEqual([{ from: 'fetch', to: 'fill' }]);
    const two = collapseNodes(withPosts(posts('a', 'b')), ['a', 'b'], 'Both').graph;
    expect(Object.keys(levelOf(removeNode(two, 'a').graph, 'group').nodes)).toEqual(['b']);
  });

  it('takes a group away as a move takes its last step to the other stage', () => {
    const grouped = collapseNodes(withPosts(posts('a', 'b', 'c')), ['b'], 'One').graph;
    const moved = moveNode(grouped, 'b', { before: BEFORE_COMPILE });
    expect(wiresOf(moved, AFTER_COMPILE)).toEqual(['a -> c']);
    expect(checkGraph(moved)).toEqual([]);
  });

  it('takes a step out of the stages around the ingest', () => {
    const scripts = { one: ingestScript('/bin/one'), two: ingestScript('/bin/two') };
    const graph = withIngestScripts(scripts, { three: ingestScript('/bin/three') });
    const removed = removeNode(removeNode(graph, 'one').graph, 'three').graph;
    expect(wiresOf(removed, BEFORE_INGEST)).toEqual([]);
    expect(wiresOf(removed, AFTER_INGEST)).toEqual([]);
    expect(checkGraph(removed)).toEqual([]);
  });
});

describe('what a removal does not take', () => {
  it("stops on a step that is not a person's own, and on no node", () => {
    expect(() => removeNode(fixtureGraph(), 'transformations')).toThrow(
      new GraphChangeError(
        '"transformations" is not a step of your own, so it stays. Only a step of your own can go. To leave this one out, skip it.',
      ),
    );
    expect(() => removeNode(fixtureGraph(), 'write')).toThrow(/Only a step of your own can go\.$/);
    expect(() => removeNode(fixtureGraph(), 'none')).toThrow(new MissingNodeError('none'));
  });

  it('takes a skipped step too', () => {
    const graph = bypassNode(withPosts(posts('a', 'b')), 'a', true);
    expect(Object.keys(levelOf(removeNode(graph, 'a').graph, AFTER_COMPILE).nodes)).toEqual(['b']);
  });
});
