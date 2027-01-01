/** The input of a script in a step's place, which its runner gives it on stdin as JSON. */
import type { CompileState, StepInput } from 'scriv-tools';
import { stateDocument, STEP_STATE_VERSION } from 'scriv-tools';
import type { PlannedStep } from './planned-steps.ts';

/**
 * A step's input, as a script in its place reads it on stdin.
 *
 * @param step - The step.
 * @param before - The state after the step before it.
 * @returns The input.
 */
export function stepInput({ id, type, sectionType }: PlannedStep, before: CompileState): StepInput {
  return {
    version: STEP_STATE_VERSION,
    project: before.model.project.dir,
    step: { id, type, ...(sectionType === undefined ? {} : { sectionType }) },
    state: stateDocument(before),
  };
}
