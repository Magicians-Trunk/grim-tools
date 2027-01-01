/**
 * The run of a person's own steps around `item ingest`: those of Before ingest, then the ingest, then
 * those of After ingest. They run on the project itself and on the folder that the ingest reads.
 */
import * as path from 'pathe';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import { isThere } from 'scriv-tools';
import { projectAt } from 'scriv-tools/cli';
import { personStop, personTools } from './person-stop.ts';
import type { PersonStop } from './person-stop.ts';
import type { AskedRun, ToolConsent } from './tool-consent.ts';
import { CompileGraphError, UnchangedError } from '../compile/compile-graph-error.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { AFTER_INGEST, BEFORE_INGEST } from '../graph/levels.ts';
import { chainTools, refuseOpen } from '../run/chain-tools.ts';
import { failedSteps, ingestTools, runIngestSteps } from '../run/ingest-steps.ts';
import type { AroundIngest } from '../run/ingest-steps.ts';
import { refuseLinkedScripts } from '../run/named-scripts.ts';
import { TYPES } from '../run/own-tools.ts';
import type { OwnToolType } from '../run/own-tools.ts';

/** What the steps run on. */
export interface IngestPlace {
  /** The project's compile graph. */
  graph: CompileGraph;
  /** The path of the `.scriv`. */
  scriv: string;
  /** The path of the `.grimspec`, which keeps the graph. */
  grimspec: string;
  /** The folder that the paths of the ingest's files start from. */
  folder: string;
  /** Whether the ingest only reports, and so runs no step. */
  dryRun: boolean;
  /** Asks the person before the steps run. */
  consent: ToolConsent;
}

/** The error that ends the command where a step does. */
const ingestEnded = (why: string, printed = '') =>
  new CompileGraphError(
    `The ingest stopped, because ${why}. The project and the folder may hold what the tools changed.${printed}`,
  );

/** Runs the ingest itself. Where nothing of it changed, the steps before it still can have. */
async function ingested(
  ingest: (refuseStopped: () => void) => Promise<ExitCode>,
  { stop }: PersonStop,
): Promise<ExitCode> {
  function refuseStopped(): void {
    if (stop.aborted) {
      throw ingestEnded('a stop ended the command');
    }
  }
  try {
    return await ingest(refuseStopped);
  } catch (failed) {
    throw failed instanceof UnchangedError ? ingestEnded(failed.clause, failed.more) : failed;
  }
}

/**
 * The folder that the paths of an ingest's files start from: the one that the graph keeps, or else the
 * folder that the ingest is given, or the one that holds its one file.
 *
 * @param from - The full path that the ingest is given.
 * @param kept - The full path of the folder that the graph keeps.
 */
export async function ingestFolder(from: string, kept: string | undefined): Promise<string> {
  const isFile = (await isThere(disk, from)) && !(await isFolder(from));
  return kept ?? (isFile ? path.dirname(from) : from);
}

/** Whether a path is a folder that is there. */
export async function isFolder(at: string): Promise<boolean> {
  const full = path.resolve(at);
  return (await isThere(disk, full)) && (await disk.stat(full)).isDirectory();
}

/** Whether the graph has a step of After ingest that is on. */
export const stepsAfter = (graph: CompileGraph) => ingestTools(graph, AFTER_INGEST).length > 0;

/** The run of the steps around an ingest, as the question about them needs it. */
const askedSteps = (
  { graph, scriv, grimspec }: IngestPlace,
  folder: string,
  hasChanged: boolean,
): AskedRun => ({
  scriv: path.resolve(scriv),
  grimspec: path.resolve(grimspec),
  graph,
  around: 'ingest',
  saved: { outputFolder: folder, savedAs: folder, written: [], toFolder: true },
  isOnCopies: false,
  isCommitted: false,
  hasChanged,
});

/**
 * Goes on once the person lets the tools of an ingest run, before the first of them: its steps, and
 * the tools of the compile that it compares the files with.
 *
 * @param place - What the steps run on.
 * @param types - When the tools of the compile that the ingest runs do.
 * @throws CompileGraphError With no yes.
 */
export async function allowIngest(
  place: IngestPlace,
  types: readonly OwnToolType[],
): Promise<void> {
  const tools = personTools(personStop());
  const asked = askedSteps(place, place.folder, false);
  await place.consent.allow(asked, tools, TYPES.ingest);
  await place.consent.allow({ ...asked, around: 'compile', isOnCopies: true }, tools, types);
}

/** Runs the steps of one stage, and stops where one that stops the chain fails. */
async function runStage(
  given: IngestPlace,
  folder: string,
  stage: AroundIngest,
  person: PersonStop,
): Promise<void> {
  const { stop } = person;
  const { graph, scriv, grimspec, consent } = given;
  const { tools: chain, printed } = chainTools(personTools(person));
  const tools = await consent.guarded(askedSteps(given, folder, true), chain);
  const place = {
    project: path.resolve(scriv),
    outputFolder: folder,
    grimspec: path.resolve(grimspec),
  };
  const ran = await runIngestSteps(graph, stage, place, tools, stop);
  if (stop.aborted) {
    throw ingestEnded('a stop ended the run of the tools');
  }
  for (const { id, tool, stops } of failedSteps(ran)) {
    const what = `tool of "${id}", ${tool}, failed`;
    const said = ` It printed:\n${printed.get(id)!.trimEnd()}`;
    if (stops) {
      throw ingestEnded(`the ${what}`, said);
    }
    process.stderr.write(`The ${what}, and the ingest went on.${said}\n`);
  }
}

/**
 * Runs an ingest with the steps around it. The steps of After ingest run once the ingest did all that
 * it was told to do.
 *
 * @param place - What the steps run on.
 * @param ingest - Runs the ingest itself, and saves the project. It calls what it is given before the
 *   save, which throws once a person's stop came.
 * @returns The ingest's exit code.
 * @throws {@link CompileGraphError} When a step fails that stops the chain, on a person's stop, or
 *   when Scrivener has the project open. Also where a step takes the `.grimspec`, and its scripts
 *   folder is a link or holds one.
 */
export async function ingestWithSteps(
  place: IngestPlace,
  ingest: (refuseStopped: () => void) => Promise<ExitCode>,
): Promise<ExitCode> {
  const { graph, dryRun, folder } = place;
  const before = ingestTools(graph, BEFORE_INGEST);
  const after = ingestTools(graph, AFTER_INGEST);
  const steps = [...before, ...after].map(([, settings]) => ({ settings }));
  if (dryRun || steps.length === 0) {
    return await ingest(() => {});
  }
  await refuseLinkedScripts(steps, place.grimspec, disk);
  await refuseOpen(await projectAt(place.scriv));
  const stop = personStop();
  stop.listen();
  try {
    if (before.length > 0) {
      await runStage(place, folder, BEFORE_INGEST, stop);
    }
    const exit = await ingested(ingest, stop);
    if (stop.stop.aborted) {
      throw new CompileGraphError(
        'The ingest is saved. A stop ended the command before the steps of After ingest ran.',
      );
    }
    if (after.length > 0 && exit === EXIT.done) {
      await runStage(place, folder, AFTER_INGEST, stop);
    }
    return exit;
  } finally {
    stop.leave();
  }
}
