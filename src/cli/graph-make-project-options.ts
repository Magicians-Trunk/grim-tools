/** The options of `graph add-make-project`, read into the settings of a Make Project node. */
import * as path from 'node:path';
import { UsageError } from '@magicians/command-line/errors';
import type { ArgsDef } from 'citty';
import { pathInput, repeatedInput, repeatedOption, valuesOf } from 'scriv-tools/cli';
import { z } from 'zod';
import { makeProjectSettings, WHEN_THERE } from '../graph/make-project-settings.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import {
  newChainArg,
  newChainInput,
  onArg,
  onInput,
  refuseOnAlone,
  refuseTwoStarts,
} from './graph-add-args.ts';
import type { AddPostInput } from './graph-add-args.ts';
import { yesNoInto } from './yes-no.ts';

/** The arguments of `graph add-make-project` besides the project, the graph's file and the writing options. */
export const makeProjectArgs = {
  made: {
    type: 'positional',
    description:
      'The Scrivener project that the node makes, with .scriv at its end, or with .grimspec for one that keeps the style of the lists and tables. The node keeps its full path.',
    required: true,
  },
  after: {
    type: 'string',
    valueHint: 'node',
    description:
      'The ID of the node that the Make Project node follows. The default is the end of the chain in After Compile, or a first chain there.',
  },
  on: onArg('step'),
  'new-chain': newChainArg('node'),
  input: repeatedOption({
    type: 'string',
    valueHint: 'node',
    description: `The ID of Write, or of a post node that runs before this one, whose Markdown files the project is made from. The default is ${WRITE_NODE}, the ID of Write. Give it once for each node.`,
  }),
  template: {
    type: 'string',
    valueHint: 'file',
    description:
      'The project template that a new project starts from, with .scrivtemplate at its end. The node keeps its full path.',
  },
  'when-there': {
    type: 'string',
    valueHint: WHEN_THERE.join('|'),
    description:
      'What to do when the project is there: take the files into it again, put a new project in its place, or stop. The default is ingest.',
  },
  'stop-on-failure': {
    type: 'string',
    valueHint: 'yes|no',
    description:
      'Stop the chain on a failure: yes or no. The default is yes. After a failure, only the steps on a branch for it run.',
  },
} as const satisfies ArgsDef;

/** The input of the arguments in {@link makeProjectArgs}. */
export const makeProjectInput = {
  made: pathInput,
  after: z.string().optional(),
  on: onInput.optional(),
  'new-chain': newChainInput,
  input: repeatedInput,
  template: pathInput.optional(),
  'when-there': makeProjectSettings.shape.whenThere,
  'stop-on-failure': yesNoInto(makeProjectSettings.shape.stopOnFailure),
};

/** The input of `graph add-make-project`. */
type MakeProjectInput = z.infer<z.ZodObject<typeof makeProjectInput>>;

/** Refuses the options that clash: `--on` with no `--after`, and two places. */
export function refuseMakeProjectClashes<
  Input extends Partial<Pick<AddPostInput, 'after' | 'on' | 'new-chain'>>,
>(input: Input, context: z.core.$RefinementCtx<Input>): void {
  refuseTwoStarts(input, context);
  refuseOnAlone(input, context, 'step');
}

/**
 * A new Make Project node's settings, from the command's input.
 *
 * @throws UsageError When a path is that of no project or no template.
 */
export function makeProjectSettingsOf(input: MakeProjectInput): NodeSettings<'make-project'> {
  const inputs = valuesOf(input.input);
  const parsed = makeProjectSettings.safeParse({
    inputs: (inputs.length > 0 ? inputs : [WRITE_NODE]).map((node) => ({ node })),
    project: path.resolve(input.made),
    ...(input.template === undefined ? {} : { template: path.resolve(input.template) }),
    whenThere: input['when-there'],
    stopOnFailure: input['stop-on-failure'],
  });
  if (!parsed.success) {
    const { message, path: at } = parsed.error.issues[0]!;
    throw new UsageError(message, [at[0] === 'template' ? 'template' : 'made']);
  }
  return parsed.data;
}
