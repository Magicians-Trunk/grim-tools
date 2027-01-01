/**
 * The path that a chain of pre-process or post nodes takes through the compile graph, as each
 * node's tool ends. It starts at the nodes that no wire comes to, and goes on from each node
 * that ran along each wire that `carriesOn` gives for its tool's exit code. A runner keeps each
 * node's run, by the node's ID.
 */
import { carriesOn } from '../graph/branches.ts';
import type { GraphNode, Level, Wire } from '../graph/compile-graph.ts';
import { isGroup } from '../graph/compile-graph.ts';
import type { TakerNodeType } from '../graph/check-post-inputs.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { wiredOrder } from '../graph/levels.ts';
import type { StepOutput, StepScriptOutput } from 'scriv-tools';

/** A node of a chain of these types, by its ID, with its type and its settings. */
export type ChainNode<Types extends TakerNodeType = TakerNodeType> = {
  [Type in Types]: {
    /** The node's ID. */
    id: string;
    /** The node's type: a pre-process node, a post node or a Make Project node. */
    type: Type;
    /** The node's settings, as its type has them. */
    settings: NodeSettings<Type>;
  };
}[Types];

/** The run of a node of a chain, as its runner gives it: how the node ended, and what it made. */
export interface ScriptRun {
  /** The exit code that the node's tool ended with. */
  exitCode: number;
  /** The node's output artifact, when it has one. A tool that fails can make none. */
  artifact?: StepOutput;
}

/**
 * What a runner keeps of each tool that has run, by its node's ID: the run of a pre-process or post
 * node, or the output of a script that stands in for a step, as `readScriptOutput` checks it.
 */
export type Runs = ReadonlyMap<string, StepScriptOutput | ScriptRun> | undefined;

/** Where the chain's path through nodes of these types has got to, in one graph or group. */
export interface ChainPath<Types extends TakerNodeType> {
  /** The nodes on the path that wait to run, in the graph's order. */
  waiting: ChainNode<Types>[];
  /** The nodes on the path that ran, and from which no wire carries the chain on. */
  ends: string[];
}

/** What the path through a level gives: its own path, the nodes it reached, and whether it leaves. */
export interface LevelPath<Types extends TakerNodeType> extends ChainPath<Types> {
  /**
   * The IDs of the level's nodes that the path reaches. Where a wire takes it to the end of its
   * stage, the ID of the stage too.
   */
  reached: Set<string>;
  /** Whether the path leaves the level at one of its last nodes, those that no wire leaves. */
  leaves: boolean;
}

/**
 * The run of a node, when the runs hold one with an exit code: a pre-process or post node's, not
 * a step script's output.
 *
 * @param runs - The runs of the nodes so far.
 * @param id - The node's ID.
 */
export function runOf(runs: Runs, id: string): ScriptRun | undefined {
  const given = runs?.get(id);
  return given !== undefined && 'exitCode' in given ? given : undefined;
}

/** Whether a reached node carries the chain on along a wire. */
type Carries = (wire: Pick<Wire, 'on'>) => boolean;

/** A node that carries the chain on along each wire with no branch. */
const plain: Carries = (wire) => wire.on === undefined;

/** A node that carries the chain on along no wire. */
const stops: Carries = () => false;

/** What the walk of a level reads: the types of node it follows, and the runs so far. */
interface Walk<Types extends TakerNodeType> {
  types: readonly Types[];
  runs: Runs;
}

/** Whether the walk follows how a node's run ends. */
const follows = <Types extends TakerNodeType>(
  { types }: Walk<Types>,
  node: { id: string; type: string },
): node is ChainNode<Types> => types.some((type) => type === node.type);

/** A node of the graph as a chain gives it, by its ID, with no switch. */
function chainNode(id: string, node: GraphNode) {
  const { bypassed: _, ...held } = node;
  return { id, ...held };
}

/**
 * Which wires a reached node carries the chain on along: a node of the walk's types by how its tool
 * ended, a group by whether the path leaves it, and any other node, or one turned off, along each
 * wire with no branch. A node of the walk's types that has not run waits, and a group adds its own
 * path.
 */
function carriesFrom<Types extends TakerNodeType>(
  id: string,
  node: GraphNode,
  walk: Walk<Types>,
  path: ChainPath<Types>,
): Carries {
  if (node.bypassed) {
    return plain;
  }
  if (isGroup(node)) {
    const inner = levelPath(node, walk.types, walk.runs, true);
    path.waiting.push(...inner.waiting);
    path.ends.push(...inner.ends);
    return inner.leaves ? plain : stops;
  }
  const step = chainNode(id, node);
  if (!follows(walk, step)) {
    return plain;
  }
  const { stopOnFailure } = step.settings;
  const run = runOf(walk.runs, id);
  if (run === undefined) {
    path.waiting.push(step);
    return stops;
  }
  const carries: Carries = (wire) => carriesOn(wire, run.exitCode, stopOnFailure);
  return carries;
}

/**
 * The chain's path through a level, from the nodes that no wire comes to. It goes along each wire
 * that a reached node carries it on along. Inside a group, one of its last nodes, which no wire
 * leaves, carries the path out of the group as a wire with no branch would. A reached step that
 * carries the path on nowhere ends it, unless it waits to run or is a group, whose own nodes do.
 *
 * @param level - The graph, or a group in it.
 * @param types - The types of node whose runs the path follows. Every other node
 *   carries the path on along each wire with no branch.
 * @param runs - The runs of the nodes so far.
 * @param inGroup - Whether the level is a group, which the path can leave.
 */
export function levelPath<Types extends TakerNodeType>(
  level: Level,
  types: readonly Types[],
  runs: Runs,
  inGroup = false,
): LevelPath<Types> {
  const path: LevelPath<Types> = { waiting: [], ends: [], reached: new Set(), leaves: false };
  const carried = new Set<Wire>();
  const wires = Object.values(level.wires);
  for (const id of wiredOrder(level)) {
    const into = wires.filter((wire) => wire.to === id);
    if (into.length > 0 && !into.some((wire) => carried.has(wire))) {
      continue;
    }
    path.reached.add(id);
    const node = level.nodes[id]!;
    const waits = path.waiting.length;
    const carries = carriesFrom(id, node, { types, runs }, path);
    const out = wires.filter((wire) => wire.from === id).filter(carries);
    out.forEach((wire) => {
      carried.add(wire);
      path.reached.add(wire.to);
    });
    const leaves = inGroup && wires.every((wire) => wire.from !== id) && carries({});
    path.leaves ||= leaves;
    const waited = path.waiting.length > waits;
    if (out.length === 0 && !leaves && !waited && !isGroup(node)) {
      path.ends.push(id);
    }
  }
  return path;
}
