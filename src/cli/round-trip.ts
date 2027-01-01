/** Check the round trip: whether a project still compiles to the files that an ingest took in. */
import * as os from 'node:os';
import { disk } from '@magicians/filesystem/disk';
import * as path from 'pathe';
import {
  bytesIfThere,
  openInMemory,
  readModel,
  takeInImages,
  targetFileField,
  withMarkdownStyle,
} from 'scriv-tools';
import type {
  FormatRequest,
  MarkdownStyle,
  Project,
  ReadProject,
  SourceSettings,
  SuffixFiles,
} from 'scriv-tools';
import { askedFormat, asksInChild, takeInFormat, takeInOutside } from 'scriv-tools/cli';
import type { OrderReader } from 'scriv-tools/cli';
import { orderAt } from './graph-order-reader.ts';
import { keptSuffix } from './suffix-files.ts';
import type { ToolConsent } from './tool-consent.ts';
import { toolRun } from './tool-run.ts';
import type { Told } from './tool-run.ts';
import { CompileGraphError } from '../compile/compile-graph-error.ts';
import {
  compareWithFolder,
  compileRoundTrip,
  whyUnchecked,
  withOwnTexts,
  withWrapsApart,
} from '../compile/round-trip.ts';
import type { FileDifference } from '../compile/round-trip.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';

/** What came in, and how the project compiles. */
interface RoundTrip {
  /** The project, as the ingest saves it. */
  project: ReadProject;
  /** The folder that the paths of the files start from. */
  folder: string;
  /** Whether the ingest read all of the folder, and no file or folder in it alone. */
  isWhole: boolean;
  /** The files that came in, by their paths from the folder. */
  cameIn: readonly string[];
  /**
   * The text that a file came in with where it took text of the project, by its path from the folder.
   * The check compares that text, and not the one on the disk.
   */
  withOwn: ReadonlyMap<string, string>;
  /** The compile format, alone or with the file type, or none for that of the last compile. */
  format?: string | FormatRequest | undefined;
  /** Which files end with the Document suffix. With none, every file does. */
  suffixFiles?: SuffixFiles | undefined;
  /** How the compile writes lists and tables. With none, as the `.grimspec` keeps it. */
  markdownStyle?: MarkdownStyle | undefined;
}

/** The error of an ingest that did not save, because files differ from the compile of the project. */
export class RoundTripError extends CompileGraphError {}

/** How many files differ, as the subject of a sentence and its verb. */
const thatDiffer = ({ length }: readonly string[]) =>
  length === 1 ? '1 file differs' : `${length} files differ`;

/** What the command says of the files that differ once the ingest saved the project. */
export const savedThough = (differences: readonly string[]) =>
  `${differences.join('\n')}\nThe ingest is saved, but ${thatDiffer(differences)} from the compile of the project.\n`;

/** The error of the files that differ before the ingest saves the project. */
export const notSaved = (differences: readonly string[]) =>
  new RoundTripError(
    `${differences.join('\n')}\nThe ingest did not save the project, because ${thatDiffer(differences)} from its compile.`,
  );

/**
 * The error of a round trip that could not run.
 *
 * @param saved - Whether the ingest saved the project before it.
 * @param failed - What stopped it.
 */
export function notChecked(saved: boolean, failed: unknown): CompileGraphError {
  const ingest = saved ? 'is saved, but' : 'did not save the project, because';
  return new CompileGraphError(
    `The ingest ${ingest} Check the round trip could not run: ${whyUnchecked(failed)}`,
    { cause: failed },
  );
}

/**
 * The project that an ingest is about to save, which is only in memory, as one that a command reads:
 * the compile takes the files outside the project from the disk.
 */
export async function readFromMemory({ dir, files }: Project): Promise<ReadProject> {
  const held = { ...files, home: () => os.homedir() };
  return { ...(await openInMemory(dir, held)), files: held, fileSystem: disk };
}

/** A line as a difference shows it, with its spaces plain to see. */
const shownLine = (line: string | undefined) =>
  line === undefined ? 'no such line' : JSON.stringify(line);

/** What the command says of a file that differs from the compile. */
export function shownDifference({ file, why, first }: FileDifference): string {
  if (why !== undefined) {
    return `${file}: ${why}`;
  }
  return first === undefined
    ? `${file} is not the compile's image.`
    : `${file} differs from the compile of the project at line ${first.line}:\n  came in: ${shownLine(first.was)}\n  compile: ${shownLine(first.now)}`;
}

/** Why the check compares nothing where no item keeps the path of a file that came in. */
const BY_NAMES =
  'the Ingest stage keeps no settings. Files then come in by their names, and no item keeps their paths.';

/**
 * Compiles the project again, writes nothing, and gives how each file of the folder differs from the
 * compile, as the tools after Write leave it. A file that differs only in its wraps is no
 * difference, and stderr names it. After an ingest of a part of the folder, it compares the files that
 * came in alone.
 *
 * @param given - What came in, and how the project compiles.
 * @param order - The order of the compile, with its tools.
 * @param field - The ID of the field that names the files.
 */
async function roundTripDifferences(
  { project, folder, isWhole, cameIn, withOwn, format, suffixFiles, markdownStyle }: RoundTrip,
  order: OrderReader,
  field: string,
): Promise<string[]> {
  const inside = (file: string) => path.join(folder, file);
  await takeInFormat(project, format);
  await takeInOutside(project, order.files);
  const read = await readModel(project, format);
  const target = { output: folder, field, writesNothing: true };
  const tools = await order.compile?.(read, { suffixFiles, markdownStyle }, target);
  const ordered = tools?.model ?? (await order.ordered(read));
  const model = withMarkdownStyle(ordered, markdownStyle);
  await takeInImages(project, model, { asksDisks: asksInChild() });
  const files = await compileRoundTrip(model, folder, { field, suffixFiles, markdownStyle });
  const left = (await tools?.finish(files)) ?? files;
  const found = await compareWithFolder(
    left.map(({ file, content }) => ({ file: path.relative(folder, file), content })),
    {
      cameIn,
      read: withOwnTexts(withOwn, async (file) =>
        isWhole || cameIn.includes(file)
          ? await bytesIfThere(disk, path.resolve(inside(file)))
          : undefined,
      ),
    },
  );
  const { differs, wraps } = await withWrapsApart(model, found);
  for (const { file, says } of wraps) {
    process.stderr.write(
      `${inside(file)} has the text of the compile, with its lines wrapped at other places. ${says}\n`,
    );
  }
  return differs.map((each) => shownDifference({ ...each, file: inside(each.file) }));
}

/**
 * How each file that came in differs from the compile of a project, with the tools of its graph.
 *
 * @param came - The project that the ingest makes, the files that came in, by their paths from the
 *   folder, and the style of lists and tables that the ingest went by, where it names one.
 * @param line - The command's input.
 * @param place - The project, and the `.grimspec` that keeps the graph.
 * @param from - The folder that the paths start from, and whether the ingest read all of it. `paths`
 *   has the ID of the field that keeps the path of each file, or is an empty object for the
 *   TargetFile field. None where the files come in by their names, so that no item keeps a path.
 * @param asks - Hears what the tools say, and asks the person before they run.
 * @param saved - Whether the ingest saved the project before the check.
 */
export async function differencesIn(
  {
    project,
    cameIn,
    withOwn,
    markdownStyle,
  }: Pick<RoundTrip, 'project' | 'cameIn' | 'withOwn' | 'markdownStyle'>,
  line: Parameters<typeof askedFormat>[0],
  place: ProjectPlace,
  {
    paths,
    ...from
  }: Pick<RoundTrip, 'folder' | 'isWhole'> & { paths: Pick<SourceSettings, 'field'> | undefined },
  { told, consent }: { told: Told; consent: ToolConsent },
  saved = false,
): Promise<string[]> {
  if (paths === undefined) {
    if (saved) {
      process.stderr.write(`Check the round trip compared no file, since ${BY_NAMES}\n`);
      return [];
    }
    throw notChecked(saved, new Error(BY_NAMES));
  }
  const format = askedFormat(line);
  const run = toolRun(format, consent, told);
  try {
    const order = orderAt(place.scriv, place.grimspec, true, { run });
    const suffixFiles = await keptSuffix(place);
    const asked = { ...from, project, cameIn, withOwn, format, suffixFiles, markdownStyle };
    // An ingest that keeps paths stops where the project has no field for them.
    return await roundTripDifferences(asked, order, paths.field ?? targetFileField(project)!);
  } catch (failed) {
    throw notChecked(saved, failed);
  } finally {
    await run.end();
  }
}
