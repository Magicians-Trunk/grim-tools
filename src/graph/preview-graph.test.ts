import { describe, expect, it } from 'vite-plus/test';
import {
  chain as wiresOf,
  makeProject,
  post,
  pre,
  withPosts,
  withPres,
} from '../../test/graphs.ts';
import type { CompileGraph } from './compile-graph.ts';
import { AFTER_COMPILE, BEFORE_COMPILE } from './levels.ts';
import { previewGraph, previewPreGraph } from './preview-graph.ts';

/** The nodes and wires after the compile. */
const afterCompile = (graph: CompileGraph) => graph.nodes[AFTER_COMPILE];

/** A post node that runs `tool`, with Include in preview on or off. */
const postNode = (tool: string, includeInPreview: boolean) =>
  post(tool, includeInPreview ? { includeInPreview } : {});

/** `/bin/a` with Include in preview as given, then `/bin/b`, which the preview skips. */
const chain = (included = true): CompileGraph =>
  withPosts({ a: postNode('/bin/a', included), b: postNode('/bin/b', false) }, wiresOf('a', 'b'));

/** The chain with no post node in the preview, and a group that holds `/bin/c`. */
function withGroup(included: boolean, bypassed = false): CompileGraph {
  const graph = chain(false);
  afterCompile(graph).nodes.steps = {
    type: 'group',
    bypassed,
    settings: { name: 'Steps' },
    nodes: { c: postNode('/bin/c', included) },
    wires: {},
  };
  return graph;
}

describe('the graph that the preview runs', () => {
  it('bypasses each post node without Include in preview, in a group too, so it passes the chain on', () => {
    const graph = withGroup(false);
    const { nodes, wires } = afterCompile(graph);
    nodes.a = postNode('/bin/a', true);
    const shown = afterCompile(previewGraph(graph)!);
    expect(shown.nodes.a).toEqual(nodes.a);
    expect(shown.nodes.b).toEqual({ ...nodes.b, bypassed: true });
    expect(shown.nodes.steps).toEqual(
      expect.objectContaining({ nodes: { c: { ...postNode('/bin/c', false), bypassed: true } } }),
    );
    expect(shown.wires).toBe(wires);
  });

  it('runs a post node inside a group that the preview includes', () => {
    const graph = withGroup(true);
    expect(afterCompile(previewGraph(graph)!).nodes.steps).toEqual(afterCompile(graph).nodes.steps);
  });

  it('never makes a project, and is none where Make Project is the only node', () => {
    const made = makeProject();
    const both = withPosts({ a: postNode('/bin/a', true), made }, wiresOf('a', 'made'));
    expect(afterCompile(previewGraph(both)!).nodes.made).toEqual({ ...made, bypassed: true });
    expect(previewGraph(withPosts({ made }))).toBeUndefined();
  });

  it('is none while no post node runs with the preview', () => {
    expect(previewGraph(chain(false))).toBeUndefined();
    const bypassed = chain();
    afterCompile(bypassed).nodes.a = { ...postNode('/bin/a', true), bypassed: true };
    expect(previewGraph(bypassed)).toBeUndefined();
  });

  it('is none where the only post node in the preview is in a bypassed group', () => {
    expect(previewGraph(withGroup(true, true))).toBeUndefined();
  });

  it('runs a pre-process node with Include in preview, and is none where no such node has it', () => {
    const [included, left] = [pre('/bin/a', { includeInPreview: true }), pre('/bin/b')];
    const shown = previewPreGraph(withPres({ a: included, b: left }))!;
    expect(shown.nodes[BEFORE_COMPILE].nodes).toEqual({
      a: included,
      b: { ...left, bypassed: true },
    });
    expect(previewPreGraph(withPres({ b: left }))).toBeUndefined();
  });
});
