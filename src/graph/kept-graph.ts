/**
 * A kept compile graph, brought up to its project. A graph holds a box for each section type,
 * and for each layout and each style of the format, by its name. The project can gain, lose or
 * rename one after the graph was written.
 */
import type { CompileGraph, GraphNode, Level } from './compile-graph.ts';
import { namedBy } from './node-ids.ts';
import type { NamedBox } from './node-ids.ts';
import { nodeType } from './stage-catalog.ts';

/** A box that the graph skips or puts a script in place of, for a thing that is gone. */
export interface GoneBox {
  /** The box's ID. */
  id: string;
  /** The box's type. */
  type: NamedBox;
  /** What the box is for: the ID of a section type or a layout, or the name of a style. */
  name: string;
  /** What the graph changes: it skips the box of a style, or puts a script in place of a section type. */
  has: 'bypass' | 'script';
}

/** A graph brought up to its project, and the boxes in it whose change now does nothing. */
export interface CurrentGraph {
  /** The graph, with a box for each section type, layout and style that the project has. */
  graph: CompileGraph;
  /** The skipped and the scripted boxes whose thing is gone. */
  gone: GoneBox[];
}

/**
 * What the graph changes of a box: its bypass, or a script in its place. None for a box left as it is,
 * and none for a bypass that the compile refuses.
 */
function changeOf(node: GraphNode): GoneBox['has'] | undefined {
  if (node.bypassed && nodeType(node.type).canSkip) {
    return 'bypass';
  }
  return 'script' in node && node.script !== undefined ? 'script' : undefined;
}

/**
 * Whether a change of a box of Scrivener's graph does nothing: one for a section type that no
 * document takes, or for a style that only the project has.
 */
const isIdle = (node: GraphNode) =>
  (node.type === 'section-type' && node.settings?.unused === true) ||
  (node.type === 'style' && node.settings?.unwritten === true);

/** The frames whose boxes name what they are for, each with the type of its boxes. */
const framesIn = ({ nodes }: CompileGraph): [type: NamedBox, frame: Level][] => [
  ['section-type', nodes.sections.nodes['your-sections']],
  ['layout', nodes.layouts.nodes['your-layouts']],
  ['style', nodes.styles.nodes['your-styles']],
];

/**
 * A kept graph with a box for each section type, layout and style that its project gained, in the
 * place that Scrivener's graph gives it. It also names each box that the graph skips, or puts a
 * script in place of, whose section type, layout or style is gone. A section type that no document
 * takes counts as gone, since the script in its place does nothing. So does a style that only the
 * project has, since a skip leaves out what the format writes. It changes neither graph.
 *
 * @param kept - The graph that the project keeps.
 * @param scrivener - Scrivener's graph for the project and the format, as `scrivenerGraph` gives it.
 * @returns The graph brought up to the project, and the boxes whose thing is gone.
 */
export function currentGraph(kept: CompileGraph, scrivener: CompileGraph): CurrentGraph {
  const graph = structuredClone(kept);
  const gone: GoneBox[] = [];
  const given = new Map(framesIn(scrivener));
  for (const [type, frame] of framesIn(graph)) {
    const { nodes } = given.get(type)!;
    for (const [id, node] of Object.entries(frame.nodes)) {
      const has = changeOf(node);
      const own = nodes[id];
      if ((own === undefined || isIdle(own)) && has !== undefined) {
        gone.push({ id, type, name: namedBy(type, id), has });
      }
    }
    frame.nodes = { ...structuredClone(nodes), ...frame.nodes };
  }
  return { graph, gone };
}

/**
 * A box whose thing is gone, as a sentence that says what the graph's change of it does now.
 *
 * @param box - The box.
 * @returns The sentences, with the command that corrects the graph.
 */
export const describeGoneBox = ({ id, name, has }: GoneBox): string =>
  has === 'bypass'
    ? `The compile graph skips "${id}", but the format has no style "${name}", so the skip does nothing. Skip the box of its new name with graph bypass, or turn this one on with graph bypass --undo.`
    : `The compile graph puts a script in place of "${id}", but the project uses no section type "${name}". Take the script out with graph script --undo.`;
