/**
 * The changes people make most to a compile graph: bypass a step, put a script in a step's place, and
 * set a wire's branch, with what each change of its nodes and wires shares.
 * Each change gives a changed copy of the graph, with its order flag set to match the order of its
 * steps.
 */
import { SUCCESS_EXIT_CODE } from './branches.ts';
import { lastNodes } from './chain-ends.ts';
import { checkGraph, describeProblem, inScrivenerOrder } from './check-graph.ts';
import { branchSchema, HIGHEST_EXIT_CODE } from './compile-graph.ts';
import type { Branch, CompileGraph, GraphNode, Level, Wire } from './compile-graph.ts';
import { GraphChangeError, MissingNodeError, MissingWireError } from './graph-change-errors.ts';
import { BEFORE_COMPILE, everyNode, filledIn, heldAt, levelsOf } from './levels.ts';
import type { Held, AFTER_COMPILE } from './levels.ts';
import { postSettings, TIME_LIMIT_MAX } from './post-settings.ts';
import { nodeType } from './stage-catalog.ts';
import type { LeftFilesChoice } from './settings-stage.ts';
import type { StepScript } from './step-script.ts';
import { wireId } from './wires.ts';

/**
 * Where to put a node: after one node of its frame or group, or before one. The ID of a stage of a
 * person's own steps stands for the end of that stage, before Check the round trip in After ingest.
 */
export type Place =
  | {
      /** The ID of the node that the node goes after. */
      after: string;
    }
  | {
      /** The ID of the node that the node goes before. */
      before: string;
    };

/**
 * Where a node goes after a step that runs a tool: in its chain, or on one of the ways on from it.
 */
export interface BranchPlace {
  /** The ID of the node that the node goes after, or branches from. */
  after: string;
  /** How that node's tool ends for this one to run. With none, it goes into the chain. */
  on?: Branch;
}

/** The start of a new chain in After Compile. */
export interface ChainStart {
  /** The ID of the stage. */
  starts: typeof AFTER_COMPILE;
}

/** The node with this ID, and the frame or group that holds it, or stops. */
export function nodeIn(graph: CompileGraph, id: string): Held {
  const held = heldAt(graph, id);
  if (held === undefined) {
    throw new MissingNodeError(id);
  }
  return held;
}

/** Gives a copy of the graph, changed, with its order flag set to match its steps. */
export function changed(graph: CompileGraph, change: (copy: CompileGraph) => void): CompileGraph {
  const copy = structuredClone(graph);
  change(copy);
  return { ...copy, ownOrder: !inScrivenerOrder(copy) };
}

/**
 * Gives a changed copy of the graph, as {@link changed} does, or stops where the change leaves a fault
 * that the graph did not have.
 *
 * @throws {@link GraphChangeError} When the change leaves a new fault, with what is wrong.
 */
export function changedSoundly(
  graph: CompileGraph,
  change: (copy: CompileGraph) => void,
): CompileGraph {
  const had = new Set(checkGraph(graph).map((fault) => JSON.stringify(fault)));
  const made = changed(graph, change);
  const fault = checkGraph(made).find((each) => !had.has(JSON.stringify(each)));
  if (fault !== undefined) {
    throw new GraphChangeError((nameOf) => describeProblem(fault, nameOf));
  }
  return made;
}

/** Adds a wire to the level, unless it joins a node to itself or the level has it already. */
export function addWire(level: Level, wire: Wire): void {
  const id = wireId(wire);
  if (wire.from !== wire.to && !(id in level.wires)) {
    level.wires[id] = wire;
  }
}

/** The wires of the level for which `which` holds, which it takes out of the level. */
export function takeWires(level: Level, which: (wire: Wire) => boolean): Wire[] {
  const taken = Object.entries(level.wires).filter(([, wire]) => which(wire));
  for (const [id] of taken) {
    delete level.wires[id];
  }
  return taken.map(([, wire]) => wire);
}

/** Whether a wire carries the chain on as a success does: with no branch, or on success. */
const onSuccess = ({ on }: Pick<Wire, 'on'>) =>
  on === undefined || on === 'success' || on === SUCCESS_EXIT_CODE;

/** What a follower on a failure or on an exit code waits for, as a sentence says it. */
const endsSo = (on: Branch | undefined) =>
  on === 'failure' ? 'fails' : `ends with exit code ${on}`;

/** Stops where a node that follows another on a failure would start a chain, and so always run. */
function refuseAlwaysRun({ wires }: Level, id: string, outs: readonly Wire[]): void {
  const lost = outs.find(
    (out) =>
      !onSuccess(out) && !Object.values(wires).some(({ from, to }) => to === out.to && from !== id),
  );
  if (lost !== undefined) {
    throw new GraphChangeError(
      (nameOf) =>
        `"${nameOf(lost.to)}" runs only when "${nameOf(id)}" ${endsSo(lost.on)}, and no step comes before "${nameOf(id)}". Without "${nameOf(id)}", it would always run. Move or remove "${nameOf(lost.to)}" first.`,
    );
  }
}

/**
 * Takes a node out of its chain: each node after it then follows each node before it. One that
 * followed on a failure or on an exit code keeps that branch, and any other takes the branch of the
 * wire to the node that goes. A branch never leads to the end of a stage. So the node before leads
 * on there with no branch, where it led to the node that goes after a success. Any other way there goes.
 *
 * @throws {@link GraphChangeError} When a node after it would then always run, or would follow one
 *   step on two ways.
 * @returns The new wires, from each node before it to each node after it.
 */
export function detach(level: Level, id: string): Wire[] {
  const ins = Object.values(level.wires).filter(({ to }) => to === id);
  const outs = Object.values(level.wires).filter(({ from }) => from === id);
  if (ins.length === 0) {
    refuseAlwaysRun(level, id, outs);
  }
  const joins = outs
    .flatMap((out) =>
      ins.map(({ from, on: into }): Wire => {
        const toEnd = !(out.to in level.nodes) && onSuccess({ on: into });
        const on = toEnd ? undefined : onSuccess(out) ? into : out.on;
        return { from, to: out.to, ...(on === undefined ? {} : { on }) };
      }),
    )
    .filter(({ to, on }) => on === undefined || to in level.nodes);
  for (const join of joins) {
    const there = level.wires[wireId(join)];
    if (there !== undefined && there.on !== join.on) {
      throw new GraphChangeError(
        (nameOf) =>
          `"${nameOf(join.to)}" follows "${nameOf(join.from)}" on another way already, and one wire joins two steps. Move or remove "${nameOf(join.to)}" first.`,
      );
    }
  }
  takeWires(level, ({ from, to }) => from === id || to === id);
  joins.forEach((join) => addWire(level, join));
  return joins;
}

/** The ID of the group that has this level as its own, or none for a frame. */
const groupOf = (graph: CompileGraph, level: Level): string | undefined =>
  everyNode(graph).find(([, node]) => node === level && node.type === 'group')?.[0];

/** The wires that a node leads on along. The last node of a group leads on as the group does. */
export function wiresFrom(graph: CompileGraph, id: string): Wire[] {
  const { level } = nodeIn(graph, id);
  const outs = Object.values(level.wires).filter(({ from }) => from === id);
  const group = groupOf(graph, level);
  return outs.length > 0 || group === undefined ? outs : wiresFrom(graph, group);
}

/** What a node follows once the node before it goes, or no longer follows. */
export interface Followed {
  /** The ID of the node, or of Before Compile for the compile itself. */
  to: string;
  /** The ID of the node that it follows then. None where it starts a chain. */
  from?: string;
  /** How that node's tool ends for it to run. None where it follows in the chain. */
  on?: Branch;
  /** Set where it no longer follows on that way, which only the node that goes led along. */
  gone?: true;
}

/**
 * Each way that can go with a node: one that the node led along after a failure or an exit code of the
 * node before it, to the end of its stage or out of its group, where no branch leads. The step may
 * still lead there by another path (see: `withWaysLost`).
 */
export function waysLost(graph: CompileGraph, id: string): Followed[] {
  const { level } = nodeIn(graph, id);
  const ins = Object.values(level.wires).filter((wire) => wire.to === id && !onSuccess(wire));
  const ends = wiresFrom(graph, id).filter(({ to }) => !(to in level.nodes));
  return ends.flatMap(({ to }) =>
    ins.map(({ from, on }): Followed => ({ from, to, on: on!, gone: true })),
  );
}

/**
 * Takes a node out of its level. What came after it follows the node before it, as {@link detach}
 * joins them. A group goes with its last node, since a chain stops at a group that holds none.
 *
 * @returns What each node after it follows then, and each way that goes with it.
 */
export function takeOut(graph: CompileGraph, id: string): Followed[] {
  const { level } = nodeIn(graph, id);
  const after = Object.values(level.wires).filter(({ from }) => from === id);
  const lost = waysLost(graph, id);
  const joins = detach(level, id);
  delete level.nodes[id];
  const group = groupOf(graph, level);
  if (group !== undefined && Object.keys(level.nodes).length === 0) {
    return takeOut(graph, group);
  }
  const led = new Set(Object.values(level.wires).map(({ to }) => to));
  const first = after.filter(({ to }) => !led.has(to));
  return [...joins, ...first.map(({ to }) => ({ to })), ...lost];
}

/**
 * Puts a node into the chain of its level at `place`. After a node, it takes that node's wires
 * with no branch, and its branches stay. Before a node, it takes each wire to that node, with its
 * branch. Before the end of Before Compile, where no wire leads there, it goes after the last nodes.
 */
function attach(level: Level, id: string, place: Place): void {
  if ('after' in place) {
    const outs = takeWires(level, (wire) => wire.from === place.after && wire.on === undefined);
    for (const out of outs) {
      addWire(level, { from: id, to: out.to });
    }
    addWire(level, { from: place.after, to: id });
    return;
  }
  const ins = takeWires(level, (wire) => wire.to === place.before);
  const lost = ins.length === 0 && place.before === BEFORE_COMPILE;
  const into = lost ? lastNodes(level, id).map((from) => ({ from, to: id })) : ins;
  for (const wire of into) {
    addWire(level, { ...wire, to: id });
  }
  addWire(level, { from: id, to: place.before });
}

/** Whether a place is on a way on from a step, and not in its chain. */
export const isWayOn = (place: Place | BranchPlace): place is Required<BranchPlace> =>
  'on' in place && place.on !== undefined;

/**
 * Puts a node into its level at a place: into the chain, or on a way on from a step. In Before
 * Compile, a node on a way on then leads on to the end of the stage.
 */
export function putAt(
  graph: CompileGraph,
  level: Level,
  id: string,
  place: Place | BranchPlace,
): void {
  if (!isWayOn(place)) {
    attach(level, id, place);
    return;
  }
  addWire(level, { from: place.after, to: id, on: place.on });
  if (level === graph.nodes[BEFORE_COMPILE]) {
    addWire(level, { from: id, to: BEFORE_COMPILE });
  }
}

/** The ID of the node that `place` names. */
export const placeId = (place: Place | ChainStart) =>
  'starts' in place ? place.starts : 'after' in place ? place.after : place.before;

/**
 * The graph with a node's bypass flag set: on turns its step off, and off turns it on again.
 *
 * @throws {@link MissingNodeError} When the graph has no node with the ID.
 */
export function bypassNode(graph: CompileGraph, id: string, bypassed: boolean): CompileGraph {
  return changed(graph, (copy) => {
    nodeIn(copy, id).node.bypassed = bypassed;
  });
}

/**
 * The graph with a script node's time limit set, in minutes, or taken off with none. The limit
 * covers the node's whole run, every run of its tool together.
 *
 * @throws {@link MissingNodeError} When the graph has no node with the ID.
 * @throws {@link GraphChangeError} When the node is no step of a person's own that runs a tool, or when the minutes are no whole number from 1 to `TIME_LIMIT_MAX`.
 */
export function limitNode(
  graph: CompileGraph,
  id: string,
  minutes: number | undefined,
): CompileGraph {
  return changed(graph, (copy) => {
    const { node } = nodeIn(copy, id);
    if (!runsTool(node)) {
      throw new GraphChangeError(
        `"${id}" is a ${node.type} node, so it has no time limit. Only a node that runs a tool has one.`,
      );
    }
    if (!postSettings.shape.timeLimit.safeParse(minutes).success) {
      throw new GraphChangeError(
        `${minutes} minutes is no time limit. A time limit is a whole number of minutes from 1 to ${TIME_LIMIT_MAX}.`,
      );
    }
    if (minutes === undefined) {
      delete node.settings.timeLimit;
      return;
    }
    node.settings.timeLimit = minutes;
  });
}

/** A step of a person's own that runs a tool. */
type OwnStep = Extract<GraphNode, { type: 'pre' | 'post' | 'ingest-script' }>;

/** Whether a node is a step of a person's own that runs a tool. */
export const runsTool = (node: GraphNode): node is OwnStep =>
  node.type === 'pre' || node.type === 'post' || node.type === 'ingest-script';

/** A step's node, which a script can stand in for. */
type StepNode = Extract<GraphNode, { script?: unknown }>;

/** Whether a node is a step of the compile, which a script can stand in for. */
const isStepNode = (node: GraphNode): node is StepNode => nodeType(node.type).step !== undefined;

/** Why no script can stand in for a node, with the step that it is a part of, where it is one. */
function noStep(graph: CompileGraph, id: string, { node, frame }: Held): string {
  const around = frame === undefined ? undefined : heldAt(graph, frame)!.node;
  const step =
    around !== undefined && isStepNode(around) ? ` It is a part of the step "${frame}".` : '';
  return `"${id}" is a ${node.type} node, so no script can stand in for it. A script stands in for a step.${step}`;
}

/**
 * The graph with a script in a step's place, or with none when `script` is undefined, so the step
 * runs as it is.
 *
 * @throws {@link MissingNodeError} When the graph has no node with the ID.
 * @throws {@link GraphChangeError} When the node is no step of the compile, such as a box that is a
 *   part of one, or a step of a person's own.
 */
export function scriptNode(
  graph: CompileGraph,
  id: string,
  script: StepScript | undefined,
): CompileGraph {
  return changed(graph, (copy) => {
    const held = nodeIn(copy, id);
    const { node } = held;
    if (!isStepNode(node)) {
      throw new GraphChangeError(noStep(copy, id, held));
    }
    if (script === undefined) {
      delete node.script;
      return;
    }
    node.script = script;
  });
}

/**
 * The graph with a language of its own for the dates, the times and the number words, or with none,
 * so they follow the computer's.
 */
export const withLanguage = (graph: CompileGraph, language?: string): CompileGraph =>
  changed(graph, (copy) => {
    for (const [, node] of filledIn(copy)) {
      if (node.type === 'placeholders') {
        node.settings = language === undefined ? {} : { language };
      }
    }
  });

/** The graph with this choice for the files that no page writes any more, in its Write the files box. */
export const withLeftFiles = (graph: CompileGraph, leftFiles: LeftFilesChoice): CompileGraph =>
  changed(graph, (copy) => {
    const { write } = copy.nodes.settings.nodes['join-and-write'].nodes;
    write.settings = { ...write.settings, leftFiles };
  });

/**
 * The graph with these settings on the nodes that run a tool, each by its ID: those of a step of a
 * person's own, or of the script in a step's place.
 */
export function withToolSettings(
  graph: CompileGraph,
  tools: readonly { id: string; settings: Partial<StepScript> }[],
): CompileGraph {
  return changed(graph, (copy) => {
    for (const { id, settings } of tools) {
      const { node } = nodeIn(copy, id);
      const own = isStepNode(node) ? node.script : node.settings;
      Object.assign(own!, settings);
    }
  });
}

/**
 * The graph with a wire's branch set: the node at the wire's end runs only when the tool of the
 * node at its start ends that way. With no branch, the wire carries the chain on after a success,
 * and after a failure when that node's "Stop the chain on a failure" is off. Only a wire between two
 * nodes of After Compile, or from one pre-process node to another, takes a branch, as the graph's
 * checks say.
 *
 * @param graph - The compile graph.
 * @param id - The wire's ID, in the graph or a group in it.
 * @param on - How the tool ends for the chain to go on along the wire, or none.
 * @throws {@link GraphChangeError} When the graph has no wire with the ID.
 * @throws {@link GraphChangeError} When the wire cannot take a branch, with the checks' reason, or
 *   when the exit code is not a whole number from 0 to {@link HIGHEST_EXIT_CODE}.
 */
export function branchWire(graph: CompileGraph, id: string, on: Branch | undefined): CompileGraph {
  return changed(graph, (copy) => {
    const level = levelsOf(copy).find(({ wires }) => id in wires);
    if (!level) {
      throw new MissingWireError(id);
    }
    const wire = level.wires[id]!;
    if (on === undefined) {
      delete wire.on;
      return;
    }
    if (!branchSchema.safeParse(on).success) {
      throw new GraphChangeError(
        `${on} is no exit code. An exit code is a whole number from 0 to ${HIGHEST_EXIT_CODE}.`,
      );
    }
    wire.on = on;
    const fault = checkGraph(copy).find(
      (problem) => problem.kind === 'branch-off-chain' && problem.wire === id,
    );
    if (fault) {
      throw new GraphChangeError((nameOf) => describeProblem(fault, nameOf));
    }
  });
}
