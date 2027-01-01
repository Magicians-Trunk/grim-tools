/** `grim-tools project uncompile`, which goes by the compile graph and the folder that the `.grimspec` keeps. */
import * as path from 'pathe';
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import {
  compiledOutput,
  askedFormat,
  defineInputCommand,
  PROJECT_UNCOMPILE,
  projectUncompileArgs,
  projectAt,
  projectUncompileInput,
  runProjectUncompile,
} from 'scriv-tools/cli';
import type { OrderReader } from 'scriv-tools/cli';
import type { z } from 'zod';
import { languageArgs } from './graph-language-args.ts';
import { isFolder } from './ingest-run.ts';
import { saysLeftOut } from './left-files.ts';
import { graphGroup, onGraph } from './on-graph.ts';
import { besideInput, placeAt, projectArgs } from './opened.ts';
import type { ProjectGiven } from './opened.ts';
import { allowToolsArgs, allowToolsInput, ToolConsent } from './tool-consent.ts';
import { NO_QUESTION, RUNS_TOOLS } from './tool-help.ts';
import { Told, toolRun } from './tool-run.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { keptCompiledFolder } from '../grimspec/feature-files.ts';
import { unkeptLine } from '../left-files/left-words.ts';
import { withoutOld } from '../left-files/order-without-old.ts';
import { endSaving, markSaving } from '../left-files/page-texts.ts';
import { heldBefore, keepUpdated } from '../left-files/updated-files.ts';
import { isWritten, projectState } from '../left-files/written-state.ts';
import { keepState, writtenPlace } from '../left-files/written-record.ts';
import type { WrittenPlace } from '../left-files/written-record.ts';
import { COMPILE_TOOLS, toolsAt } from '../run/own-tools.ts';
import { reasonOf } from '../run/tools.ts';

/** The input of `project uncompile`, whose `--output` the folder that the `.grimspec` keeps stands for. */
const graphUncompileInput = projectUncompileInput.extend({
  ...besideInput,
  ...allowToolsInput,
  output: projectUncompileInput.shape.output.optional(),
});

/**
 * The full path that `project uncompile` compares with: `--output`, else the folder of the compiled
 * files that the `.grimspec` keeps.
 */
async function comparedOutput({
  output,
  project,
  grimspec: beside,
}: ProjectGiven & { output?: string | undefined }): Promise<string> {
  const { scriv, grimspec } = await placeAt({ project, grimspec: beside });
  if (output !== undefined) {
    return await compiledOutput(scriv, output);
  }
  if (grimspec !== undefined) {
    const kept = await keptCompiledFolder(disk, path.join(grimspec, path.basename(scriv)));
    if (kept !== undefined) {
      return path.resolve(grimspec, kept);
    }
  }
  throw new UsageError(
    'grim-tools project uncompile needs the compiled file or folder, and nothing names it. Give it with --output, or choose the folder in the Write the files box of the Compile tab in GrimSpec.',
    ['output'],
  );
}

/** The folder of the compiled files, which a compile to one file has its file in. */
async function folderOf(compared: string): Promise<string> {
  const full = path.resolve(compared);
  return (await isFolder(full)) ? full : path.dirname(full);
}

/**
 * Keeps the files that an uncompile takes in whole, once the project is saved. `unkept` takes what
 * stopped the write of the record, since the project has the changes by then.
 */
const takesInto =
  (record: WrittenPlace, unkept: (failed: unknown) => void): NonNullable<OrderReader['takesIn']> =>
  async (files, records) => {
    const held = await heldBefore(await projectAt(record.scriv), files);
    const cameIn = files.map(({ file, bytes }) => [file, { ...held.get(file)!, bytes }] as const);
    const wasWritten = await isWritten(record);
    async function keep() {
      await keepUpdated(record, new Map(cameIn), records);
      if (wasWritten === true) {
        await keepState(record, await projectState(record));
      }
    }
    await markSaving(record, [...records.keys()]);
    return () => keep().catch(unkept);
  };

/** What of a dry run is not known without the tools that it leaves out. */
const UNKNOWN =
  'So the command does not know what these tools change in the compiled files. A change that it shows can be their work, and not an edit.';

/**
 * Runs `project uncompile` in the order of the graph. The files it compares with are those that the
 * whole compile writes, with the tools of the graph.
 */
async function runUncompile(args: z.infer<typeof graphUncompileInput>): Promise<ExitCode> {
  const comparedWith = await comparedOutput(args);
  const { scriv, grimspec } = await placeAt({ project: args.project, grimspec: args.grimspec });
  const group = args.group ?? (await graphGroup(scriv, grimspec));
  const told = new Told();
  let isKept = true;
  function unkept(failed: unknown): void {
    isKept = false;
    told.warn(unkeptLine(reasonOf(failed)));
  }
  const run = toolRun(askedFormat(args), new ToolConsent(args, told.warn), told);
  const leavesOut = (graph: CompileGraph) =>
    told.leftOut('--dry-run', toolsAt(graph, COMPILE_TOOLS), UNKNOWN);
  const tools = args['dry-run'] === true ? { comparedWith, leavesOut } : { comparedWith, run };
  let recorded: WrittenPlace | undefined;
  try {
    const line = { ...args, output: comparedWith, group };
    const record =
      grimspec === undefined
        ? undefined
        : await writtenPlace({ scriv, grimspec }, await folderOf(comparedWith), disk);
    recorded = record;
    const uncompile: typeof runProjectUncompile = (given, order) =>
      runProjectUncompile(
        given,
        record === undefined
          ? order
          : {
              ...withoutOld(order, record, saysLeftOut(told)),
              // The command marks the record right before its save, so the record is no part of what it read.
              files: order.files,
              takesIn: takesInto(record, unkept),
            },
      );
    const exit = told.exitOf(await onGraph(line, uncompile, tools));
    return isKept || exit !== EXIT.done ? exit : EXIT.failed;
  } catch (error) {
    if (recorded !== undefined) {
      await endSaving(recorded).catch(unkept);
    }
    throw error;
  } finally {
    await run.end();
  }
}

/** The command, whose `--output` is needed only where the `.grimspec` keeps no folder. */
export const uncompileCommand = defineInputCommand({
  name: 'grim-tools project uncompile',
  meta: { description: `${PROJECT_UNCOMPILE} ${RUNS_TOOLS}` },
  args: {
    ...projectUncompileArgs,
    ...allowToolsArgs,
    'no-input': {
      ...projectUncompileArgs['no-input'],
      description: `${projectUncompileArgs['no-input'].description} ${NO_QUESTION}`,
    },
    ...languageArgs,
    ...projectArgs,
    output: {
      ...projectUncompileArgs.output,
      required: false,
      description: `${projectUncompileArgs.output.description} The default is the folder that the Write the files box of the compile graph keeps.`,
    },
    'fitting-style': {
      ...projectUncompileArgs['fitting-style'],
      description:
        "For this run, whether text that a style fits, which writes no text of its own, comes back in that style, such as a list item in the project's list style. The default is the fittingStyle setting of the Ingest stage of the compile graph, which is yes where the graph does not turn it off.",
    },
  },
  input: graphUncompileInput,
  run: (_context, args) => runUncompile(args),
});
