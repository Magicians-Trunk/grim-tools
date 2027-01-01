import { describe, expect, it } from 'vite-plus/test';
import { fixtureGraph, levelOf, nodeOf } from '../../test/graphs.ts';
import type { CompileGraph } from './compile-graph.ts';
import { bypassNode, scriptNode } from './change-graph.ts';
import { currentGraph, describeGoneBox } from './kept-graph.ts';

/** The fixture's graph as a project kept it when the box had the ID `was`. */
function renamed(graph: CompileGraph, frame: string, is: string, was: string): CompileGraph {
  const { nodes } = levelOf(graph, frame);
  nodes[was] = nodes[is]!;
  delete nodes[is];
  return graph;
}

describe('a kept graph brought up to its project', () => {
  it('is as it was where the project gained and lost nothing', () => {
    const kept = bypassNode(fixtureGraph(), 'style:Marked', true);
    expect(currentGraph(kept, fixtureGraph())).toEqual({ graph: kept, gone: [] });
  });

  it.each([
    ['your-sections', 'section-type:T-HEADING'],
    ['your-layouts', 'layout:L-HEADING'],
    ['your-styles', 'style:Code Span'],
  ])('gains a box in %s for what the project gained, in its place', (frame, id) => {
    const kept = fixtureGraph();
    delete levelOf(kept, frame).nodes[id];
    const { graph, gone } = currentGraph(kept, fixtureGraph());
    expect(Object.keys(levelOf(graph, frame).nodes)).toEqual(
      Object.keys(levelOf(fixtureGraph(), frame).nodes),
    );
    expect(nodeOf(graph, id).bypassed).toBe(false);
    expect(gone).toEqual([]);
    expect(levelOf(kept, frame).nodes).not.toHaveProperty([id]);
  });

  it('names a script in place of a section type that no document takes', () => {
    const script = { tool: '/bin/x', arguments: [], environment: {}, shell: false };
    const scrivener = fixtureGraph();
    Object.assign(nodeOf(scrivener, 'section-type:T-HEADING'), {
      settings: { sectionType: 'T-HEADING', unused: true },
    });
    const kept = scriptNode(fixtureGraph(), 'section-type:T-HEADING', script);
    const { graph, gone } = currentGraph(kept, scrivener);
    expect(gone).toEqual([
      { id: 'section-type:T-HEADING', type: 'section-type', name: 'T-HEADING', has: 'script' },
    ]);
    expect(nodeOf(graph, 'section-type:T-HEADING')).toMatchObject({ script });
    expect(currentGraph(fixtureGraph(), scrivener).gone).toEqual([]);
  });

  it('names a skipped style that the format renamed, and keeps its box', () => {
    const skipped = bypassNode(fixtureGraph(), 'style:Marked', true);
    const kept = renamed(skipped, 'your-styles', 'style:Marked', 'style:Old');
    const { graph, gone } = currentGraph(kept, fixtureGraph());
    expect(gone).toEqual([{ id: 'style:Old', type: 'style', name: 'Old', has: 'bypass' }]);
    expect(nodeOf(graph, 'style:Old').bypassed).toBe(true);
    expect(nodeOf(graph, 'style:Marked').bypassed).toBe(false);
    expect(describeGoneBox(gone[0]!)).toBe(
      'The compile graph skips "style:Old", but the format has no style "Old", so the skip does nothing. Skip the box of its new name with graph bypass, or turn this one on with graph bypass --undo.',
    );
  });

  it('names a script in place of a section type that is gone, and no box left as it was', () => {
    const script = { tool: '/bin/x', arguments: [], environment: {}, shell: false };
    const scripted = scriptNode(fixtureGraph(), 'section-type:T-HEADING', script);
    const one = renamed(scripted, 'your-sections', 'section-type:T-HEADING', 'section-type:T-OLD');
    const kept = renamed(one, 'your-layouts', 'layout:L-TEXT', 'layout:L-OLD');
    const { gone } = currentGraph(kept, fixtureGraph());
    expect(gone).toEqual([
      { id: 'section-type:T-OLD', type: 'section-type', name: 'T-OLD', has: 'script' },
    ]);
    expect(describeGoneBox(gone[0]!)).toBe(
      'The compile graph puts a script in place of "section-type:T-OLD", but the project uses no section type "T-OLD". Take the script out with graph script --undo.',
    );
  });
});
