/**
 * Houdini's Collapse to Subnet for a compile graph: a run of steps of one chain goes into a new
 * group, in their place. Also why a collapse can't be made, which an editor checks before it offers
 * one.
 */
import { freeId } from './add-nodes.ts';
import type { AddedNode } from './add-nodes.ts';
import { addWire, changedSoundly, takeWires } from './change-graph.ts';
import type { CompileGraph, GroupNode, Level, Wire } from './compile-graph.ts';
import { GraphChangeError, MissingNodeError } from './graph-change-errors.ts';
import { heldAt, isAroundIngest } from './levels.ts';
import { nodeType } from './stage-catalog.ts';
import { wireId } from './wires.ts';

/** The ID a group that a collapse makes takes, with a number after it when another node has it. */
const GROUP_ID = 'group';

/** Why a run of nodes can't collapse into a group. */
export type CollapseProblem =
  | {
      /** No node is given. */
      kind: 'no-nodes';
    }
  | {
      /** The graph has no node with this ID. */
      kind: 'missing-node';
      /** The ID that no node of the graph has. */
      node: string;
    }
  | {
      /** The nodes are in more than one graph or group. */
      kind: 'two-levels';
    }
  | {
      /** The node keeps its place: it is in no frame whose steps move. */
      kind: 'keeps-place';
      /** The ID of the node that keeps its place. */
      node: string;
    }
  | {
      /** The nodes are not one run of their chain, or a wire comes into or leaves its middle. */
      kind: 'not-a-run';
    };

/** A collapse that can be made: the level that holds the run, and its nodes in chain order. */
interface Run {
  level: Level;
  order: string[];
}

/**
 * The nodes of a run in their chain's order, from its first node to its last, or none when the
 * wires between them don't make one run.
 */
function runOrder(ids: string[], inner: Wire[]): string[] | undefined {
  const next = new Map(inner.map((wire) => [wire.from, wire.to]));
  const first = ids.filter((id) => !inner.some((wire) => wire.to === id));
  if (inner.length !== ids.length - 1 || next.size !== inner.length || first.length !== 1) {
    return undefined;
  }
  const order = [first[0]!];
  for (let id = next.get(first[0]!); id !== undefined; id = next.get(id)) {
    order.push(id);
  }
  return order.length === ids.length ? order : undefined;
}

/** Whether a run's only wires in and out of it come into its first node and leave its last. */
function closed({ wires }: Level, inRun: (id: string) => boolean, order: string[]): boolean {
  return Object.values(wires).every(
    ({ from, to }) =>
      inRun(from) === inRun(to) || (inRun(to) ? to === order[0] : from === order.at(-1)),
  );
}

/** The run that the nodes make in their level, or why they make none. */
function runOf(graph: CompileGraph, ids: string[]): Run | CollapseProblem {
  if (ids.length === 0) {
    return { kind: 'no-nodes' };
  }
  const holders = ids.map((id) => heldAt(graph, id));
  const missing = ids.find((_, at) => holders[at] === undefined);
  if (missing !== undefined) {
    return { kind: 'missing-node', node: missing };
  }
  const { level } = holders[0]!;
  if (holders.some((holder) => holder!.level !== level)) {
    return { kind: 'two-levels' };
  }
  const { frame } = holders[0]!;
  if (frame === undefined || nodeType(frame).stepOrder !== 'move' || isAroundIngest(frame)) {
    return { kind: 'keeps-place', node: ids[0]! };
  }
  const inRun = (end: string) => ids.includes(end);
  const inner = Object.values(level.wires).filter(({ from, to }) => inRun(from) && inRun(to));
  const order = runOrder([...new Set(ids)], inner);
  return order !== undefined && closed(level, inRun, order)
    ? { level, order }
    : { kind: 'not-a-run' };
}

/**
 * Why the nodes can't collapse into one group, or none where they can: they are one run of one
 * chain, in one frame whose steps move, or in one group there. It changes nothing.
 */
export function collapseProblem(graph: CompileGraph, ids: string[]): CollapseProblem | undefined {
  const run = runOf(graph, ids);
  return 'kind' in run ? run : undefined;
}

/** A collapse problem in words, for the error a collapse stops with. */
function describeCollapse(
  problem: Exclude<CollapseProblem, { kind: 'missing-node' }>,
  ids: string[],
): string {
  const named = `"${ids.join('", "')}"`;
  if (problem.kind === 'no-nodes') {
    return 'A collapse needs at least one node.';
  }
  if (problem.kind === 'two-levels') {
    return `${named} are not all in the same frame or group.`;
  }
  if (problem.kind === 'keeps-place') {
    return `"${problem.node}" keeps its place, so it does not go into a group. Only the steps of Before Compile, Fill in and replace, and After Compile do.`;
  }
  return `${named} are not one run of their chain, so they can't go into one group.`;
}

/**
 * The graph with a run of nodes of one chain collapsed into a new group, named `name`, which takes
 * their place: Houdini's Collapse to Subnet. The group keeps the run's order and the wires between
 * its nodes, and takes the wires into the run's first node and out of its last, with their
 * branches. Its ID is `group`, with a number after it when another node has that ID.
 *
 * @throws {@link MissingNodeError} When the graph has no node with one of the IDs.
 * @throws {@link GraphChangeError} When {@link collapseProblem} gives a problem, or when the new
 *   group breaks the graph's checks, such as a branch or a post node's chain that ends at it.
 * @returns The changed graph, and the new group's ID.
 */
export function collapseNodes(graph: CompileGraph, ids: string[], name: string): AddedNode {
  const id = freeId(graph, GROUP_ID);
  const collapsed = changedSoundly(graph, (copy) => {
    const run = runOf(copy, ids);
    if (!('level' in run)) {
      throw run.kind === 'missing-node'
        ? new MissingNodeError(run.node)
        : new GraphChangeError(describeCollapse(run, ids));
    }
    const { level, order } = run;
    const inRun = (end: string) => ids.includes(end);
    const wires = takeWires(level, ({ from, to }) => inRun(from) && inRun(to));
    const ins = takeWires(level, ({ to }) => to === order[0]);
    const outs = takeWires(level, ({ from }) => from === order.at(-1));
    const group: GroupNode = {
      type: 'group',
      bypassed: false,
      settings: { name },
      nodes: {},
      wires: Object.fromEntries(wires.map((wire) => [wireId(wire), wire])),
    };
    const inside: Level = group;
    for (const each of order) {
      inside.nodes[each] = level.nodes[each]!;
      delete level.nodes[each];
    }
    level.nodes[id] = group;
    for (const into of ins) {
      addWire(level, { ...into, to: id });
    }
    for (const out of outs) {
      addWire(level, { ...out, from: id });
    }
  });
  return { graph: collapsed, id };
}
