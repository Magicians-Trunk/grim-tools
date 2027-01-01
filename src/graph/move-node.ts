/**
 * The move of a step of the compile graph: along its chain, onto a way on after another step, to a
 * chain of its own, or to the other stage of its tab.
 */
import { endsFrom } from './chain-ends.ts';
import {
  addWire,
  changed,
  changedSoundly,
  detach,
  isWayOn,
  nodeIn,
  placeId,
  putAt,
  takeWires,
  takeOut,
  waysLost,
} from './change-graph.ts';
import { placedAt, refuseAfterRoundTrip, stageEnd } from './stage-places.ts';
import type { BranchPlace, ChainStart, Followed, Place } from './change-graph.ts';
import type { CompileGraph, GraphNode, Level, Wire } from './compile-graph.ts';
import { GraphChangeError } from './graph-change-errors.ts';
import { AFTER_COMPILE, BEFORE_COMPILE, isAroundIngest, ROUND_TRIP } from './levels.ts';
import type { Held } from './levels.ts';
import { nodeType } from './stage-catalog.ts';
import { keepingCompile, withWaysLost } from './way-to-compile.ts';

/** The nodes that the wires lead to from a node, with the node itself. */
function followers({ wires }: Level, id: string): Set<string> {
  const found = new Set([id]);
  for (const each of found) {
    Object.values(wires)
      .filter(({ from }) => from === each)
      .forEach(({ to }) => found.add(to));
  }
  return found;
}

/**
 * Moves a step of After Compile, with the steps after it, to a place in its tree. On a way on from a
 * step, the steps on that way stay beside it. In a chain, the steps that
 * followed the place then follow the end of the chain that moved. Where the place leads on to some of
 * the steps that follow the moved one, the two chains join there, so the chain that moved ends before
 * the join, and no wire leads back.
 */
function moveTree(level: Level, id: string, place: Place | BranchPlace): void {
  const next = placeId(place);
  if (followers(level, id).has(next)) {
    throw new GraphChangeError(
      (nameOf) =>
        `"${nameOf(next)}" comes after "${nameOf(id)}", so it moves with it. Give a step that does not follow "${nameOf(id)}".`,
    );
  }
  if (isWayOn(place)) {
    addWire(level, { from: next, to: id, on: place.on });
    return;
  }
  const joined = followers(level, next);
  const alone = ({ from, to }: Wire) => !joined.has(from) && !joined.has(to);
  const own = Object.entries(level.wires).filter(([, wire]) => alone(wire));
  const [end] = endsFrom({ ...level, wires: Object.fromEntries(own) }, [id]);
  if ('after' in place) {
    const outs = takeWires(level, ({ from, on }) => from === next && on === undefined);
    outs.forEach(({ to }) => addWire(level, { from: end!, to }));
    addWire(level, { from: next, to: id });
    return;
  }
  const ins = takeWires(level, ({ to }) => to === next);
  ins.forEach((into) => addWire(level, { ...into, to: id }));
  addWire(level, { from: end!, to: next });
}

/** The type that a person's own step has in each of the stages of the Compile tab that hold one. */
const OWN_STEPS = { [BEFORE_COMPILE]: 'pre', [AFTER_COMPILE]: 'post' } as const;

/** The type of the steps of a person's own that a frame of the Compile tab holds, or none. */
const ownStepIn = (frame: string | undefined): 'pre' | 'post' | undefined =>
  frame === BEFORE_COMPILE || frame === AFTER_COMPILE ? OWN_STEPS[frame] : undefined;

/** The node as a step of its own has it in another stage of its tab, or none where it can't go there. */
function movedTo(node: GraphNode, frame: string | undefined): GraphNode | undefined {
  if (node.type === 'ingest-script') {
    return isAroundIngest(frame) ? node : undefined;
  }
  const type = ownStepIn(frame);
  return type !== undefined && (node.type === 'pre' || node.type === 'post')
    ? { ...node, type }
    : undefined;
}

/** Moves a step of a person's own to the other stage of its tab, where it goes alone. */
function moveStage(
  graph: CompileGraph,
  id: string,
  node: GraphNode,
  { level: into, frame }: Required<Pick<Held, 'level' | 'frame'>>,
  place: Place | BranchPlace | undefined,
): void {
  const moved = movedTo(node, frame);
  if (moved === undefined) {
    throw new GraphChangeError(
      (nameOf) =>
        `"${nameOf(id)}" does not move to "${nameOf(frame)}". ${
          node.type === 'ingest-script'
            ? "A step around the ingest can't become a step of the compile. It moves only between Before ingest and After ingest."
            : 'Only a step of your own moves to another stage: between Before Compile and After Compile, or between Before ingest and After ingest.'
        }`,
    );
  }
  takeOut(graph, id);
  into.nodes[id] = moved;
  if (place !== undefined) {
    putAt(graph, into, id, place);
  }
}

/**
 * Where a move puts a step in its stage or group, once the end of a stage is read as the step there.
 * None where the step starts a chain.
 */
function movedPlace(
  graph: CompileGraph,
  id: string,
  place: Place | BranchPlace | ChainStart,
): Place | BranchPlace | undefined {
  if ('starts' in place) {
    return undefined;
  }
  const next = placeId(place);
  return placedAt(graph, next).frame === next ? stageEnd(graph, next, id) : place;
}

/** The graph with a step moved, and what the compile follows then. */
export interface MovedNode {
  /** The changed graph. */
  graph: CompileGraph;
  /** Each step that the compile follows in place of the moved one, and each way to it that goes. */
  follows: Followed[];
}

/**
 * Moves a node to `place`, and keeps the way to the compile.
 *
 * @returns Each new way to the compile, and each that goes with the node, as from a step whose failure
 *   led to the compile along the node.
 */
function moveIn(
  copy: CompileGraph,
  id: string,
  place: Place | BranchPlace | ChainStart,
): Followed[] {
  const led = waysLost(copy, id).filter(({ to }) => to === BEFORE_COMPILE);
  const kept = keepingCompile(copy, () => moveTo(copy, id, place));
  return withWaysLost(copy, [...kept, ...led]);
}

/** Moves a node to `place`, or stops where the node or the place can't take the move. */
function moveTo(copy: CompileGraph, id: string, place: Place | BranchPlace | ChainStart): void {
  const { level, frame, node } = nodeIn(copy, id);
  if (frame === undefined || nodeType(frame).stepOrder !== 'move' || id === ROUND_TRIP) {
    throw new GraphChangeError(
      (nameOf) =>
        `"${nameOf(id)}" keeps its place. Only the steps of Fill in and replace and your own steps move.`,
    );
  }
  refuseAfterRoundTrip(place);
  const next = placeId(place);
  if (next === id) {
    throw new GraphChangeError((nameOf) => `"${nameOf(id)}" cannot move next to itself.`);
  }
  const target = placedAt(copy, next);
  if (target.level !== level && target.frame === frame) {
    throw new GraphChangeError(
      (nameOf) => `"${nameOf(id)}" and "${nameOf(next)}" are not in the same frame or group.`,
    );
  }
  if (frame === AFTER_COMPILE && target.level === level) {
    takeWires(level, ({ to }) => to === id);
  }
  const at = movedPlace(copy, id, place);
  if (target.level !== level) {
    moveStage(copy, id, node, { ...target, frame: target.frame ?? next }, at);
  } else if (at !== undefined && frame !== AFTER_COMPILE) {
    detach(level, id);
    putAt(copy, level, id, at);
  } else if (at !== undefined) {
    moveTree(level, id, at);
  }
}

/**
 * The graph with a node moved to `place`. The steps of Fill in and replace move in their chain, and
 * so do those of Before Compile, Before ingest and After ingest: the nodes on each side of the old
 * place join up, as they do where a step is removed. In After Compile, a step moves with the steps
 * after it, into a chain, onto a way on from a step, or to a chain of its own. A step of a person's
 * own also moves alone between Before Compile and After Compile, or between Before ingest and After
 * ingest.
 *
 * @returns The changed graph, and what the compile follows then.
 * @throws {@link MissingNodeError} When the graph has no node with either ID.
 * @throws {@link GraphChangeError} When the node keeps its place, or `place` names the node itself,
 *   a node that moves with it, or a node of another frame or group. Also when the move leaves the
 *   graph with a fault, such as a step that takes the output of one that no longer runs before it.
 */
export function movedNode(
  graph: CompileGraph,
  id: string,
  place: Place | BranchPlace | ChainStart,
): MovedNode {
  let follows: Followed[] = [];
  const moved = changedSoundly(graph, (copy) => (follows = moveIn(copy, id, place)));
  return { graph: moved, follows };
}

/** The graph with a node moved to `place`, as {@link movedNode} moves it. */
export const moveNode = (
  graph: CompileGraph,
  id: string,
  place: Place | BranchPlace | ChainStart,
): CompileGraph => movedNode(graph, id, place).graph;

/**
 * The graph with a node moved to `place`, with any fault that the move leaves. An editor draws it
 * while the person carries the node, and {@link moveNode} makes the move.
 *
 * @throws {@link MissingNodeError} When the graph has no node with either ID.
 * @throws {@link GraphChangeError} When the node or the place can't take the move.
 */
export const drawMove = (
  graph: CompileGraph,
  id: string,
  place: Place | BranchPlace | ChainStart,
): CompileGraph => changed(graph, (copy) => moveIn(copy, id, place));
