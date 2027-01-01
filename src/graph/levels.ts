/** The walk of a compile graph: the graph, its stages, their frames and the groups in them. */
import { isGroup } from './compile-graph.ts';
import type { CompileGraph, GraphNode, Level } from './compile-graph.ts';

/** The ID of the stage of a person's own steps that run before the compile. */
export const BEFORE_COMPILE = 'before-compile';

/** The ID of the stage of a person's own steps that run after the compile. */
export const AFTER_COMPILE = 'after-compile';

/** The ID of the stage of a person's own steps that run before the ingest. */
export const BEFORE_INGEST = 'before-ingest';

/** The ID of the stage of a person's own steps that run after the ingest. */
export const AFTER_INGEST = 'after-ingest';

/** The ID of Check the round trip, the box that After ingest ends with. */
export const ROUND_TRIP = 'check-the-round-trip';

/** Whether a frame is a stage of a person's own steps around the ingest. */
export const isAroundIngest = (frame: string | undefined) =>
  frame === BEFORE_INGEST || frame === AFTER_INGEST;

/** The ID of the frame whose steps change the text one after another, in the order of its wires. */
export const FILL_IN = 'fill-in-and-replace';

/** The graph and each frame and group in it, the outermost first. */
export function levelsOf(level: Level): Level[] {
  const inner = Object.values(level.nodes).filter(isGroup).flatMap(levelsOf);
  return [level, ...inner];
}

/**
 * Each node of the graph, of its frames and of the groups in them, by ID, in the graph's order, with
 * whether it is off: it is bypassed, or a node that holds it is.
 */
export function everyNodeOff(
  { nodes }: Pick<Level, 'nodes'>,
  around = false,
): [id: string, node: GraphNode, off: boolean][] {
  return Object.entries(nodes).flatMap(([id, node]): [string, GraphNode, boolean][] => {
    const off = around || node.bypassed;
    return [[id, node, off], ...(isGroup(node) ? everyNodeOff(node, off) : [])];
  });
}

/** Each node of the graph, of its frames and of the groups in them, by ID, in the graph's order. */
export const everyNode = (graph: Pick<Level, 'nodes'>): [id: string, node: GraphNode][] =>
  everyNodeOff(graph).map(([id, node]) => [id, node]);

/** The node with an ID, wherever it is in the graph, or none. */
export const nodeWithId = (graph: Pick<Level, 'nodes'>, id: string): GraphNode | undefined =>
  everyNode(graph).find(([each]) => each === id)?.[1];

/**
 * The IDs of a level's nodes in the order its wires give, each node after those wired to it. A wire
 * that leads out of the level sets no order.
 */
export function wiredOrder({ nodes, wires }: Level): string[] {
  const inner = Object.values(wires).filter(({ to }) => to in nodes);
  const waits = new Map(Object.keys(nodes).map((id) => [id, 0]));
  for (const { to } of inner) {
    waits.set(to, waits.get(to)! + 1);
  }
  const order: string[] = [];
  const ready = [...waits].filter(([, count]) => count === 0).map(([id]) => id);
  for (let id = ready.shift(); id !== undefined; id = ready.shift()) {
    order.push(id);
    for (const { to } of inner.filter((wire) => wire.from === id)) {
      const count = waits.get(to)! - 1;
      waits.set(to, count);
      if (count === 0) {
        ready.push(to);
      }
    }
  }
  return order;
}

/** The steps of Fill in and replace, in the order that the compile runs them, each group opened. */
export function filledIn(graph: CompileGraph): [id: string, node: GraphNode, bypassed: boolean][] {
  return stepsOf(graph.nodes.settings.nodes[FILL_IN], false);
}

/** The steps of a level in the order of its wires, each group opened in its place. */
function stepsOf(level: Level, bypassed: boolean): [string, GraphNode, boolean][] {
  return wiredOrder(level).flatMap((id): [string, GraphNode, boolean][] => {
    const node = level.nodes[id]!;
    const off = bypassed || node.bypassed;
    return isGroup(node) ? stepsOf(node, off) : [[id, node, off]];
  });
}

/** Where a node is: the graph, frame or group that holds it, and the frame around that. */
export interface Held {
  /** The graph, the frame or the group whose nodes hold the node. */
  level: Level;
  /** The node. */
  node: GraphNode;
  /** The ID of the frame that holds the node, itself or in a group. None for a stage. */
  frame?: string;
}

/** Where the node with an ID is, or none. */
export function heldAt(level: Level, id: string, frame?: string): Held | undefined {
  const node = level.nodes[id];
  if (node !== undefined) {
    return { level, node, ...(frame === undefined ? {} : { frame }) };
  }
  for (const [each, inner] of Object.entries(level.nodes)) {
    const found = isGroup(inner)
      ? heldAt(inner, id, inner.type === 'group' ? frame : each)
      : undefined;
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}
