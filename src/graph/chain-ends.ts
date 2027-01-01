/** The ends of the chains of After Compile. */
import type { CompileGraph, Level } from './compile-graph.ts';
import { AFTER_COMPILE } from './levels.ts';

/**
 * The last nodes of the chains that start at these nodes, as the wires with no branch lead: each
 * node there that no such wire leaves, the nearest first.
 */
export function endsFrom({ wires }: Level, starts: readonly string[]): string[] {
  const seen = new Set(starts);
  const ends: string[] = [];
  for (const id of seen) {
    const next = Object.values(wires).filter(({ from, on }) => from === id && on === undefined);
    if (next.length === 0) {
      ends.push(id);
    }
    next.forEach(({ to }) => seen.add(to));
  }
  return ends;
}

/** The last nodes of each chain of a level, but for a node to leave out, the nearest first. */
export function lastNodes(level: Level, without?: string): string[] {
  const followed = new Set(Object.values(level.wires).map(({ to }) => to));
  const starts = Object.keys(level.nodes).filter((id) => id !== without && !followed.has(id));
  return endsFrom(level, starts);
}

/**
 * The last nodes of the chains of After Compile, as the wires with no branch lead: each node there
 * that no such wire leaves, the nearest first. None when After Compile holds no node.
 *
 * @param graph - The compile graph.
 * @param without - The ID of a node that starts a chain to leave out, if any.
 */
export const chainEnds = (graph: CompileGraph, without?: string): string[] =>
  lastNodes(graph.nodes[AFTER_COMPILE], without);
