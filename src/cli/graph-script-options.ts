/**
 * The options of `graph script`, read into the script that stands in for a step: its tool, its
 * arguments, its folder, its environment and its shell.
 */
import * as path from 'node:path';
import type { ArgsDef } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { listed } from '@magicians/command-line/input';
import type { StepScript } from '../graph/step-script.ts';
import { z } from 'zod';
import { postSettings } from '../graph/post-settings.ts';
import {
  pathInput,
  repeatedInput,
  repeatedOption,
  TOOL_ARGUMENTS,
  toolArgumentsInput,
} from 'scriv-tools/cli';
import { yesNoInto } from './yes-no.ts';
import { environmentOf } from './graph-post-options.ts';

/** The arguments of `graph script` besides the project, the graph's file and the writing options. */
export const scriptArgs = {
  node: { type: 'positional', description: 'The ID of the step.', required: true },
  tool: {
    type: 'positional',
    description:
      "The script that stands in for the step. The node keeps its full path. Give its arguments after --. The script reads the step's input as JSON on stdin, and prints the step's output as JSON on stdout. Leave it out with --undo.",
    required: false,
  },
  undo: { type: 'boolean', description: 'Take the script out, so the step runs as it is.' },
  folder: {
    type: 'string',
    valueHint: 'folder',
    description: 'The folder that the script runs in. The node keeps its full path.',
  },
  env: repeatedOption({
    type: 'string',
    valueHint: 'NAME=VALUE',
    description: 'An environment variable for the script. Give it once for each variable.',
  }),
  shell: {
    type: 'string',
    valueHint: 'yes|no',
    description:
      'Run the script through /bin/sh -c: yes or no. The default is no. With yes, the script and its arguments make one command line, so pipes and redirects work. The command stops on a placeholder in quotes of your own. On Windows, a node with yes does not run.',
  },
} as const satisfies ArgsDef;

/** The input of the arguments in {@link scriptArgs}. */
export const scriptInput = {
  node: z.string(),
  tool: pathInput.optional(),
  undo: z.boolean().default(false),
  folder: pathInput.optional(),
  env: repeatedInput,
  shell: yesNoInto(postSettings.shape.shell),
  ...toolArgumentsInput,
};

/** The input of `graph script` that says what script stands in for the step. */
type ScriptInput = z.infer<z.ZodObject<typeof scriptInput>>;

/** Refuses a script with `--undo`, which takes the script out. */
export function refuseScriptWithUndo(
  input: ScriptInput,
  context: z.core.$RefinementCtx<ScriptInput>,
): void {
  if (input.undo && input.tool !== undefined) {
    context.addIssue({ code: 'custom', path: ['tool'], message: 'it does not go with --undo' });
  }
}

/** Stops on arguments after `--` with `--undo`, which takes the script out and keeps none. */
function refuseArgumentsOnUndo(given: readonly string[]): void {
  if (given.length > 0) {
    throw new UsageError(
      `--undo takes no arguments after --, since it takes the script out. Leave out ${listed(given, 'conjunction')}.`,
      ['undo'],
    );
  }
}

/**
 * The script that `graph script` puts in the step's place, or none with `--undo`.
 *
 * @param input - The command's input.
 * @returns The script, or none to take the script out.
 * @throws UsageError When the command line gives neither a script nor `--undo`, or arguments after
 *   `--` with `--undo`. The schema refuses a script with `--undo`.
 */
export function scriptOf(input: ScriptInput): StepScript | undefined {
  const { tool, undo, folder, shell, env, [TOOL_ARGUMENTS]: toolArguments } = input;
  if (undo) {
    refuseArgumentsOnUndo(toolArguments);
    return undefined;
  }
  if (tool === undefined) {
    throw new UsageError('Give the script that stands in for the step, or --undo.', ['tool']);
  }
  return {
    tool: path.resolve(tool),
    arguments: toolArguments,
    ...(folder === undefined ? {} : { folder: path.resolve(folder) }),
    environment: environmentOf(env),
    shell,
  };
}
