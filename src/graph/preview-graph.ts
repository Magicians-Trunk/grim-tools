/**
 * The compile graph as the preview of a compile runs it: each pre-process and post node without Include in preview is bypassed, so it passes the chain
 * on and runs nothing, as a bypassed node does. So is each Make Project node, which never runs with
 * the preview. A bypassed group runs none of its nodes.
 */
import type { CompileGraph } from './compile-graph.ts';
import type { MovingNode } from './moving-node.ts';
import { AFTER_COMPILE, BEFORE_COMPILE } from './levels.ts';

/** The types of the nodes that run a tool beside a compile, in its two stages. */
type ToolType = 'pre' | 'post';

/** A node as the preview runs it: bypassed, if it is one that the preview doesn't run. */
function previewNode([id, node]: [string, MovingNode]): [string, MovingNode] {
  if (node.type === 'group') {
    return [id, { ...node, nodes: previewNodes(node.nodes) }];
  }
  const skipped =
    node.type === 'make-project' ||
    ((node.type === 'post' || node.type === 'pre') && node.settings.includeInPreview !== true);
  return [id, skipped ? { ...node, bypassed: true } : node];
}

/** The nodes, with each one bypassed that the preview doesn't include, wherever it is. */
function previewNodes(nodes: Record<string, MovingNode>): Record<string, MovingNode> {
  return Object.fromEntries(Object.entries(nodes).map(previewNode));
}

/** Whether the nodes hold one of a type that runs, in no bypassed group. */
const runsAny = (nodes: Record<string, MovingNode>, type: ToolType): boolean =>
  Object.values(nodes).some(
    (node) =>
      !node.bypassed && (node.type === 'group' ? runsAny(node.nodes, type) : node.type === type),
  );

/** The graph with the nodes of a stage as the preview runs them, or none when it runs none there. */
function previewStage(
  graph: CompileGraph,
  stage: typeof BEFORE_COMPILE | typeof AFTER_COMPILE,
  type: ToolType,
): CompileGraph | undefined {
  const held = graph.nodes[stage];
  const nodes = previewNodes(held.nodes);
  return runsAny(nodes, type)
    ? { ...graph, nodes: { ...graph.nodes, [stage]: { ...held, nodes } } }
    : undefined;
}

/**
 * The graph as the preview runs its post nodes.
 *
 * @param graph - The project's compile graph.
 * @returns The graph, or none when no post node of it runs with the preview.
 */
export const previewGraph = (graph: CompileGraph): CompileGraph | undefined =>
  previewStage(graph, AFTER_COMPILE, 'post');

/** The graph as the preview runs its pre-process nodes, or none when none of them runs with it. */
export const previewPreGraph = (graph: CompileGraph): CompileGraph | undefined =>
  previewStage(graph, BEFORE_COMPILE, 'pre');
