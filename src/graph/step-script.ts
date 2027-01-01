/**
 * A script in a step's place: a person's own tool that stands in for one step of the compile. It
 * reads the step's input as JSON on stdin, and prints the step's output as JSON on stdout.
 */
import type { z } from 'zod';
import { postSettings } from './post-settings.ts';

/**
 * The settings of a script in a step's place, as a post node has them: the tool's full path, its
 * arguments, the folder it runs in, its environment variables, and whether it runs through
 * `/bin/sh -c`.
 */
export const stepScriptSettings = postSettings.pick({
  tool: true,
  arguments: true,
  folder: true,
  environment: true,
  shell: true,
});

/** A script in a step's place. */
export interface StepScript extends z.infer<typeof stepScriptSettings> {}
