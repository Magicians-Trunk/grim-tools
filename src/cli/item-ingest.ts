/**
 * `grim-tools item ingest`: scriv-tools' own command, in the order of the compile graph and by the rules of
 * its Ingest stage, with the steps around it and Check the round trip.
 */
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import { flatten, outsideTrash, shownTitle, targetFileField } from 'scriv-tools';
import type { Project, UpdatedFile } from 'scriv-tools';
import {
  askedFormat,
  checkItemIngest,
  defineInputCommand,
  ITEM_INGEST,
  itemIngestArgs,
  itemIngestInput,
  markdownStyleOf,
  placeInKept,
  projectAt,
  runItemIngest,
} from 'scriv-tools/cli';
import type { OrderReader, TextsIn } from 'scriv-tools/cli';
import * as path from 'pathe';
import type { z } from 'zod';
import { orderAt } from './graph-order-reader.ts';
import { allowIngest, ingestFolder, ingestWithSteps, stepsAfter } from './ingest-run.ts';
import { onGraph } from './on-graph.ts';
import { saysLeftOut } from './left-files.ts';
import { besideInput, placeAt, projectArgs } from './opened.ts';
import type { ProjectGiven } from './opened.ts';
import { differencesIn, notSaved, readFromMemory, savedThough } from './round-trip.ts';
import { StyleTaking } from './style-taking.ts';
import { allowToolsArgs, allowToolsInput, ToolConsent } from './tool-consent.ts';
import type { ToolAnswer } from './tool-consent.ts';
import { ASKS_FIRST, NO_QUESTION } from './tool-help.ts';
import { Told, toolRun } from './tool-run.ts';
import { ingestFolderOf } from '../compile/kept-order.ts';
import { roundTripTime } from '../compile/round-trip.ts';
import { readGrimSpecGraph } from '../graph/grimspec-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { ingestSettingsIn } from '../graph/ingest-settings.ts';
import { inGrimSpec } from '../grimspec/grimspec-project.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import { ingestRecord } from '../left-files/came-in.ts';
import type { IngestRecord } from '../left-files/came-in.ts';
import { withoutOld } from '../left-files/order-without-old.ts';
import { unkeptLine } from '../left-files/left-words.ts';
import { lastTexts } from '../left-files/page-texts.ts';
import { writtenPlace } from '../left-files/written-record.ts';
import type { WrittenPlace } from '../left-files/written-record.ts';
import { BEFORE_POSTS, COMPILE_TOOLS, toolsAt, TYPES } from '../run/own-tools.ts';
import type { OwnToolType } from '../run/own-tools.ts';
import { reasonOf } from '../run/tools.ts';
import { checkOnCopies } from '../run/whole-compile.ts';

/** What of a dry run is not known without the tools that it leaves out. */
const UNKNOWN =
  'So the command does not know what these tools change in the project and in the files. A change that it prints can be their work, and the ingest can make a change that it does not print.';

/** What the help of `item ingest` says of the stages around it. */
const RUNS_STEPS =
  'It runs the steps of Before ingest first, on the project and the folder, and the steps of After ingest once the project is saved. ' +
  'Then Check the round trip compiles the project again, and shows on stderr each file that differs. ' +
  'Where one differs, the command exits with 6, and the ingest stays saved. ' +
  'With its setting stopBeforeSave, Check the round trip compiles before the save, and a file that differs stops the save. ' +
  ASKS_FIRST +
  'With --dry-run, the command runs none of them, and names each tool that it left out. With --quiet, it does not compile again after the save.';

/** What `item ingest` says where neither its command line nor the graph names where new documents go. */
const NO_DESTINATION =
  'grim-tools item ingest needs the item that new documents go under, and nothing names it. Give its selector before PATH, or keep the item in the Make the documents box of the compile graph.';

/** How a person gives `item ingest` another item for its new documents. */
const OTHER_DESTINATION = 'Give a selector before PATH, or keep another item in the box.';

/**
 * The selector of the item that the Make the documents box of the graph keeps, for an ingest whose
 * command line gives none. It stops where the box keeps no item, or one that the project does not
 * have or keeps in the Trash.
 */
async function keptDestination({ scriv, grimspec }: ProjectPlace): Promise<string[]> {
  const graph = await readGrimSpecGraph({ grimspec, files: { promises: disk } });
  const id = graph && ingestSettingsIn(graph)?.destination;
  if (id === undefined) {
    throw new UsageError(NO_DESTINATION, ['selector']);
  }
  const project = await projectAt(scriv);
  const item = flatten(project.binder).find((each) => each.id === id);
  if (item === undefined) {
    throw new UsageError(
      `The Make the documents box of the compile graph keeps the item ID ${id}, which the project does not have. ${OTHER_DESTINATION}`,
      [],
    );
  }
  if (!outsideTrash(project).includes(item)) {
    throw new UsageError(
      `The Make the documents box of the compile graph keeps "${await shownTitle(project, item)}" (${id}), which is in the Trash. The ingest finds no item in the Trash, so each run would put the files in again. ${OTHER_DESTINATION}`,
      [],
    );
  }
  return [`id:${id}`];
}

/** The input of `grim-tools item ingest`, whose selector the Make the documents box can give. */
const itemIngestOnGraph = itemIngestInput.extend({
  ...besideInput,
  ...allowToolsInput,
  selector: itemIngestInput.shape.selector.optional(),
});

/** The input of an ingest whose new documents have a place. */
type IngestLine = z.infer<typeof itemIngestInput> & ProjectGiven & ToolAnswer;

/**
 * When Check the round trip compiles the project again: before the save, or after it, which `--quiet`
 * turns off.
 */
function roundTripOf(
  { quiet }: Pick<IngestLine, 'quiet'>,
  graph: CompileGraph,
): { beforeSave: boolean; afterSave: boolean } {
  const time = roundTripTime(graph);
  return {
    beforeSave: time === 'before-save',
    afterSave: time === 'after-save' && quiet !== true,
  };
}

/** Says what does not run after an ingest that left out a change. */
function sayLeftOut(graph: CompileGraph, roundTrip: boolean): void {
  const left = [
    ...(stepsAfter(graph) ? ['the steps of After ingest'] : []),
    ...(roundTrip ? ['Check the round trip'] : []),
  ];
  if (left.length > 0) {
    process.stderr.write(`The ingest left out a change, so ${left.join(' and ')} did not run.\n`);
  }
}

/**
 * Checks what an ingest names, and the graph that it compiles by, before any step or tool runs.
 *
 * @param args - The command's input.
 * @param place - The project, and the `.grimspec` that keeps the graph.
 * @param folder - The folder that the ingest reads.
 * @param graph - The compile graph.
 * @returns When the tools of the compile that the whole ingest needs run: none where it needs no compile.
 */
async function checkIngest(
  args: IngestLine,
  { scriv, grimspec }: ProjectPlace,
  folder: string,
  graph: CompileGraph,
): Promise<readonly OwnToolType[]> {
  const model = await checkItemIngest({ ...args, project: scriv }, orderAt(scriv, grimspec, true));
  const { beforeSave, afterSave } = roundTripOf(args, graph);
  const settings = ingestSettingsIn(graph);
  const field = args.field ?? settings?.field ?? targetFileField(model.project);
  const checks = (beforeSave || afterSave) && field !== undefined;
  const again = checks && !args['dry-run'];
  if (settings !== undefined || again) {
    const given = { model: inGrimSpec(model, grimspec), output: folder, fileSystem: disk };
    await checkOnCopies(given, again);
  }
  if (checks) {
    return COMPILE_TOOLS;
  }
  return settings === undefined ? [] : BEFORE_POSTS;
}

/** Runs an ingest, and keeps in the record the files that came in. */
async function recordedBy(
  record: IngestRecord,
  ingest: () => Promise<ExitCode>,
): Promise<ExitCode> {
  try {
    const done = await ingest();
    await record.keep();
    return done;
  } catch (error) {
    await record.stopped();
    throw error;
  }
}

/** Runs `item ingest` for a `.grimspec` that keeps no graph. */
async function ingestedAlone(
  given: Parameters<typeof runItemIngest>[0],
  place: WrittenPlace,
  record: IngestRecord,
): Promise<ExitCode> {
  const beforeSave: OrderReader['beforeSave'] = (_, files, updated, texts) =>
    record.take(files, updated, texts);
  const last = () => lastTexts(place);
  return await recordedBy(record, () =>
    onGraph(given, (line, order) => runItemIngest(line, { ...order, beforeSave, lastTexts: last })),
  );
}

/** Asks before the tools of an ingest run. A dry run runs none, and names those that it leaves out. */
async function allowOrLeaveOut(
  steps: Parameters<typeof allowIngest>[0],
  types: readonly OwnToolType[],
  told: Told,
): Promise<void> {
  if (steps.dryRun) {
    const left = toolsAt(steps.graph, [...TYPES.ingest, ...types]);
    told.leftOut('--dry-run', left, UNKNOWN);
  } else {
    await allowIngest(steps, types);
  }
}

/** Says which files differ from the compile of the saved project, and gives the exit code for them. */
function exitOfRoundTrip(differences: readonly string[]): ExitCode {
  if (differences.length === 0) {
    return EXIT.done;
  }
  process.stderr.write(savedThough(differences));
  return EXIT.difference;
}

/**
 * Runs `item ingest` in the order of the graph. Where the command line gives no selector, new
 * documents go under the item that the Make the documents box keeps.
 *
 * @param unkept - Takes what stopped the write of the record of the files that came in. The project has
 *   them by then, so the steps of After ingest and the check go on.
 */
async function ingested(
  { selector, ...asked }: z.infer<typeof itemIngestOnGraph>,
  told: Told,
  unkept: (failed: unknown) => void,
): Promise<ExitCode> {
  const place = await placeAt(asked);
  const { scriv, grimspec } = place;
  const graph = await readGrimSpecGraph({ grimspec, files: { promises: disk } });
  const from = ingestFolderOf(graph, grimspec);
  const args = { ...asked, path: await placeInKept(disk, path.resolve(asked.path), from) };
  const given = { ...args, selector: selector ?? (await keptDestination(place)) };
  const folder = await ingestFolder(args.path, from);
  if (grimspec === undefined) {
    return await onGraph(given, runItemIngest);
  }
  const record = await writtenPlace({ scriv, grimspec }, folder, disk);
  // With no field, and no settings of the Ingest stage, no item keeps the path of a file.
  const keepsPaths = args.field !== undefined || (graph && ingestSettingsIn(graph)) !== undefined;
  const dryRun = args['dry-run'] === true;
  const kept = ingestRecord(record, { isKept: !dryRun, keepsPaths }, unkept);
  if (graph === undefined) {
    return await ingestedAlone(given, record, kept);
  }
  const consent = new ToolConsent(args, told.warn);
  const steps = { graph, scriv, grimspec, folder, dryRun, consent };
  await allowOrLeaveOut(steps, await checkIngest(given, place, folder, graph), told);
  const { beforeSave, afterSave } = roundTripOf(args, graph);
  const paths = args.field === undefined ? ingestSettingsIn(graph) : { field: args.field };
  const compared = { folder, isWhole: args.path === folder, paths };
  /** The files that came in, and the text of each that took text of the project. */
  let read = { cameIn: [] as readonly string[], withOwn: new Map() as TextsIn['kept'] };
  const taking = new StyleTaking(place, markdownStyleOf(args));
  async function ingest(refuseStopped: () => void): Promise<ExitCode> {
    const run = toolRun(askedFormat(args), consent, told);
    async function checkSave(
      project: Project,
      files: readonly string[],
      updated: readonly UpdatedFile[],
      texts: TextsIn,
    ): Promise<void> {
      refuseStopped();
      read = { cameIn: files, withOwn: texts.kept };
      await kept.take(files, updated, texts);
      if (beforeSave) {
        const differences = await differencesIn(
          { project: await readFromMemory(project), ...read, markdownStyle: taking.style },
          args,
          place,
          compared,
          { told, consent },
        );
        if (differences.length > 0) {
          throw notSaved(differences);
        }
        refuseStopped();
      }
    }
    const takes = { ...(await taking.takes()), beforeSave: checkSave };
    const inOrder: typeof runItemIngest = (line, order) =>
      runItemIngest(line, {
        ...withoutOld(order, record, saysLeftOut(told)),
        // The command marks the record itself, so the record is no part of what it read.
        files: order.files,
        ...takes,
      });
    try {
      return await recordedBy(kept, async () => {
        const tools = dryRun ? { leavesOut: () => {} } : { run, ingestedFrom: folder };
        const done = await onGraph(given, inOrder, tools);
        if (!dryRun && read.cameIn.length > 0) {
          await taking.keep();
        }
        return done;
      });
    } finally {
      await run.end();
    }
  }
  const exit = await ingestWithSteps(steps, ingest);
  if (exit !== EXIT.done && !dryRun) {
    sayLeftOut(graph, afterSave);
  }
  if (dryRun || exit !== EXIT.done || !afterSave) {
    return exit;
  }
  const came = { project: await projectAt(scriv), ...read, markdownStyle: taking.style };
  return exitOfRoundTrip(await differencesIn(came, args, place, compared, { told, consent }, true));
}

/** Runs `item ingest`, which fails as a check does where a tool on copies changed a real file. */
async function runIngest(args: z.infer<typeof itemIngestOnGraph>): Promise<ExitCode> {
  const told = new Told();
  let isKept = true;
  function unkept(failed: unknown): void {
    isKept = false;
    told.warn(unkeptLine(reasonOf(failed)));
  }
  const exit = told.exitOf(await ingested(args, told, unkept));
  return isKept || exit !== EXIT.done ? exit : EXIT.failed;
}

/** What the help of `item ingest` says of the rules of the Ingest stage. */
const BY_RULES =
  "When the Ingest stage of the project's compile graph keeps settings, the files come in by its rules. " +
  'Each section of a new file becomes an item, with the path of the file in its path field, and the command renames nothing. ' +
  'A file that the project compiles updates its items. A file that moved since the last git commit updates them too, and they take its new path. ' +
  'The command asks about one that also has other text. The command names each change that cannot map back to an item, and then fails. ' +
  'It also names each file that the folder does not hold, and text of an item that the compile leaves out. These are no failure. ' +
  'Where a file needs a raw markup style that the compile format does not have, the command adds one to the format.';

/** The command `item ingest`. */
export const ingestCommand = defineInputCommand({
  name: 'grim-tools item ingest',
  meta: { description: `${ITEM_INGEST} ${BY_RULES} ${RUNS_STEPS}` },
  args: {
    ...itemIngestArgs,
    ...allowToolsArgs,
    ...projectArgs,
    'no-input': {
      ...itemIngestArgs['no-input'],
      description: `${itemIngestArgs['no-input'].description} ${NO_QUESTION}`,
    },
    selector: {
      ...itemIngestArgs.selector,
      description: `${itemIngestArgs.selector.description} Leave it out to put new documents under the item that the Make the documents box of the compile graph keeps.`,
      canLeaveOut: true,
    },
    field: {
      ...itemIngestArgs.field,
      description: `${itemIngestArgs.field.description} With the rules of an Ingest stage, the default is the field that the Is it in the project already? box keeps, else the TargetFile field.`,
    },
    mapping: {
      ...itemIngestArgs.mapping,
      description: `${itemIngestArgs.mapping.description} With the rules of an Ingest stage, the default is the mapping that the Give each thing a style box keeps.`,
    },
    'dry-run': {
      ...itemIngestArgs['dry-run'],
      description: `${itemIngestArgs['dry-run'].description} With the rules of an Ingest stage, first print each file with its section type and what gave it, the text that no rule matches, each file that more than one section type fits, what the compile writes otherwise than the files, and the style that the command adds to the compile format.`,
    },
  },
  input: itemIngestOnGraph,
  run: (_context, args) => runIngest(args),
});
