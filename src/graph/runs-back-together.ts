/** How steps run back together, from how each of them does. */
import type { RunsBack } from 'scriv-tools';

/**
 * How a group of steps runs back, from the compiled text to the project: both ways when each of its
 * steps does, one way when none runs back, and otherwise in part.
 *
 * @param steps - How each step runs back.
 * @returns How they run back together.
 */
export function runsBackTogether(steps: readonly RunsBack[]): RunsBack {
  if (steps.every((runsBack) => runsBack === 'both')) {
    return 'both';
  }
  return steps.every((runsBack) => runsBack === 'one-way') ? 'one-way' : 'part';
}
