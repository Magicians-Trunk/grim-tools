/**
 * How a chain of pre-process or post nodes carries on after a node's tool ends: which wires from
 * the node lead on, by the tool's exit code, the wire's branch and the node's "Stop the chain on a
 * failure".
 */
import type { Wire } from './compile-graph.ts';

/** The exit code of a tool that succeeds. */
export const SUCCESS_EXIT_CODE = 0;

/**
 * Whether a wire from a pre-process or post node carries the chain on, once the node's tool ends.
 * A wire with a branch does so when the tool ends that way: `success` for exit code 0, `failure`
 * for any other, or the one exit code it names. A wire with no branch does so after a success,
 * and after a failure when the node's "Stop the chain on a failure" is off.
 *
 * @param wire - The wire from the node.
 * @param exitCode - The exit code that the node's tool ended with.
 * @param stopOnFailure - The node's "Stop the chain on a failure".
 * @returns Whether the node at the wire's other end runs next.
 */
export function carriesOn(
  { on }: Pick<Wire, 'on'>,
  exitCode: number,
  stopOnFailure: boolean,
): boolean {
  const succeeded = exitCode === SUCCESS_EXIT_CODE;
  if (on === undefined) {
    return succeeded || !stopOnFailure;
  }
  if (on === 'success') {
    return succeeded;
  }
  return on === 'failure' ? !succeeded : on === exitCode;
}
