/**
 * The commands that run the compile of a project, in the order of its compile graph. Each
 * is scriv-tools' own command, given the order and the Ingest stage's settings that the graph keeps.
 */
import { EXIT } from '@magicians/command-line/exit-codes';
import {
  askedFormat,
  defineInputCommand,
  givenReadings,
  ITEM_EXPORT,
  outputWord,
  ITEM_READ,
  itemExportArgs,
  itemExportInput,
  itemReadArgs,
  itemReadInput,
  PROJECT_COMPILE,
  projectCompileArgs,
  projectCompileInput,
  readingArgs,
  readingInput,
  runItemExport,
  runItemRead,
  runProjectCompile,
} from 'scriv-tools/cli';
import type { OrderReader } from 'scriv-tools/cli';
import { languageArgs } from './graph-language-args.ts';
import { orderAt } from './graph-order-reader.ts';
import { graphGroup, onGraph } from './on-graph.ts';
import { CHANGED_FILES, changedFiles, replaceArgs, replaceInput } from './changed-files.ts';
import { afterCompile, LEFT_FILES, leftFilesArgs, leftFilesInput } from './left-files.ts';
import { besideInput, placeAt, projectArgs } from './opened.ts';
import type { ProjectGiven } from './opened.ts';
import { compileSuffix } from './suffix-files.ts';
import { allowToolsArgs, allowToolsInput, ToolConsent } from './tool-consent.ts';
import type { ToolAnswer } from './tool-consent.ts';
import { COMPILE_RUNS_TOOLS, NO_QUESTION } from './tool-help.ts';
import type { TrialOption } from './tool-question.ts';
import { GivenReadings, Told, toolRun } from './tool-run.ts';
import { uncompileCommand } from './uncompile.ts';
import { COMPILE_TOOLS, toolsAt } from '../run/own-tools.ts';
import { ingestCommand } from './item-ingest.ts';

/** What of a trial is not known without the tools that it leaves out. */
const UNKNOWN = {
  '--dry-run':
    'So the list of files does not say what these tools make, change or take away, and a tool before the compile can change which files it writes.',
  '--check':
    'So the check does not know what these tools change. A difference can be their work, and with no difference, the files can still differ from the whole compile.',
} as const;

/** The option that makes `project compile` a trial, if one does. */
function trialOf(args: {
  'dry-run'?: boolean | undefined;
  check?: boolean | undefined;
}): TrialOption | undefined {
  if (args.check === true) {
    return '--check';
  }
  return args['dry-run'] === true ? '--dry-run' : undefined;
}

/**
 * Runs `project compile` in the order of the graph, with its tools, on the compile group that the
 * graph keeps. `--group` wins over it. A trial runs no tool, and names those that it leaves out.
 */
async function runCompile({
  grimspec: beside,
  reading,
  replace,
  ...args
}: Parameters<typeof runProjectCompile>[0] &
  ProjectGiven &
  ToolAnswer &
  Parameters<typeof afterCompile>[1] & { reading: readonly string[]; replace: readonly string[] }) {
  const given = new GivenReadings(givenReadings(reading));
  const place = await placeAt({ project: args.project, grimspec: beside });
  const { scriv, grimspec } = place;
  const group = args.group ?? (await graphGroup(scriv, grimspec));
  const suffix = await compileSuffix(args, place);
  const told = new Told();
  const recorded = grimspec === undefined ? undefined : { scriv, grimspec };
  const changed = await changedFiles(recorded, { ...args, replace }, told);
  const consent = new ToolConsent(args, told.warn);
  const run = toolRun(askedFormat(args), consent, told, given, changed?.left);
  const trial = trialOf(args);
  try {
    const order: OrderReader = {
      ...orderAt(
        scriv,
        grimspec,
        false,
        trial === undefined
          ? { run }
          : {
              leavesOut: (graph) =>
                told.leftOut(trial, toolsAt(graph, COMPILE_TOOLS), UNKNOWN[trial]),
            },
      ),
      ...(recorded && changed
        ? { mayWrite: changed.mayWrite, afterWrite: afterCompile(recorded, args, changed) }
        : {}),
    };
    const line = { ...args, project: scriv, group, 'suffix-files': suffix };
    const exit = told.exitOf(await runProjectCompile(line, order));
    given.unread().forEach(told.warn);
    return changed?.hasStayed() && exit === EXIT.done ? EXIT.failed : exit;
  } catch (failed) {
    await changed?.afterFailure();
    throw failed;
  } finally {
    await run.end();
  }
}

/** The commands on a whole project. */
export const projectCommands = {
  compile: defineInputCommand({
    name: 'grim-tools project compile',
    meta: {
      description: `${PROJECT_COMPILE} ${COMPILE_RUNS_TOOLS} ${CHANGED_FILES} ${LEFT_FILES}`,
    },
    args: {
      ...projectCompileArgs,
      ...languageArgs,
      reading: {
        ...readingArgs.reading,
        description: `${readingArgs.reading.description} The readings go to the files that a Make Project node takes. Without one, such a place stops the node before it changes anything.`,
      },
      ...leftFilesArgs,
      'no-input': {
        ...leftFilesArgs['no-input'],
        description: `${leftFilesArgs['no-input'].description} ${NO_QUESTION}`,
      },
      ...replaceArgs,
      ...allowToolsArgs,
      ...projectArgs,
    },
    input: projectCompileInput.extend({
      ...readingInput,
      ...leftFilesInput,
      ...replaceInput,
      ...allowToolsInput,
      ...besideInput,
    }),
    extraWord: outputWord,
    run: (_context, args) => runCompile(args),
  }),
  uncompile: uncompileCommand,
};

/** The commands on the items of a project. */
export const itemCommands = {
  export: defineInputCommand({
    name: 'grim-tools item export',
    meta: { description: ITEM_EXPORT },
    args: { ...itemExportArgs, ...languageArgs, ...projectArgs },
    input: itemExportInput.extend(besideInput),
    run: (_context, args) => onGraph(args, runItemExport),
  }),
  read: defineInputCommand({
    name: 'grim-tools item read',
    meta: { description: ITEM_READ },
    args: { ...itemReadArgs, ...languageArgs, ...projectArgs },
    input: itemReadInput.extend(besideInput),
    run: (_context, args) => onGraph(args, runItemRead),
  }),
  ingest: ingestCommand,
};
