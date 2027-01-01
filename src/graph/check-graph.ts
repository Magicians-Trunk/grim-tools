/**
 * Checks of a compile graph: each wire joins two nodes of its own frame, no wire leads back to where
 * it started, each ID names one node, each frame holds its own steps, the steps that keep one order
 * have its wires, the steps of Fill in and replace and of the stages around the ingest make one chain, a wire branches only between two
 * steps of a person's own, each of those takes files that can be there, Before Compile leads on to the
 * compile, no step is bypassed that always runs, and the order flag says whether the steps run in Scrivener's order.
 */
import { describeInputProblem, postInputFaults } from './check-post-inputs.ts';
import type { KnownWrites, PostInputProblem } from './check-post-inputs.ts';
import { isGroup } from './compile-graph.ts';
import type { CompileGraph, GraphNode, Level } from './compile-graph.ts';
import { byId } from './graph-change-errors.ts';
import type { NodeNaming } from './graph-change-errors.ts';
import {
  AFTER_INGEST,
  BEFORE_COMPILE,
  everyNode,
  FILL_IN,
  filledIn,
  isAroundIngest,
  ROUND_TRIP,
} from './levels.ts';
import type { NodeType } from './node-type.ts';
import { describeQuotedPlace, quotedPlaceFaults } from './quoted-places.ts';
import type { QuotedPlaceProblem } from './quoted-places.ts';
import { GRAPH_FRAME, nodeType } from './stage-catalog.ts';
import type { NodeTypeName } from './stage-catalog.ts';
import { wireId } from './wires.ts';

/** A fault the checks found in a graph. */
export type GraphProblem =
  | PostInputProblem
  | QuotedPlaceProblem
  /** A wire whose end names no node of the graph or group that holds the wire. */
  | {
      /** The kind of fault. */
      kind: 'wire-to-nowhere';
      /** The wire's ID. */
      wire: string;
      /** The end of the wire that names no node. */
      end: 'from' | 'to';
      /** The ID that the end names. */
      node: string;
    }
  /** Wires that lead from a node back to it, with the nodes on the way, in order. */
  | {
      /** The kind of fault. */
      kind: 'loop';
      /** The IDs of the nodes on the loop, in order. */
      nodes: string[];
    }
  /** An ID that names more than one node, in the graph and its groups. */
  | {
      /** The kind of fault. */
      kind: 'repeated-id';
      /** The ID that names more than one node. */
      node: string;
    }
  /**
   * A branch on a wire that does not lead from one node of After Compile to another, or from one
   * pre-process node to another.
   */
  | {
      /** The kind of fault. */
      kind: 'branch-off-chain';
      /** The wire's ID. */
      wire: string;
    }
  /** A node in a frame that does not hold it, or in a group there. */
  | {
      /** The kind of fault. */
      kind: 'misplaced-node';
      /** The ID of the node. */
      node: string;
      /** The ID of the frame. */
      frame: string;
    }
  /** A step that a frame always holds, which is not there. */
  | {
      /** The kind of fault. */
      kind: 'missing-step';
      /** The ID of the step. */
      node: string;
      /** The ID of the frame. */
      frame: string;
    }
  /** Wires between steps that keep one order, or have none, which say another. */
  | {
      /** The kind of fault. */
      kind: 'fixed-wires';
      /** The ID of the frame, or none for the stages of the graph. */
      frame?: string;
    }
  /** After ingest does not end with Check the round trip. */
  | {
      /** The kind of fault. */
      kind: 'not-last';
      /** The ID of the box that the stage ends with. */
      node: string;
      /** The ID of the stage. */
      frame: string;
    }
  /**
   * Steps of Fill in and replace, or of a group there, or of a stage around the ingest, whose wires
   * do not make one chain.
   */
  | {
      /** The kind of fault. */
      kind: 'not-one-chain';
      /** The ID of the frame or the group. */
      frame: string;
    }
  /** Before Compile holds nodes, and no wire leads to its end, so the compile never runs. */
  | {
      /** The kind of fault. */
      kind: 'no-way-on';
      /** The IDs of the last nodes, which no wire leaves. */
      nodes: string[];
    }
  /** A node is bypassed whose step always runs. */
  | {
      /** The kind of fault. */
      kind: 'unskippable-bypassed';
      /** The ID of the node. */
      node: string;
    }
  /** The display flag names no node. */
  | {
      /** The kind of fault. */
      kind: 'display-to-nowhere';
      /** The ID that the display flag names. */
      node: string;
    }
  /** The order flag says otherwise than the order of the steps, which calls for `ownOrder`. */
  | {
      /** The kind of fault. */
      kind: 'order-flag';
      /** The value that the order of the steps calls for. */
      ownOrder: boolean;
    };

/** A frame to check, with its ID, or the graph itself, which has none. */
interface Framed {
  id?: string;
  level: Level;
  /** What the catalog says that the frame holds. For a group, what its frame holds. */
  type: Pick<NodeType, 'holds' | 'stepOrder' | 'wires'>;
  /** The ID of the frame that a group is in, or of the frame itself, or a name for the graph. */
  frame: string;
}

/** A frame, and each frame and group in it, the outermost first. */
function framesIn(framed: Framed): Framed[] {
  const inner = Object.entries(framed.level.nodes).flatMap(([id, node]) => {
    if (!isGroup(node)) {
      return [];
    }
    const own = node.type === 'group';
    const type = own ? framed.type : nodeType(node.type);
    return framesIn({ id, level: node, type, frame: own ? framed.frame : id });
  });
  return [framed, ...inner];
}

/** The graph, and each frame and group in it, the outermost first. */
const framesOf = (graph: CompileGraph) =>
  framesIn({ level: graph, type: GRAPH_FRAME, frame: 'the graph' });

/**
 * Each wire of the frame whose end names no node of the frame. In Before Compile, a wire can lead to
 * the stage itself, which is its end.
 */
function wiresToNowhere({ id: frame, level: { nodes, wires } }: Framed): GraphProblem[] {
  const isEnd = (node: string) => node === frame && frame === BEFORE_COMPILE;
  return Object.entries(wires).flatMap(([id, wire]) =>
    (['from', 'to'] as const)
      .filter((end) => !(wire[end] in nodes) && !(end === 'to' && isEnd(wire.to)))
      .map((end) => ({ kind: 'wire-to-nowhere' as const, wire: id, end, node: wire[end] })),
  );
}

/** The wires of a level that join two of its nodes, as each node's next nodes. */
function nextNodes({ nodes, wires }: Level): Map<string, string[]> {
  const next = new Map(Object.keys(nodes).map((id) => [id, [] as string[]]));
  for (const { from, to } of Object.values(wires)) {
    if (from in nodes && to in nodes) {
      next.get(from)!.push(to);
    }
  }
  return next;
}

/** What a search for loops has found so far: the nodes it is done with, and the loops. */
interface LoopSearch {
  next: Map<string, string[]>;
  done: Set<string>;
  loops: GraphProblem[];
}

/** Follows the wires from a node, along `path`, and keeps each loop it comes back around. */
function followWires(id: string, path: string[], search: LoopSearch): void {
  const start = path.indexOf(id);
  if (start >= 0) {
    search.loops.push({ kind: 'loop', nodes: path.slice(start) });
    return;
  }
  if (search.done.has(id)) {
    return;
  }
  for (const to of search.next.get(id)!) {
    followWires(to, [...path, id], search);
  }
  search.done.add(id);
}

/**
 * Each loop in a level, found once: the nodes from where it starts back to there. A loop through a
 * group shows in the level that holds the group.
 */
function loopsIn(level: Level): GraphProblem[] {
  const search: LoopSearch = { next: nextNodes(level), done: new Set(), loops: [] };
  for (const id of search.next.keys()) {
    followWires(id, [], search);
  }
  return search.loops;
}

/** Each ID that names more than one node, in the graph and its groups. */
function repeatedIds(levels: Level[]): GraphProblem[] {
  const ids = levels.flatMap(({ nodes }) => Object.keys(nodes));
  const repeated = new Set(ids.filter((id, index) => ids.indexOf(id) !== index));
  return [...repeated].map((node) => ({ kind: 'repeated-id' as const, node }));
}

/** The kinds of node that branch, by stage: a wire branches only between two nodes of one stage. */
const BRANCHING: readonly (readonly NodeTypeName[])[] = [['pre'], ['post', 'make-project']];

/** Whether a wire from `before` to `after` can branch: both are nodes that branch, of one stage. */
const canBranch = (before: GraphNode, after: GraphNode) =>
  BRANCHING.some((types) => types.includes(before.type) && types.includes(after.type));

/** Each wire of a level that has a branch, and joins no two nodes that branch. */
const branchFaults = ({ nodes, wires }: Level): GraphProblem[] =>
  Object.entries(wires).flatMap(([id, { from, to, on }]) => {
    const [before, after] = [nodes[from], nodes[to]];
    const branches = before !== undefined && after !== undefined && canBranch(before, after);
    return on === undefined || branches ? [] : [{ kind: 'branch-off-chain' as const, wire: id }];
  });

/** Whether a frame, or a group in it, can hold a node. */
function holdsNode({ type }: Framed, id: string, node: GraphNode): boolean {
  return node.type === 'group'
    ? type.stepOrder === 'move'
    : type.holds.includes(node.type) && (nodeType(node.type).repeats || id === node.type);
}

/** Each node of a frame, or of a group in it, that the frame does not hold. */
const misplacedNodes = (framed: Framed): GraphProblem[] =>
  Object.entries(framed.level.nodes)
    .filter(([id, node]) => !holdsNode(framed, id, node))
    .map(([node]) => ({ kind: 'misplaced-node' as const, node, frame: framed.frame }));

/**
 * Each step that a frame whose steps move always holds, and that is not there. A node of another
 * type with the step's ID is not the step. The schema of the graph holds every other frame to its
 * nodes.
 */
function missingSteps({ id: frame, level, type, frame: around }: Framed): GraphProblem[] {
  if (frame !== around || type.stepOrder !== 'move') {
    return [];
  }
  const there = everyNode(level)
    .filter(([id, node]) => id === node.type)
    .map(([id]) => id);
  return type.holds
    .filter((name) => !nodeType(name).repeats && !there.includes(name))
    .map((node) => ({ kind: 'missing-step' as const, node, frame }));
}

/** Whether the wires of a level make one chain of all its nodes. */
function isOneChain({ nodes, wires }: Level): boolean {
  const joins = Object.values(wires);
  const once = (end: 'from' | 'to') => new Set(joins.map((wire) => wire[end])).size;
  const joined = Math.max(Object.keys(nodes).length - 1, 0);
  return [joins.length, once('from'), once('to')].every((count) => count === joined);
}

/** Whether the wires of a level are those that its type gives, and no others. */
function hasWires({ wires }: Level, given: NodeType['wires']): boolean {
  const named = Object.values(wires).map(({ from, to }) => wireId({ from, to }));
  const fixed = given.map(([from, to]) => wireId({ from, to }));
  return named.length === fixed.length && fixed.every((id) => named.includes(id));
}

/** The fault in the wires of a frame, by the order of its steps, or none. */
function orderFaults({ id: frame, level, type, frame: around }: Framed): GraphProblem[] {
  if (type.stepOrder !== 'move') {
    const named = frame === undefined ? {} : { frame };
    return hasWires(level, type.wires) ? [] : [{ kind: 'fixed-wires', ...named }];
  }
  const chains = around === FILL_IN || isAroundIngest(around);
  return chains && !isOneChain(level) ? [{ kind: 'not-one-chain', frame: frame! }] : [];
}

/** The fault of an After ingest whose Check the round trip leads on to another step, or none. */
const roundTripFaults = ({ nodes }: CompileGraph): GraphProblem[] =>
  Object.values(nodes[AFTER_INGEST].wires).some(({ from }) => from === ROUND_TRIP)
    ? [{ kind: 'not-last', node: ROUND_TRIP, frame: AFTER_INGEST }]
    : [];

/** The ID of each node that is bypassed, but which the compile cannot skip. */
export const bypassedUnskippable = (graph: CompileGraph): string[] =>
  everyNode(graph)
    .filter(([, node]) => node.bypassed && !nodeType(node.type).canSkip)
    .map(([id]) => id);

/**
 * The fault of a Before Compile that holds nodes, when no wire leads to its end. The wires never
 * loop, so a wire that leads there makes a path, and with none the compile never runs.
 */
function noWayOn({ nodes }: CompileGraph): GraphProblem[] {
  const stage: Level = nodes[BEFORE_COMPILE];
  const wires = Object.values(stage.wires);
  const last = Object.keys(stage.nodes).filter((id) => wires.every(({ from }) => from !== id));
  const leads = wires.some(({ to }) => to === BEFORE_COMPILE);
  return leads || last.length === 0 ? [] : [{ kind: 'no-way-on', nodes: last }];
}

/**
 * Whether the steps run in Scrivener's order. Only the steps of Fill in and replace move among
 * themselves, so the order is theirs, with each group opened. A bypassed step keeps its place.
 */
export function inScrivenerOrder(graph: CompileGraph): boolean {
  const { holds } = nodeType(FILL_IN);
  const ranks = filledIn(graph).map(([, node]) => holds.indexOf(node.type));
  return ranks.every((rank, at) => at === 0 || rank >= ranks[at - 1]!);
}

/**
 * Every fault in the graph: an empty list when it has none. Given `writes`, the files Write makes,
 * the checks also find a pattern on Write's output that matches none of them.
 */
export function checkGraph(graph: CompileGraph, writes?: KnownWrites): GraphProblem[] {
  const frames = framesOf(graph);
  const levels = frames.map(({ level }) => level);
  const problems = [
    ...frames.flatMap(wiresToNowhere),
    ...levels.flatMap(loopsIn),
    ...repeatedIds(levels),
    ...levels.flatMap(branchFaults),
    ...frames.flatMap(misplacedNodes),
    ...frames.flatMap(missingSteps),
    ...frames.flatMap(orderFaults),
    ...roundTripFaults(graph),
    ...noWayOn(graph),
    ...bypassedUnskippable(graph).map((node) => ({ kind: 'unskippable-bypassed' as const, node })),
    ...postInputFaults(graph, writes),
    ...quotedPlaceFaults(graph),
  ];
  if (!levels.some(({ nodes }) => graph.display in nodes)) {
    problems.push({ kind: 'display-to-nowhere', node: graph.display });
  }
  const ownOrder = !inScrivenerOrder(graph);
  if (graph.ownOrder !== ownOrder) {
    problems.push({ kind: 'order-flag', ownOrder });
  }
  return problems;
}

/**
 * A fault that the checks found, as a sentence that says what is wrong.
 *
 * @param problem - The fault.
 * @param nameOf - The name of a node. With none, the sentence names each by its ID.
 * @returns The sentence.
 */
export function describeProblem(problem: GraphProblem, nameOf: NodeNaming = byId): string {
  switch (problem.kind) {
    case 'input-not-earlier':
    case 'input-makes-nothing':
    case 'pattern-matches-nothing':
    case 'pattern-too-slow':
      return describeInputProblem(problem, nameOf);
    case 'quoted-place':
      return describeQuotedPlace(problem, nameOf);
    case 'wire-to-nowhere':
      return `The wire "${problem.wire}" ${problem.end === 'from' ? 'comes from' : 'goes to'} "${nameOf(problem.node)}", which is no node of its graph or group.`;
    case 'loop':
      return `The wires loop back to "${nameOf(problem.nodes[0]!)}", through ${problem.nodes.map((node) => `"${nameOf(node)}"`).join(', ')}. A chain never loops back on itself.`;
    case 'repeated-id':
      return `The ID "${nameOf(problem.node)}" names more than one node.`;
    case 'misplaced-node':
      return `"${nameOf(problem.node)}" is in "${nameOf(problem.frame)}", which holds no such node. Move it to the stage or the group of steps that holds it.`;
    case 'missing-step':
      return `"${nameOf(problem.frame)}" has no "${nameOf(problem.node)}", which it always holds. Put the step back. To leave its work out, skip it.`;
    case 'fixed-wires':
      return `The wires of ${problem.frame === undefined ? 'the stages' : `"${nameOf(problem.frame)}"`} are not those of the compile. Its steps do not move, so put the wires back as graph show prints them for a new graph.`;
    case 'not-one-chain':
      return `The steps of "${nameOf(problem.frame)}" are not one chain. Each step runs ${isAroundIngest(problem.frame) ? 'after' : 'on the text of'} the step before it, so wire them one after another.`;
    case 'not-last':
      return `"${nameOf(problem.node)}" is not the last step of "${nameOf(problem.frame)}", which ends with it. Put its wires back at the end of the chain.`;
    case 'no-way-on':
      return `No wire leads to the end of Before Compile, so the compile never runs. Add a wire to "${BEFORE_COMPILE}" from ${problem.nodes.map((node) => `"${nameOf(node)}"`).join(' or ')}.`;
    case 'unskippable-bypassed':
      return `"${nameOf(problem.node)}" is skipped, but its step always runs. Turn it on.`;
    case 'display-to-nowhere':
      return `The display flag names "${nameOf(problem.node)}", which is no node.`;
    case 'branch-off-chain':
      return `The wire "${problem.wire}" has a branch, but only a wire between two nodes of After Compile, or from one pre-process node to another, can branch.`;
  }
  return problem.ownOrder
    ? "The steps do not run in Scrivener's order, so ownOrder must be true."
    : "The steps run in Scrivener's order, so ownOrder must be false.";
}
