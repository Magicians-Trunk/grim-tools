/** The nodes of a compile graph that run a person's own tool, and the graph without its projects. */
import { scriptsIn } from '../compile/planned-steps.ts';
import { bypassNode, scriptNode } from '../graph/change-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { everyNode, everyNodeOff, nodeWithId } from '../graph/levels.ts';
import { takesGrimspec, takesProject } from '../graph/post-arguments.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import type { StepScript } from '../graph/step-script.ts';

/** A node that runs a tool: a pre-process node, a post node, or a step with a script in its place. */
export interface ToolNode {
  /** The node's ID. */
  id: string;
  /** The tool, how it runs, and the files that it takes and makes, which a step's script has none of. */
  settings: StepScript & Partial<Pick<NodeSettings<'post'>, 'inputs' | 'output'>>;
}

/**
 * The nodes that run a person's own tool. A bypassed node, or one in a bypassed group, runs none.
 *
 * @param graph - The compile graph.
 */
export function toolNodes(graph: CompileGraph): ToolNode[] {
  const taking = everyNodeOff(graph).flatMap(([id, node, off]): ToolNode[] =>
    !off && (node.type === 'pre' || node.type === 'post') ? [{ id, settings: node.settings }] : [],
  );
  const scripted = scriptsIn(graph).map(({ id, script }) => ({ id, settings: script }));
  return [...taking, ...scripted];
}

/** Whether a node runs before the post nodes: a pre-process node, or a script in a step's place. */
export const runsBeforePosts = (graph: CompileGraph, { id }: ToolNode) =>
  nodeWithId(graph, id)?.type !== 'post';

/**
 * Whether a tool of After Compile runs on what the compile wrote, so that it can make the final file.
 *
 * @param graph - The compile graph, or none for a project that keeps none.
 */
export const runsPosts = (graph: CompileGraph | undefined): boolean =>
  graph !== undefined && toolNodes(graph).some((node) => !runsBeforePosts(graph, node));

/**
 * Whether a post node that runs names the project, by `<$projectpath>` in its arguments.
 *
 * @param graph - The compile graph.
 */
export const postsTakeProject = (graph: CompileGraph): boolean =>
  toolNodes(graph).some(
    (node) => !runsBeforePosts(graph, node) && takesProject(node.settings.arguments),
  );

/**
 * Whether a post node that runs names the `.grimspec`, by `<$grimspecfolder>` in its arguments, as a
 * node that runs a format's script does.
 *
 * @param graph - The compile graph.
 */
export const postsTakeGrimspec = (graph: CompileGraph): boolean =>
  toolNodes(graph).some(
    (node) => !runsBeforePosts(graph, node) && takesGrimspec(node.settings.arguments),
  );

/** Whether the graph has a Make Project node that is on, and in no bypassed group. */
export const makesProject = (graph: CompileGraph): boolean =>
  everyNodeOff(graph).some(([, { type }, off]) => type === 'make-project' && !off);

/** The graph with each node of a type bypassed, wherever it is. */
const withoutType = (graph: CompileGraph, off: 'make-project' | 'pre'): CompileGraph =>
  everyNode(graph)
    .filter(([, { type }]) => type === off)
    .reduce((without, [id]) => bypassNode(without, id, true), graph);

/** The graph with each Make Project node bypassed, so a chain passes it and makes no project. */
export const withoutProjects = (graph: CompileGraph): CompileGraph =>
  withoutType(graph, 'make-project');

/** The graph with each pre-process node bypassed, for a compile that only reads the project. */
export const withoutPreNodes = (graph: CompileGraph): CompileGraph => withoutType(graph, 'pre');

/**
 * The graph with none of its tools before the render, for a trial that runs no tool: each pre-process
 * node is bypassed, and each step runs as it is, with no script in its place.
 */
export const withoutToolsBefore = (graph: CompileGraph): CompileGraph =>
  scriptsIn(graph).reduce(
    (without, { id }) => scriptNode(without, id, undefined),
    withoutPreNodes(graph),
  );
