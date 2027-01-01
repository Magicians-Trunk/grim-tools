/**
 * The compile graph with a new pre-process node or post node, which runs a person's own tool, or a new
 * Make Project node.
 */
import * as path from 'pathe';
import { changed, placeId, putAt } from './change-graph.ts';
import { placedAt, refuseAfterRoundTrip, stageEnd } from './stage-places.ts';
import type { BranchPlace, Place } from './change-graph.ts';
import type { TakerNodeType } from './check-post-inputs.ts';
import type { CompileGraph, GraphNode } from './compile-graph.ts';
import { GraphChangeError } from './graph-change-errors.ts';
import {
  AFTER_COMPILE,
  BEFORE_COMPILE,
  BEFORE_INGEST,
  everyNode,
  isAroundIngest,
} from './levels.ts';
import type { NodeSettings } from './stage-catalog.ts';

/** An ID that no node of the graph has: `base`, or `base` with the first free number after it. */
export function freeId(graph: CompileGraph, base: string): string {
  const taken = new Set(everyNode(graph).map(([id]) => id));
  let id = base;
  for (let number = 2; taken.has(id); number += 1) {
    id = `${base}-${number}`;
  }
  return id;
}

/** The ID a script node takes when its tool's path names no file, such as `/`. */
const SCRIPT_IDS = { pre: 'pre', post: 'post', ingest: 'ingest-script' } as const;

/** The graph with a new node, and the node's ID. */
export interface AddedNode {
  /** The changed graph. */
  graph: CompileGraph;
  /** The new node's ID. */
  id: string;
}

/**
 * The graph with a new node, on, at `place`. Its ID is `name`, with a number after it when another
 * node has that ID. With a branch, it hangs off the node that `place` names. In
 * Before Compile, the branch then leads on to the end of the stage.
 * Otherwise it goes into that node's chain. With no place, it starts a chain of its own.
 */
function addNode(
  graph: CompileGraph,
  name: string,
  node: Extract<GraphNode, { type: TakerNodeType }>,
  place: Place | BranchPlace | undefined,
): AddedNode {
  const id = freeId(graph, name);
  const added = changed(graph, (copy) => {
    const { level } = placedAt(copy, place === undefined ? AFTER_COMPILE : placeId(place));
    level.nodes[id] = node;
    if (place === undefined) {
      return;
    }
    putAt(copy, level, id, place);
  });
  return { graph: added, id };
}

/**
 * The graph with a new post node, on, which runs the tool its settings give. Its ID is the tool's
 * file name, with a number after it when another node has that ID. With no branch, it goes into
 * the chain after the node that `place` names. With a branch, it hangs off that post node, and
 * runs when its tool ends that way. With no place, it starts a chain of its own in After Compile.
 *
 * @throws MissingNodeError When the graph has no node with the ID that `place` gives.
 * @returns The changed graph, and the new node's ID.
 */
export function addPostNode(
  graph: CompileGraph,
  settings: NodeSettings<'post'>,
  place?: BranchPlace,
): AddedNode {
  const name = path.basename(settings.tool) || SCRIPT_IDS.post;
  return addNode(graph, name, { type: 'post', bypassed: false, settings }, place);
}

/**
 * The graph with a new Make Project node, on, which makes a Scrivener project by its settings. Its ID
 * is `make-project`, with a number after it when another node has that ID. It takes its place as a
 * new post node does.
 *
 * @param graph - The compile graph.
 * @param settings - The node's settings.
 * @param place - The node of After Compile that the new node goes after, or branches from. With none,
 *   it starts a chain of its own there.
 * @throws MissingNodeError When the graph has no node with the ID that `place` gives.
 * @returns The changed graph, and the new node's ID.
 */
export function addMakeProjectNode(
  graph: CompileGraph,
  settings: NodeSettings<'make-project'>,
  place?: BranchPlace,
): AddedNode {
  const type = 'make-project';
  return addNode(graph, type, { type, bypassed: false, settings }, place);
}

/**
 * The graph with a new pre-process node, on, which runs the tool its settings give before the
 * compile. Its ID is the tool's file name, with a number after it when another node has that ID.
 * With no branch, it goes into the chain at `place`: before or after a pre-process node, or at the
 * end of Before Compile, which is the default. With a branch, it hangs off that pre-process node,
 * runs when its tool ends that way, and leads on to the end of Before Compile.
 *
 * @throws MissingNodeError When the graph has no node with the ID that `place` gives.
 * @returns The changed graph, and the new node's ID.
 */
export function addPreNode(
  graph: CompileGraph,
  settings: NodeSettings<'pre'>,
  place: Place | BranchPlace = { before: BEFORE_COMPILE },
): AddedNode {
  const name = path.basename(settings.tool) || SCRIPT_IDS.pre;
  return addNode(graph, name, { type: 'pre', bypassed: false, settings }, place);
}

/**
 * The graph with a new step of a person's own around the ingest, on, which runs the tool its settings
 * give. Its ID is the tool's file name, with a number after it when another node has that ID.
 *
 * @param graph - The compile graph.
 * @param settings - The step's settings.
 * @param place - The step of Before ingest or After ingest that the new one goes before or after, or
 *   the stage whose end it goes to. The end of Before ingest without it.
 * @throws MissingNodeError When the graph has no node with the ID that `place` gives.
 * @throws GraphChangeError When `place` is in no such stage, or after Check the round trip.
 * @returns The changed graph, and the new node's ID.
 */
export function addIngestNode(
  graph: CompileGraph,
  settings: NodeSettings<'ingest-script'>,
  place: Place = { before: BEFORE_INGEST },
): AddedNode {
  const id = freeId(graph, path.basename(settings.tool) || SCRIPT_IDS.ingest);
  const next = placeId(place);
  refuseAfterRoundTrip(place);
  const added = changed(graph, (copy) => {
    const { level, frame } = placedAt(copy, next);
    if (!isAroundIngest(frame)) {
      throw new GraphChangeError(
        (nameOf) =>
          `"${nameOf(next)}" is in no stage that holds a step of your own around the ingest: Before ingest or After ingest.`,
      );
    }
    const at = frame === next ? stageEnd(copy, next) : place;
    level.nodes[id] = { type: 'ingest-script', bypassed: false, settings };
    if (at !== undefined) {
      putAt(copy, level, id, at);
    }
  });
  return { graph: added, id };
}
