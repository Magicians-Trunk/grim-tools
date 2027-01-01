/**
 * The compile graph's file, written the same way every time: keys sorted, one entry to a line,
 * and nodes and wires keyed by their IDs. So git's own line merge joins most changes, and a real
 * clash shows as a plain conflict.
 */
import { z } from 'zod';
import { COMPILE_GRAPH_FILE, featureText } from '../grimspec/grimspec-format.ts';
import { compileGraphSchema, isGroup } from './compile-graph.ts';
import type { CompileGraph, GraphNode, Level } from './compile-graph.ts';
import { everyNode } from './levels.ts';
import { GRAPH_STAGES, nodeType } from './stage-catalog.ts';

/** The settings of a node that the graph's file keeps, or none: the project keeps the others. */
function storedSettings({ type, settings }: GraphNode): object {
  const { settingsIn, inGraph } = nodeType(type);
  if (settingsIn === 'graph') {
    return { settings };
  }
  const kept = Object.entries(settings ?? {}).filter(([key]) => inGraph.includes(key));
  return kept.length === 0 ? {} : { settings: Object.fromEntries(kept) };
}

/** A node as its file keeps it: without the settings that the project keeps. */
function storedNode(node: GraphNode): object {
  const { settings: _settings, ...kept } = node;
  const inner = isGroup(node) ? { nodes: storedNodes(node.nodes) } : {};
  return { ...kept, ...storedSettings(node), ...inner };
}

/** Each node as its file keeps it, by ID. */
function storedNodes(nodes: Level['nodes']): Record<string, object> {
  return Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, storedNode(node)]));
}

/** Whether a node holds settings that the project keeps. */
function holdsScrivenerSettings({ type, settings }: GraphNode): boolean {
  const { settingsIn, inGraph } = nodeType(type);
  return (
    settingsIn === 'scrivener' && Object.keys(settings ?? {}).some((key) => !inGraph.includes(key))
  );
}

/**
 * The ID of each node that holds settings which the project keeps, in the graph, its frames and its
 * groups. The graph's file keeps none of them, since the `.scriv` holds them.
 */
const scrivenerSettingsIn = (graph: CompileGraph): string[] =>
  everyNode(graph)
    .filter(([, node]) => holdsScrivenerSettings(node))
    .map(([id]) => id);

/**
 * The compile graph as its file's text. It holds no settings that live in the `.scriv`.
 */
export function writeGraph(graph: CompileGraph): string {
  return featureText({ ...graph, nodes: storedNodes(graph.nodes) });
}

/** The part of a graph's JSON that says which stages it has. */
const withStages = z.object({ nodes: z.record(z.string(), z.unknown()) });

/** How to add the stages that a graph lacks to its file, or nothing for a graph that lacks none. */
function lackedStages(json: unknown, file: string): string {
  const { data } = withStages.safeParse(json);
  const lacked = data ? GRAPH_STAGES.filter((stage) => !(stage in data.nodes)) : [];
  if (lacked.length === 0) {
    return '';
  }
  const named = lacked.map((stage) => `"${stage}"`).join(', ');
  return [
    `\nThe graph in ${file} lacks these stages: ${named}.`,
    'To print a graph that has them, run: grim-tools graph show PROJECT --graph NEW_FILE',
    'PROJECT is your project, and NEW_FILE is the path of a file that is not there.',
    `Copy these stages from "nodes", and all of the last "wires", into ${file}.`,
  ].join('\n');
}

/** The most frames and groups that a graph holds, one in another. */
export const MOST_LEVELS = 64;

/** The most nodes that a graph holds, with those in its frames and groups. */
export const MOST_NODES = 2000;

/** What the JSON of a graph or of a node holds in it. */
const heldNodes = (node: unknown): unknown[] =>
  Object.values(Object(Reflect.get(Object(node), 'nodes')));

/**
 * Stops on a graph that is too large, before the schema and the checks go into each node.
 *
 * @throws Error When the graph holds too many nodes, or too many groups in one another.
 */
export function checkSize(json: unknown, file: string): void {
  let held = heldNodes(json);
  let nodes = 0;
  for (let level = 1; held.length > 0; level += 1) {
    nodes += held.length;
    if (level > MOST_LEVELS) {
      throw new Error(
        `The compile graph in ${file} holds more than ${MOST_LEVELS} groups, one in another. Take the nodes out of some of the groups.`,
      );
    }
    if (nodes > MOST_NODES) {
      throw new Error(
        `The compile graph in ${file} holds more than ${MOST_NODES} nodes. Take some of them out.`,
      );
    }
    held = held.flatMap(heldNodes);
  }
}

/** The keys that the file of a compile graph has, also where a merge or an edit broke it. */
const GRAPH_KEYS = ['display', 'nodes', 'ownOrder', 'wires'];

/** Whether a text is that of a compile graph, also of one that does not read. */
export const isGraphText = (text: string): boolean =>
  text.trimStart().startsWith('{') && GRAPH_KEYS.every((key) => text.includes(`"${key}":`));

/**
 * Reads the compile graph's file. Its Scrivener steps have no settings, until the project's own
 * fill them in.
 *
 * @param text - The file's text.
 * @param file - The file's path, for the error of a graph that lacks a stage.
 * @returns The graph.
 * @throws SyntaxError When the text is not JSON.
 * @throws Error When the graph holds too many nodes, or too many groups in one another.
 * @throws Error When the JSON is not a compile graph, with each place that does not match, or when
 *   it gives settings that the project keeps, with the nodes that hold them.
 */
export function readGraph(text: string, file: string = COMPILE_GRAPH_FILE): CompileGraph {
  const json: unknown = JSON.parse(text);
  checkSize(json, file);
  const read = compileGraphSchema.safeParse(json);
  if (!read.success) {
    throw new Error(
      `The compile graph does not match its schema. Correct each place below:\n${z.prettifyError(read.error)}${lackedStages(json, file)}`,
    );
  }
  const held = scrivenerSettingsIn(read.data);
  if (held.length > 0) {
    const named = held.map((id) => `"${id}"`).join(', ');
    throw new Error(
      `The graph gives settings for these steps, which the project keeps: ${named}. Take them out of the file, and change them with project choices or the format commands.`,
    );
  }
  return read.data;
}
