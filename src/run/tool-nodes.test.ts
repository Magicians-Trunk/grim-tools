import { describe, expect, it } from 'vite-plus/test';
import { post, pre, withPosts, withPres } from '../../test/graphs.ts';
import { preProcessNodes } from '../compile/pre-process.ts';
import { bypassNode, scriptNode } from '../graph/change-graph.ts';
import {
  postsTakeGrimspec,
  postsTakeProject,
  runsPosts,
  toolNodes,
  withoutPreNodes,
  withoutToolsBefore,
} from './tool-nodes.ts';

const project = { arguments: ['--of=<$projectpath>'] };

describe('postsTakeProject', () => {
  it('finds a post node that is on and names the project in an argument', () => {
    const graph = withPosts({ a: post(), b: post('/bin/b', project) });
    expect(postsTakeProject(graph)).toBe(true);
    expect(postsTakeProject(bypassNode(graph, 'b', true))).toBe(false);
  });

  it('leaves out a pre-process node, and a placeholder that no run fills in', () => {
    expect(postsTakeProject(withPres({ a: pre('/bin/a', project) }))).toBe(false);
    const escaped = post('/bin/a', { arguments: ['<$projectpath:x>'] });
    expect(postsTakeProject(withPosts({ a: escaped }))).toBe(false);
  });
});

describe('postsTakeGrimspec', () => {
  it("finds a post node that is on and names the .grimspec, as one with a format's script does", () => {
    const script = { arguments: ['<$grimspecfolder>/scripts/4EF6'] };
    const graph = withPosts({ a: post('/bin/a', project), b: post('/bin/sh', script) });
    expect(postsTakeGrimspec(graph)).toBe(true);
    expect(postsTakeGrimspec(bypassNode(graph, 'b', true))).toBe(false);
    expect(postsTakeGrimspec(withPres({ a: pre('/bin/sh', script) }))).toBe(false);
  });
});

describe('runsPosts', () => {
  it('finds a post node that is on, and never a pre-process node', () => {
    const graph = withPosts({ a: post() });
    expect(runsPosts(graph)).toBe(true);
    expect(runsPosts(bypassNode(graph, 'a', true))).toBe(false);
    expect(runsPosts(withPres({ a: pre('/bin/a') }))).toBe(false);
  });

  it('finds none in a project with no graph', () => {
    expect(runsPosts(undefined)).toBe(false);
  });
});

describe('withoutPreNodes', () => {
  it('turns each pre-process node off, and leaves every other node as it is', () => {
    const graph = withPres({ a: pre('/bin/a'), b: pre('/bin/b') });
    const without = withoutPreNodes(graph);
    expect(preProcessNodes(without)).toEqual([]);
    expect(without.nodes['after-compile']).toEqual(graph.nodes['after-compile']);
    expect(preProcessNodes(graph)).toHaveLength(2);
  });
});

describe('withoutToolsBefore', () => {
  it('leaves only the tools after the compile, and runs each step as it is', () => {
    const script = { tool: '/bin/step', arguments: [], environment: {}, shell: false };
    const graph = scriptNode(withPosts({ a: post() }), 'text-to-markdown', script);
    const withBoth = {
      ...graph,
      nodes: { ...graph.nodes, 'before-compile': withPres({ b: pre() }).nodes['before-compile'] },
    };
    expect(toolNodes(withBoth).map(({ id }) => id)).toEqual(['b', 'a', 'text-to-markdown']);
    expect(toolNodes(withoutToolsBefore(withBoth)).map(({ id }) => id)).toEqual(['a']);
  });
});
