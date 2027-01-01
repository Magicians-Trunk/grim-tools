/** The way from a person's own steps to the compile, which no change of a step takes away in silence. */
import { levelPath } from '../compile/chain-path.ts';
import { carriesOn, SUCCESS_EXIT_CODE } from './branches.ts';
import { addWire, nodeIn, runsTool, wiresFrom } from './change-graph.ts';
import type { Followed } from './change-graph.ts';
import type { CompileGraph, Wire } from './compile-graph.ts';
import { GraphChangeError } from './graph-change-errors.ts';
import { BEFORE_COMPILE, everyNode, heldAt } from './levels.ts';

/** An exit code of a failure that no wire names, as a tool's own codes go from 0 up. */
const UNNAMED_FAILURE = -1;

/** Whether a step leads to an end by any path, once its tool ends in the way that a wire names. */
function leadsOn(graph: CompileGraph, { from, to: end, on }: Followed): boolean {
  const { node } = nodeIn(graph, from!);
  const stopOnFailure = runsTool(node) && node.settings.stopOnFailure;
  const code = typeof on === 'number' ? on : UNNAMED_FAILURE;
  const reached = new Set(
    wiresFrom(graph, from!)
      .filter((wire) => carriesOn(wire, code, stopOnFailure))
      .map(({ to }) => to),
  );
  for (const id of reached) {
    if (id === end) {
      return true;
    }
    wiresFrom(graph, id).forEach(({ to }) => reached.add(to));
  }
  return false;
}

/**
 * What the steps of a changed graph follow, with no way that is still there by another path.
 *
 * @param graph - The graph after the change.
 * @param follows - What each step follows, and each way that went with the step that the change took.
 */
export const withWaysLost = (graph: CompileGraph, follows: readonly Followed[]): Followed[] =>
  follows.filter((way) => way.gone !== true || !leadsOn(graph, way));

/** The steps where the path to the compile stops, though every tool works. None where it goes on. */
function stopsOf(graph: CompileGraph): string[] {
  const stage = graph.nodes[BEFORE_COMPILE];
  const runs = new Map(everyNode(stage).map(([id]) => [id, { exitCode: SUCCESS_EXIT_CODE }]));
  const { ends, reached } = levelPath(stage, ['pre'], runs);
  return reached.has(BEFORE_COMPILE) ? [] : ends;
}

/**
 * Makes a change, and has the compile run after it where it ran before with every tool that works.
 * Where the change takes the way to the compile, each step where the path stops then leads on to it.
 *
 * @throws {@link GraphChangeError} When the path stops inside a group, where no wire leads to the
 *   compile, with the steps to move or remove first.
 * @returns The new wires to the compile.
 */
export function keepingCompile(graph: CompileGraph, change: () => void): Wire[] {
  const ran = stopsOf(graph).length === 0;
  change();
  const stops = ran ? stopsOf(graph) : [];
  const stage = graph.nodes[BEFORE_COMPILE];
  const wires = stops
    .filter((id) => id in stage.nodes)
    .map((from): Wire => ({ from, to: BEFORE_COMPILE }));
  wires.forEach((wire) => addWire(stage, wire));
  const [stuck] = stops;
  if (stuck !== undefined && wires.length === 0) {
    const after = Object.values(heldAt(graph, stuck)!.level.wires).filter(
      ({ from }) => from === stuck,
    );
    throw new GraphChangeError((nameOf) => {
      const named = after.map(({ to }) => `"${nameOf(to)}"`).join(', ');
      return `Nothing would lead on to the compile once "${nameOf(stuck)}" works. Move or remove ${named} first.`;
    });
  }
  return wires;
}
