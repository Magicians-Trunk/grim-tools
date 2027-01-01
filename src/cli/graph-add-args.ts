/**
 * The arguments of `graph add-post`, `graph add-pre` and `graph add-ingest`, which add a node that runs
 * a person's own tool: after the compile, before it, or around the ingest. Also the schemas of their
 * input. A post node and a pre-process node take the same settings.
 */
import type { ArgsDef } from 'citty';
import { z } from 'zod';
import { branchSchema, HIGHEST_EXIT_CODE } from '../graph/compile-graph.ts';
import { POST_RUNS, postSettings } from '../graph/post-settings.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import {
  pathInput,
  repeatedInput,
  repeatedOption,
  toolArgumentsInput,
  wholeNumber,
} from 'scriv-tools/cli';
import { yesNoInto } from './yes-no.ts';

/** What the tool's arguments can hold, for the help of the tool's argument of a `node`. */
const placeholders = (node: string) =>
  `Give its arguments after --. In them, <$inputfile> is a file that the ${node} takes, and goes at the end when they leave it out. With no files to take, an argument that holds it drops out. <$outputname> is the path and name the compile saves to, without its extension. <$outputfolder> is the output folder. <$projectpath> is the full path of the .scriv, or of its copy where the command works on one. <$grimspecfolder> is the full path of the .grimspec, or of a folder with a copy of its scripts folder where the command works on copies.`;

/** The arguments that both commands take, with the same meaning, for how the tool runs. */
const runArgs = {
  folder: {
    type: 'string',
    valueHint: 'folder',
    description: 'The folder that the tool runs in. The node keeps its full path.',
  },
  env: repeatedOption({
    type: 'string',
    valueHint: 'NAME=VALUE',
    description: 'An environment variable for the tool. Give it once for each variable.',
  }),
  shell: {
    type: 'string',
    valueHint: 'yes|no',
    description:
      'Run the tool through /bin/sh -c: yes or no. The default is no. With yes, the tool and its arguments make one command line, so pipes and redirects work, and each placeholder fills in as one quoted word. The command stops on a placeholder in quotes of your own. On Windows, a node with yes does not run.',
  },
} as const satisfies ArgsDef;

/** The arguments that give the files the tool takes and makes, besides `--input`. */
const fileArgs = {
  'input-file': repeatedOption({
    type: 'string',
    valueHint: 'path',
    description:
      'A file that the tool takes, set by hand: a path or a name pattern under the output folder. <$outputname> in it is the path and name the compile saves to, without its extension. Give it once for each file.',
  }),
  pattern: repeatedOption({
    type: 'string',
    valueHint: 'pattern',
    description:
      "After an --input, take only the files of that node's output whose path under the output folder matches this name pattern, such as 'docs/*.md'.",
  }),
  'input-script': repeatedOption({
    type: 'string',
    valueHint: 'script',
    description:
      'A script that prints an output artifact, whose files the tool takes. The node keeps its full path. Give it once for each script.',
  }),
  'output-artifact': {
    type: 'string',
    valueHint: 'file',
    description:
      'The file, under the output folder, that the tool writes its output artifact to. <$outputname> in it is the path and name the compile saves to, without its extension.',
  },
  output: repeatedOption({
    type: 'string',
    valueHint: 'path',
    description:
      'A file that the tool makes, set by hand in place of an output artifact: a path or a name pattern under the output folder. <$outputname> in it is the path and name the compile saves to, without its extension. Give it once for each file.',
  }),
} as const satisfies ArgsDef;

/** `--on`, which puts the new `node` on a branch from the one that `--after` names. */
export const onArg = (node: string) =>
  ({
    type: 'string',
    valueHint: 'success|failure|code',
    description: `Put the ${node} on a branch from the ${node} that --after names. It runs when that tool ends this way: success, failure, or an exit code from 0 to ${HIGHEST_EXIT_CODE}.`,
  }) as const satisfies ArgsDef[string];

/** `--new-chain`, which starts a chain of After Compile with the `node`. */
export const newChainArg = (node: string) =>
  ({
    type: 'boolean',
    description: `Start a new chain in After Compile with the ${node}, beside the chains that are there.`,
  }) as const satisfies ArgsDef[string];

/** What the help says of the options whose meaning differs between the two commands. */
interface NodeHelp {
  /** What `--run-for` says. */
  runFor: string;
  /** What `--stop-on-failure` says. */
  stopOnFailure: string;
  /** What `--input` says. */
  input: string;
}

/**
 * The arguments that give how the tool runs and the files it takes and makes, in the order the
 * help lists them, with the help of the options whose meaning differs.
 */
const nodeArgs = ({ runFor, stopOnFailure, input }: NodeHelp) =>
  ({
    ...runArgs,
    'run-for': { type: 'string', valueHint: POST_RUNS.join('|'), description: runFor },
    'stop-on-failure': { type: 'string', valueHint: 'yes|no', description: stopOnFailure },
    'input-file': fileArgs['input-file'],
    input: repeatedOption({ type: 'string', valueHint: 'node', description: input }),
    pattern: fileArgs.pattern,
    'input-script': fileArgs['input-script'],
    'output-artifact': fileArgs['output-artifact'],
    output: fileArgs.output,
  }) as const satisfies ArgsDef;

/** The arguments of `graph add-post` besides the project, the graph's file and the writing options. */
export const addPostArgs = {
  tool: {
    type: 'positional',
    description: `The tool that the post node runs. The node keeps its full path. ${placeholders('post node')}`,
    required: true,
  },
  after: {
    type: 'string',
    valueHint: 'node',
    description:
      'The ID of the node that the post node follows. The default is the end of the chain in After Compile, or a first chain there.',
  },
  on: onArg('post node'),
  'new-chain': newChainArg('post node'),
  ...nodeArgs({
    runFor:
      'For a compile that writes several files: run the tool once for each file, or once with every file as an argument of its own. The default is each-file.',
    stopOnFailure:
      'Stop the chain on a failure: yes or no. The default is yes. After a failure, only the post nodes on a branch for it run.',
    input: `The ID of Write, or of a node of After Compile that runs before this one, whose output files the tool takes. Write's ID is ${WRITE_NODE}. Give it once for each node.`,
  }),
} as const satisfies ArgsDef;

/** The arguments of `graph add-pre` besides the project, the graph's file and the writing options. */
export const addPreArgs = {
  tool: {
    type: 'positional',
    description: `The tool that the pre-process node runs before the compile. The tool can change the project. The node keeps its full path. ${placeholders('pre-process node')}`,
    required: true,
  },
  before: {
    type: 'string',
    valueHint: 'node',
    description:
      'The ID of a pre-process node that the node goes before. The default is before-compile, the end of that stage.',
  },
  after: {
    type: 'string',
    valueHint: 'node',
    description: 'The ID of a pre-process node that the node goes after.',
  },
  on: onArg('pre-process node'),
  ...nodeArgs({
    runFor:
      'For a node that takes several files: run the tool once for each file, or once with every file as an argument of its own. The default is each-file.',
    stopOnFailure:
      'Stop the chain on a failure: yes or no. The default is yes. After a failure, only the pre-process nodes on a branch for it run. With none, the compile does not run.',
    input:
      'The ID of a pre-process node that runs before this one, whose output files the tool takes. Give it once for each node.',
  }),
} as const satisfies ArgsDef;

/** The arguments of `graph add-ingest` besides the project, the graph's file and the writing options. */
export const addIngestArgs = {
  tool: {
    type: 'positional',
    description:
      'The tool that the step runs before or after the ingest. The tool can change the project and the folder. The step keeps its full path. Give its arguments after --. In them, <$outputfolder> is the folder that the ingest reads. <$projectpath> is the full path of the .scriv. <$grimspecfolder> is the full path of the .grimspec.',
    required: true,
  },
  before: {
    type: 'string',
    valueHint: 'node',
    description:
      'The ID of a step of Before ingest or After ingest that the new one goes before. A stage stands for the end of it, by its ID: before-ingest, the default, or after-ingest, whose end is before Check the round trip.',
  },
  after: {
    type: 'string',
    valueHint: 'node',
    description: 'The ID of a step of Before ingest or After ingest that the new one goes after.',
  },
  ...runArgs,
  'stop-on-failure': {
    type: 'string',
    valueHint: 'yes|no',
    description:
      'Stop on a failure: yes or no. The default is yes. A step that stops before the ingest takes nothing in.',
  },
} as const satisfies ArgsDef;

/**
 * How `--on` says the tool ends: success, failure, or an exit code, which the command line writes
 * in decimal digits. Anything else stops.
 */
function branchOfWord(given: string, context: z.core.$RefinementCtx<string>) {
  const branch = branchSchema.safeParse(wholeNumber(given) ?? given);
  if (branch.success) {
    return branch.data;
  }
  context.addIssue({
    code: 'custom',
    message: `it takes success, failure, or an exit code from 0 to ${HIGHEST_EXIT_CODE}`,
  });
  return z.NEVER;
}

/** The input of `--on`. See {@link branchOfWord}. */
export const onInput = z.string().transform(branchOfWord);

/** The input of the arguments that every step of a person's own takes: its tool, and how it runs. */
const toolInput = {
  tool: pathInput,
  after: z.string().optional(),
  folder: pathInput.optional(),
  env: repeatedInput,
  shell: yesNoInto(postSettings.shape.shell),
  'stop-on-failure': yesNoInto(postSettings.shape.stopOnFailure),
  ...toolArgumentsInput,
};

/**
 * The input of the arguments that both commands take. The options that can repeat hold each of their
 * values, with its place, and the tool's arguments are the words after `--`.
 */
const nodeInput = {
  ...toolInput,
  on: onInput.optional(),
  'run-for': postSettings.shape.runFor,
  'input-file': repeatedInput,
  input: repeatedInput,
  pattern: repeatedInput,
  'input-script': repeatedInput,
  'output-artifact': z.string().optional(),
  output: repeatedInput,
};

/** The input of `--new-chain`. */
export const newChainInput = z.boolean().default(false);

/** The input of the arguments in {@link addPostArgs}. */
export const addPostInput = { ...nodeInput, 'new-chain': newChainInput };

/** The input of the arguments in {@link addPreArgs}. */
export const addPreInput = { ...nodeInput, before: z.string().optional() };

/** The input of the arguments in {@link addIngestArgs}. */
export const addIngestInput = { ...toolInput, before: z.string().optional() };

/** The input of `graph add-ingest`. */
export type AddIngestInput = z.infer<z.ZodObject<typeof addIngestInput>>;

/** The input of the options that `graph add-post` and `graph add-pre` both take. */
export type AddNodeInput = z.infer<z.ZodObject<typeof nodeInput>>;

/** The input of `graph add-post`. */
export type AddPostInput = z.infer<z.ZodObject<typeof addPostInput>>;

/** The input of `graph add-pre`. */
export type AddPreInput = z.infer<z.ZodObject<typeof addPreInput>>;

/** A refinement's context, for the options of either command. */
type NodeContext = z.core.$RefinementCtx<AddPreInput>;

/** Refuses `--on` with no `--after` to branch from. `node` names what `--after` gives. */
export function refuseOnAlone<Input extends Partial<Pick<AddNodeInput, 'after' | 'on'>>>(
  { after, on }: Input,
  context: z.core.$RefinementCtx<Input>,
  node: string,
): void {
  if (on !== undefined && after === undefined) {
    context.addIssue({
      code: 'custom',
      path: ['on'],
      message: `it needs --after, with the ${node} to branch from`,
    });
  }
}

/** Refuses `--new-chain` with `--after`, which name two places. */
export function refuseTwoStarts<Input extends Partial<Pick<AddPostInput, 'after' | 'new-chain'>>>(
  input: Input,
  context: z.core.$RefinementCtx<Input>,
): void {
  if (input['new-chain'] === true && input.after !== undefined) {
    context.addIssue({
      code: 'custom',
      path: ['new-chain'],
      message: 'give --after or --new-chain, not both',
    });
  }
}

/**
 * Refuses what both commands refuse together: `--on` with no `--after` to branch from, and both
 * kinds of output. `node` names the kind of node, as the error says it.
 */
function refuseNodeClashes(input: Partial<AddPreInput>, context: NodeContext, node: string): void {
  refuseOnAlone(input, context, node);
  if (
    input['output-artifact'] !== undefined &&
    input.output !== undefined &&
    input.output.length > 0
  ) {
    context.addIssue({
      code: 'custom',
      path: ['output'],
      message: 'give --output-artifact or --output, not both',
    });
  }
}

/** Refuses the options of `graph add-post` that clash. See {@link refuseNodeClashes}. */
export function refusePostClashes(
  input: Partial<AddPreInput & AddPostInput>,
  context: z.core.$RefinementCtx<AddPreInput & AddPostInput>,
): void {
  refuseTwoStarts(input, context);
  refuseNodeClashes(input, context, 'post node');
}

/** Refuses `--before` with `--after`, which name two places. */
export function refuseBeforeAndAfter<Input extends Partial<Pick<AddPreInput, 'before' | 'after'>>>(
  input: Input,
  context: z.core.$RefinementCtx<Input>,
): void {
  if (input.before !== undefined && input.after !== undefined) {
    context.addIssue({
      code: 'custom',
      path: ['after'],
      message: 'give --before or --after, not both',
    });
  }
}

/** Refuses the options of `graph add-pre` that clash: those of both commands, and both places. */
export function refusePreClashes(input: Partial<AddPreInput>, context: NodeContext): void {
  refuseBeforeAndAfter(input, context);
  refuseNodeClashes(input, context, 'pre-process node');
}
