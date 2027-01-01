/** The compile graphs of the tests: Scrivener's own for the fixture, with steps of a person's own. */
import type { CompileGraph, GraphNode, Level, Wire } from '../src/graph/compile-graph.ts';
import {
  AFTER_COMPILE,
  AFTER_INGEST,
  BEFORE_COMPILE,
  BEFORE_INGEST,
  nodeWithId,
  ROUND_TRIP,
} from '../src/graph/levels.ts';
import { scrivenerGraph } from '../src/graph/scrivener-graph.ts';
import type { NodeSettings } from '../src/graph/stage-catalog.ts';
import { wireId } from '../src/graph/wires.ts';
import { fixtureModel } from './fixture-project.ts';

/** The ID of the group whose steps change the text one after another. */
export const FILL_IN = 'fill-in-and-replace';

/** Scrivener's graph of the fixture, made once for the test file. */
const FIXTURE_GRAPH = await scrivenerGraph(await fixtureModel());

/** A copy of Scrivener's graph of the fixture. */
export const fixtureGraph = (): CompileGraph => structuredClone(FIXTURE_GRAPH);

/** A node of a person's own, of either stage. */
type OwnNode<Type extends 'pre' | 'post' | 'make-project' | 'ingest-script'> = Extract<
  GraphNode,
  { type: Type }
>;

/** The settings of a tool that runs once for each file, with these changes. */
export const toolSettings = (
  tool: string,
  changed: Partial<NodeSettings<'post'>> = {},
): NodeSettings<'post'> => ({
  tool,
  inputs: [],
  arguments: [],
  environment: {},
  runFor: 'each-file',
  shell: false,
  stopOnFailure: true,
  ...changed,
});

/** A post node that runs this tool. */
export const post = (
  tool = '/usr/bin/true',
  changed?: Partial<NodeSettings<'post'>>,
): OwnNode<'post'> => ({ type: 'post', bypassed: false, settings: toolSettings(tool, changed) });

/** A pre-process node that runs this tool. */
export const pre = (
  tool = '/usr/bin/true',
  changed?: Partial<NodeSettings<'pre'>>,
): OwnNode<'pre'> => ({ type: 'pre', bypassed: false, settings: toolSettings(tool, changed) });

/** A step of a person's own before or after the ingest, which runs this tool. */
export const ingestScript = (
  tool = '/usr/bin/true',
  changed?: Partial<NodeSettings<'ingest-script'>>,
): OwnNode<'ingest-script'> => ({
  type: 'ingest-script',
  bypassed: false,
  settings: { tool, arguments: [], environment: {}, shell: false, stopOnFailure: true, ...changed },
});

/** The settings of a Make Project node that takes Write's files, with these changes. */
export const projectSettings = (
  changed: Partial<NodeSettings<'make-project'>> = {},
): NodeSettings<'make-project'> => ({
  inputs: [{ node: 'write' }],
  project: '/books/Made.scriv',
  whenThere: 'ingest',
  ingest: { rules: {} },
  stopOnFailure: true,
  ...changed,
});

/** A Make Project node, with these changes to its settings. */
export const makeProject = (
  changed?: Partial<NodeSettings<'make-project'>>,
): OwnNode<'make-project'> => ({
  type: 'make-project',
  bypassed: false,
  settings: projectSettings(changed),
});

/** Wires from each ID to the next, each by its own ID. */
export const chain = (...ids: string[]): Record<string, Wire> =>
  Object.fromEntries(
    ids.slice(1).map((to, index) => {
      const wire = { from: ids[index]!, to };
      return [wireId(wire), wire];
    }),
  );

/** The fixture's graph with these nodes in After Compile, one after another unless `wires` says. */
export function withPosts(
  nodes: Record<string, OwnNode<'post' | 'make-project'>>,
  wires: Record<string, Wire> = chain(...Object.keys(nodes)),
): CompileGraph {
  const graph = fixtureGraph();
  Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires });
  return graph;
}

/**
 * The fixture's graph with these nodes in Before Compile, one after another and then on to the
 * compile, unless `wires` says.
 */
export function withPres(
  nodes: Record<string, OwnNode<'pre'>>,
  wires: Record<string, Wire> = chain(...Object.keys(nodes), BEFORE_COMPILE),
  graph = fixtureGraph(),
): CompileGraph {
  Object.assign(graph.nodes[BEFORE_COMPILE], { nodes, wires });
  return graph;
}

/**
 * The fixture's graph with these steps in Before ingest, one after another unless `wires` says, and
 * these in After ingest, one after another before Check the round trip.
 */
export function withIngestScripts(
  before: Record<string, OwnNode<'ingest-script'>>,
  after: Record<string, OwnNode<'ingest-script'>> = {},
  wires: Record<string, Wire> = chain(...Object.keys(before)),
): CompileGraph {
  const graph = fixtureGraph();
  Object.assign(graph.nodes[BEFORE_INGEST], { nodes: before, wires });
  const stage = graph.nodes[AFTER_INGEST];
  stage.nodes = { ...after, ...stage.nodes };
  stage.wires = chain(...Object.keys(after), ROUND_TRIP);
  return graph;
}

/** The node with this ID, which the test knows that the graph holds. */
export function nodeOf(graph: CompileGraph, id: string): GraphNode {
  const node = nodeWithId(graph, id);
  if (node === undefined) {
    throw new Error(`The graph has no node "${id}".`);
  }
  return node;
}

/** The frame or the group with this ID, by its nodes and its wires. */
export function levelOf(graph: CompileGraph, id: string): Level {
  const node = nodeOf(graph, id);
  if (!('nodes' in node)) {
    throw new Error(`"${id}" holds no nodes.`);
  }
  return node;
}

/** Each wire of a frame or a group, as `from -> to` with its branch after it, in sorted order. */
export const wiresOf = (graph: CompileGraph, id: string) =>
  Object.values(levelOf(graph, id).wires)
    .map(({ from, to, on }) =>
      [`${from} -> ${to}`, ...(on === undefined ? [] : [`on ${on}`])].join(' '),
    )
    .toSorted();
