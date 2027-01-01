/** Where a place of the compile graph is, and where a stage of a person's own steps ends. */
import { chainEnds } from './chain-ends.ts';
import type { CompileGraph } from './compile-graph.ts';
import { GraphChangeError } from './graph-change-errors.ts';
import {
  AFTER_COMPILE,
  AFTER_INGEST,
  BEFORE_COMPILE,
  BEFORE_INGEST,
  ROUND_TRIP,
  wiredOrder,
} from './levels.ts';
import type { Held } from './levels.ts';
import { nodeIn } from './change-graph.ts';
import type { ChainStart, Place } from './change-graph.ts';

/** Stops on a place after Check the round trip, which After ingest ends with. */
export function refuseAfterRoundTrip(place: Place | ChainStart): void {
  if ('after' in place && place.after === ROUND_TRIP) {
    throw new GraphChangeError(
      `After ingest ends with "${ROUND_TRIP}", so no step goes after it. Give the step that it goes before.`,
    );
  }
}

/**
 * The end of a stage of a person's own steps, for a step that goes there: before the end of Before
 * Compile, before Check the round trip, or after the last step of another stage. None where the
 * stage holds no other step.
 */
export function stageEnd(graph: CompileGraph, stage: string, moving?: string): Place | undefined {
  if (stage === BEFORE_COMPILE) {
    return { before: BEFORE_COMPILE };
  }
  if (stage === AFTER_INGEST) {
    return { before: ROUND_TRIP };
  }
  if (stage === BEFORE_INGEST) {
    const last = wiredOrder(graph.nodes[BEFORE_INGEST]).findLast((id) => id !== moving);
    return last === undefined ? undefined : { after: last };
  }
  const ends = chainEnds(graph, moving);
  if (ends.length > 1) {
    throw new GraphChangeError(
      (nameOf) =>
        `After Compile ends at more than one step: ${ends.map((end) => `"${nameOf(end)}"`).join(', ')}. Name the step to go after.`,
    );
  }
  return ends[0] === undefined ? undefined : { after: ends[0] };
}

/** Where a place is: the frame or group that holds its node, or the stage whose end it is. */
export function placedAt(graph: CompileGraph, next: string): Pick<Held, 'level' | 'frame'> {
  if (
    next === BEFORE_COMPILE ||
    next === AFTER_COMPILE ||
    next === BEFORE_INGEST ||
    next === AFTER_INGEST
  ) {
    return { level: graph.nodes[next], frame: next };
  }
  return nodeIn(graph, next);
}
