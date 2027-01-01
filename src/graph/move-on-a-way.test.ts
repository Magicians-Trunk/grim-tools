/** Moves onto a way on after a step, to a chain of its own, and back to Scrivener's order. */
import { describe, expect, it } from 'vite-plus/test';
import { drawMove, moveNode } from './move-node.ts';
import { checkGraph, inScrivenerOrder } from './check-graph.ts';
import { collapseNodes } from './collapse-graph.ts';
import { GraphChangeError } from './graph-change-errors.ts';
import { AFTER_COMPILE, BEFORE_COMPILE } from './levels.ts';
import { putInOrder } from './put-in-order.ts';
import {
  chain,
  FILL_IN,
  fixtureGraph,
  post,
  pre,
  wiresOf,
  withPosts,
  withPres,
} from '../../test/graphs.ts';

const posts = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, post(`/bin/${id}`)]));
const pres = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, pre(`/bin/${id}`)]));

/** The fixture's graph, with its two steps of replacements the other way round. */
const swapped = () =>
  moveNode(fixtureGraph(), 'format-replacements', { before: 'project-replacements' });

describe('a move onto a way on after a step', () => {
  it('takes the steps after it along, and leaves the others on that way where they are', () => {
    const graph = withPosts(posts('a', 'b', 'c', 'd'), { ...chain('a', 'b'), ...chain('c', 'd') });
    const moved = moveNode(graph, 'c', { after: 'a', on: 'success' });
    expect(wiresOf(moved, AFTER_COMPILE)).toEqual(['a -> b', 'a -> c on success', 'c -> d']);
    const failed = moveNode(moved, 'c', { after: 'b', on: 'failure' });
    expect(wiresOf(failed, AFTER_COMPILE)).toEqual(['a -> b', 'b -> c on failure', 'c -> d']);
    expect(checkGraph(failed)).toEqual([]);
  });

  it('stops on a step that comes after the moved one', () => {
    const graph = withPosts(posts('a', 'b'));
    expect(() => moveNode(graph, 'a', { after: 'b', on: 'failure' })).toThrow(/moves with it/);
  });

  it('takes a step of Before Compile alone, and back, where it leads on to the compile', () => {
    const graph = withPres(pres('fetch', 'fill'), undefined, withPosts(posts('site')));
    const moved = moveNode(graph, 'fetch', { after: 'site', on: 'failure' });
    expect(wiresOf(moved, AFTER_COMPILE)).toEqual(['site -> fetch on failure']);
    expect(wiresOf(moved, BEFORE_COMPILE)).toEqual(['fill -> before-compile']);
    const back = moveNode(moved, 'fetch', { after: 'fill', on: 'failure' });
    expect(wiresOf(back, BEFORE_COMPILE)).toEqual([
      'fetch -> before-compile',
      'fill -> before-compile',
      'fill -> fetch on failure',
    ]);
    expect(checkGraph(back)).toEqual([]);
  });

  it('moves a step of Before Compile onto a way there', () => {
    const moved = moveNode(withPres(pres('fetch', 'fill')), 'fetch', { after: 'fill', on: 7 });
    expect(wiresOf(moved, BEFORE_COMPILE)).toEqual([
      'fetch -> before-compile',
      'fill -> before-compile',
      'fill -> fetch on 7',
    ]);
  });

  it('refuses a way on where the steps have none', () => {
    const place = { after: 'transformations', on: 'failure' } as const;
    expect(() => moveNode(fixtureGraph(), 'placeholders', place)).toThrow(GraphChangeError);
  });
});

describe('a move to a chain of its own', () => {
  it('takes the steps after it along, also from Before Compile', () => {
    const graph = withPres(pres('fetch'), undefined, withPosts(posts('a', 'b', 'c')));
    const moved = moveNode(graph, 'b', { starts: AFTER_COMPILE });
    expect(wiresOf(moved, AFTER_COMPILE)).toEqual(['b -> c']);
    const both = moveNode(moved, 'fetch', { starts: AFTER_COMPILE });
    expect(wiresOf(both, AFTER_COMPILE)).toEqual(['b -> c']);
    expect(wiresOf(both, BEFORE_COMPILE)).toEqual([]);
    expect(checkGraph(both)).toEqual([]);
  });
});

describe('a move that breaks what a step takes', () => {
  it('is refused, with the reason', () => {
    const graph = withPosts({
      make: post('/bin/make', { output: { files: ['x.md'] } }),
      site: post('/bin/site', { inputs: [{ node: 'make' }] }),
    });
    expect(() => moveNode(graph, 'site', { starts: AFTER_COMPILE })).toThrow(
      new GraphChangeError(
        'The post node "site" takes the output of "make", which is no Write, post node or Make Project node that runs before it.',
      ),
    );
  });
});

describe('a move that an editor draws', () => {
  it('keeps the fault that the move leaves', () => {
    const graph = withPosts({
      make: post('/bin/make', { output: { files: ['x.md'] } }),
      site: post('/bin/site', { inputs: [{ node: 'make' }] }),
    });
    const drawn = drawMove(graph, 'site', { starts: AFTER_COMPILE });
    expect(wiresOf(drawn, AFTER_COMPILE)).toEqual([]);
    expect(checkGraph(drawn)).toHaveLength(1);
  });
});

describe("Scrivener's order", () => {
  it('puts the steps back, and those of a group too', () => {
    expect(putInOrder(swapped())).toEqual(fixtureGraph());
    const { graph } = collapseNodes(
      swapped(),
      ['format-replacements', 'project-replacements'],
      'Replacements',
    );
    const back = putInOrder(graph);
    expect(inScrivenerOrder(back)).toBe(true);
    expect(wiresOf(back, 'group')).toEqual(['project-replacements -> format-replacements']);
    expect(wiresOf(back, FILL_IN)).toContain('placeholders -> group');
    expect(checkGraph(back)).toEqual([]);
  });

  it('is refused where a group holds steps that Scrivener runs apart', () => {
    const { graph } = collapseNodes(
      moveNode(fixtureGraph(), 'transformations', { after: 'statistics' }),
      ['statistics', 'transformations'],
      'Ends',
    );
    expect(() => putInOrder(graph)).toThrow(
      new GraphChangeError(
        'A group in "fill-in-and-replace" holds steps that Scrivener runs other steps between, so its steps can\'t go back in Scrivener\'s order.',
      ),
    );
  });
});
