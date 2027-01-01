import { describe, expect, it } from 'vite-plus/test';
import { addMakeProjectNode } from './add-nodes.ts';
import { setTool } from './change-tool.ts';
import { GraphChangeError, MissingNodeError } from './graph-change-errors.ts';
import {
  fixtureGraph,
  ingestScript,
  nodeOf,
  post,
  pre,
  projectSettings,
  withIngestScripts,
  withPosts,
  withPres,
} from '../../test/graphs.ts';

describe('the settings of a step that runs a tool', () => {
  it('sets the ones given on a pre-process node or a post node, and keeps the others', () => {
    const graph = withPosts({ fix: post('/bin/fix', { arguments: ['-v'], folder: '/work' }) });
    const changed = setTool(graph, 'fix', { tool: '/bin/lint', environment: { LANG: 'C' } });
    expect(nodeOf(changed, 'fix')).toEqual(
      post('/bin/lint', { arguments: ['-v'], folder: '/work', environment: { LANG: 'C' } }),
    );
    expect(nodeOf(graph, 'fix')).toEqual(post('/bin/fix', { arguments: ['-v'], folder: '/work' }));
    const before = setTool(withPres({ fetch: pre() }), 'fetch', { stopOnFailure: false });
    expect(nodeOf(before, 'fetch')).toEqual(pre(undefined, { stopOnFailure: false }));
  });

  it('sets a step around the ingest, which takes no files and makes none', () => {
    const graph = withIngestScripts({ fetch: ingestScript() });
    const changed = setTool(graph, 'fetch', { arguments: ['-v'], timeLimit: 5 });
    expect(nodeOf(changed, 'fetch')).toEqual(
      ingestScript(undefined, { arguments: ['-v'], timeLimit: 5 }),
    );
    expect(() => setTool(graph, 'fetch', { runFor: 'all-files' })).toThrow(GraphChangeError);
  });

  it('takes off a setting that is given as none', () => {
    const graph = withPosts({ fix: post('/bin/fix', { folder: '/work' }) });
    expect(nodeOf(setTool(graph, 'fix', { folder: undefined }), 'fix')).toEqual(post('/bin/fix'));
  });

  it('stops on a value that the node cannot take, with the reason', () => {
    const graph = withPosts({ fix: post() });
    expect(() => setTool(graph, 'fix', { tool: 'pandoc' })).toThrow(
      new GraphChangeError('Give the full path of the tool.'),
    );
    for (const name of ['', 'A=B']) {
      expect(() => setTool(graph, 'fix', { environment: { [name]: '1' } })).toThrow(
        new GraphChangeError('An environment variable needs a name with no = in it.'),
      );
    }
  });

  it('holds nothing back for a name that the graph has already, which can go', () => {
    const graph = withPosts({ fix: post('/bin/fix', { environment: { 'A=B': '1', 'C=D': '2' } }) });
    const shell = setTool(graph, 'fix', { shell: true });
    expect(nodeOf(setTool(shell, 'fix', { environment: { 'C=D': '2' } }), 'fix')).toEqual(
      post('/bin/fix', { shell: true, environment: { 'C=D': '2' } }),
    );
    expect(() => setTool(graph, 'fix', { environment: { 'E=F': '' } })).toThrow(GraphChangeError);
  });

  it('says how to change both a pattern and the files that it matches', () => {
    const graph = withPosts({
      fix: post('/bin/fix', { output: { files: ['x.md'] } }),
      lint: post('/bin/lint', { inputs: [{ node: 'fix', pattern: 'x.md' }] }),
    });
    const wayOut =
      'To change both, first empty the pattern of "lint". Then change the files of "fix", and set the pattern again.';
    expect(() => setTool(graph, 'fix', { output: { files: ['y.md'] } })).toThrow(wayOut);
    const patternTo = (from: typeof graph, pattern?: string) =>
      setTool(from, 'lint', { inputs: [{ node: 'fix', ...(pattern ? { pattern } : {}) }] });
    expect(() => patternTo(graph, 'y.md')).toThrow(wayOut);
    const other = setTool(patternTo(graph), 'fix', { output: { files: ['y.md'] } });
    expect(nodeOf(patternTo(other, 'y.md'), 'lint')).toEqual(
      post('/bin/lint', { inputs: [{ node: 'fix', pattern: 'y.md' }] }),
    );
  });

  it('stops on a change that leaves a node with an input that it cannot take', () => {
    const graph = withPosts({
      fix: post('/bin/fix', { output: { files: ['a.md'] } }),
      lint: post('/bin/lint', { inputs: [{ node: 'fix' }] }),
    });
    expect(() => setTool(graph, 'fix', { output: undefined })).toThrow(
      new GraphChangeError(
        'The post node "lint" takes the output of "fix", which makes no output artifact.',
      ),
    );
    expect(() => setTool(graph, 'fix', { inputs: [{ node: 'lint' }] })).toThrow(
      'no Write, post node or Make Project node that runs before it',
    );
  });

  it('changes a node of a graph that has a fault already', () => {
    const graph = withPosts({ fix: post('/bin/fix', { inputs: [{ node: 'gone' }] }) });
    expect(nodeOf(setTool(graph, 'fix', { shell: true }), 'fix')).toEqual(
      post('/bin/fix', { inputs: [{ node: 'gone' }], shell: true }),
    );
  });

  it('stops on a node that runs no tool before or after the compile, or is not there', () => {
    const { graph, id } = addMakeProjectNode(fixtureGraph(), projectSettings());
    expect(() => setTool(graph, id, { shell: true })).toThrow(
      new GraphChangeError(
        `"${id}" is a make-project node, so it has no tool to set. Only a step of your own that runs a tool has one.`,
      ),
    );
    expect(() => setTool(graph, 'gone', { shell: true })).toThrow(MissingNodeError);
  });
});
