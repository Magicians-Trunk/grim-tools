/** A refusal names each node by its ID, or by the name that the caller gives it. */
import { describe, expect, it } from 'vite-plus/test';
import { chain, post, pre, withPosts, withPres } from '../../test/graphs.ts';
import { describeProblem } from './check-graph.ts';
import { GraphChangeError, MissingNodeError } from './graph-change-errors.ts';
import { setTool } from './change-tool.ts';
import { AFTER_COMPILE, BEFORE_COMPILE } from './levels.ts';
import { moveNode } from './move-node.ts';
import { removeNode } from './remove-node.ts';

/** What a change says as it is refused: with the IDs, and with names. */
function told(change: () => unknown): [string, string] {
  try {
    change();
  } catch (error) {
    if (error instanceof GraphChangeError) {
      return [error.message, error.told((id) => `${id}.sh`)];
    }
    throw error;
  }
  throw new Error('The graph took the change.');
}
/** Names the steps in a sentence as the caller does. */
const named = (message: string) => message.replaceAll(/"([\w-]+)"/g, '"$1.sh"');

describe('a refused change', () => {
  const on = { 'a->b': { from: 'a', to: 'b', on: 'failure' as const } };
  const posts = withPosts({ a: post('/a'), b: post('/b') }, on);
  const takes = withPosts({
    a: post('/a', { output: { files: ['x'] } }),
    b: post('/b', { inputs: [{ node: 'a' }] }),
  });
  const apart = withPosts({ a: post('/a'), b: post('/b'), c: post('/c') }, {});

  it.each<[string, () => unknown]>([
    ['a removal that has a step always run', () => removeNode(posts, 'a')],
    ['a removal of a step whose output another takes', () => removeNode(takes, 'a')],
    [
      'a tool whose files no pattern matches',
      () => setTool(takes, 'b', { inputs: [{ node: 'a', pattern: '*.pdf' }] }),
    ],
    ['a tool that takes a file of none', () => setTool(takes, 'a', { output: undefined })],
    ['a removal of a step that stays', () => removeNode(posts, 'write')],
    ['a move that leaves a fault', () => moveNode(takes, 'b', { starts: AFTER_COMPILE })],
    ['a move next to itself', () => moveNode(posts, 'a', { after: 'a' })],
    ['a move after a follower', () => moveNode(posts, 'a', { after: 'b' })],
    ['a move of a step that keeps its place', () => moveNode(posts, 'write', { after: 'a' })],
    ['a move to a stage that takes none', () => moveNode(posts, 'b', { before: 'write' })],
    ['a move beside a stage', () => moveNode(posts, 'b', { before: 'output-files' })],
    [
      'a move to the end of more than one chain',
      () => moveNode(apart, 'c', { after: AFTER_COMPILE }),
    ],
  ])('names the steps as the caller does: %s', (_, change) => {
    const [message, given] = told(change);
    expect(message).toMatch(/"[a-c]"|"write"/);
    expect(given).toBe(named(message));
  });

  it('names them where one wire can not join two steps on two ways', () => {
    const twice = withPosts(
      { a: post('/a'), b: post('/b'), c: post('/c') },
      {
        ...chain('a', 'b'),
        'b->c': { from: 'b', to: 'c', on: 'failure' },
        'a->c': { from: 'a', to: 'c', on: 'success' },
      },
    );
    const [message, given] = told(() => removeNode(twice, 'b'));
    expect(given).toBe(named(message));
  });

  it('keeps an ID that names nothing', () => {
    expect(new MissingNodeError('gone').told(() => 'x')).toContain('"gone"');
  });

  it('names the steps of a fault', () => {
    const lost = withPres({ a: pre('/a') }, {});
    lost.nodes[BEFORE_COMPILE].wires = {};
    expect(describeProblem({ kind: 'no-way-on', nodes: ['a'] }, () => 'fetch.sh')).toContain(
      'from "fetch.sh".',
    );
  });
});
