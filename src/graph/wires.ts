/** The wires of a compile graph, by the IDs that name both of their ends. */
import type { Wire } from './compile-graph.ts';
import type { FixedWire } from './node-type.ts';

/** The ID of a wire, from the IDs of its ends. */
export const wireId = ({ from, to }: Wire): string => `${from}->${to}`;

/** Wires with no branch between pairs of nodes, each by its ID. */
export const wiresBetween = (pairs: readonly FixedWire[]): Record<string, Wire> =>
  Object.fromEntries(pairs.map(([from, to]) => [wireId({ from, to }), { from, to }]));
