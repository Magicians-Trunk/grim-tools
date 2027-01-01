import { stepOutput } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { chain, post, withPosts } from '../../test/graphs.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import { filesOfNodes } from './node-files.ts';
import type { NodeRun, SavedCompile } from './run-chain.ts';

const SAVED: SavedCompile = {
  savedAs: '/out',
  outputFolder: '/out',
  written: ['/out/a.md', '/out/docs/b.md'],
  toFolder: true,
};

const WORKED: NodeRun = { exitCode: 0, failures: [] };

describe('filesOfNodes', () => {
  it('has what each node that ran took and made, and nothing of one that did not run', () => {
    const graph = withPosts(
      {
        takes: post('/bin/takes', { inputs: [{ files: ['docs/*.md'] }] }),
        makes: post('/bin/makes'),
        after: post('/bin/after', { inputs: [{ node: 'makes' }] }),
        never: post('/bin/never', { inputs: [{ node: WRITE_NODE }] }),
      },
      chain('takes', 'makes', 'after', 'never'),
    );
    const artifact = stepOutput({ written: ['/out/made.html'] });
    const nodes = { takes: WORKED, makes: { ...WORKED, artifact }, after: WORKED };
    expect(filesOfNodes(graph, SAVED, { nodes })).toEqual({
      files: new Set(['/out/made.html', '/out/docs/b.md']),
      hasUnnamed: true,
    });
  });

  it('says where a node has inputs that name no file, and has no file that a script names', () => {
    const graph = withPosts({ a: post('/bin/a', { inputs: [{ script: '/bin/lists' }] }) });
    const nodes = { a: WORKED };
    expect(filesOfNodes(graph, SAVED, { nodes })).toEqual({ files: new Set(), hasUnnamed: true });
    const named = withPosts({ a: post('/bin/a', { inputs: [{ files: ['a.md'] }] }) });
    expect(filesOfNodes(named, SAVED, { nodes })).toEqual({
      files: new Set(['/out/a.md']),
      hasUnnamed: false,
    });
  });
});
