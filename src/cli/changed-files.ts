/** The files that something else changed, on the command line: `project compile` replaces only those that it is told to. */
import { UsageError } from '@magicians/command-line/errors';
import { disk } from '@magicians/filesystem/disk';
import * as path from 'pathe';
import { isOutside, isThere, projectDocuments, targetFileField } from 'scriv-tools';
import { outputFile, projectAt, repeatedInput, repeatedOption, valuesOf } from 'scriv-tools/cli';
import type { OrderReader } from 'scriv-tools/cli';
import type { Told } from './tool-run.ts';
import { changedLook } from '../left-files/changed-since.ts';
import type { ChangedLook } from '../left-files/changed-since.ts';
import { keptLine, unkeptWrittenLine } from '../left-files/left-words.ts';
import { keepWritten } from '../left-files/left-files.ts';
import { itemIds, namedFiles } from '../left-files/named-files.ts';
import { writtenPlace } from '../left-files/written-record.ts';
import type { RecordedProject } from '../left-files/written-record.ts';
import type { KnownFile } from '../run/node-files.ts';
import { realPath } from '../run/real-paths.ts';
import { reasonOf } from '../run/tools.ts';

/** The option of `project compile` for the files that something else changed. */
export const replaceArgs = {
  replace: repeatedOption({
    type: 'string',
    valueHint: 'file',
    description:
      'Replace this file, also where something else changed it since the project last wrote it or took it in. Give its full path, or its path from the output folder or the current folder. Give the option once for each file. --yes does not replace such a file.',
  }),
} as const;

/** The input of the option in {@link replaceArgs}. */
export const replaceInput = { replace: repeatedInput.transform(valuesOf) };

/** What the help of `project compile` says of the files that something else changed. */
export const CHANGED_FILES =
  'With a .grimspec, a compile never replaces a file that something else changed, such as another editor, unless --replace names it. ' +
  'With no record of the file, it counts as changed where git does not have it committed as it is. ' +
  'Such a file stays, the command names it, and exits with 1.';

/** What the command line says of the files to write. */
interface WriteAsked {
  output?: string | undefined;
  check?: boolean | undefined;
  field?: string | undefined;
  'one-file'?: boolean | undefined;
  replace: readonly string[];
}

/** The files of a compile that something else changed. */
export interface ChangedFiles {
  /** Whether the compile may write a file. */
  mayWrite: NonNullable<OrderReader['mayWrite']>;
  /** The files that stayed, by their paths from the output folder. */
  kept: readonly string[];
  /** By which bytes the project knows each file that the nodes after the write left. */
  known: ReadonlyMap<string, KnownFile>;
  /** Hears by which bytes the project knows a file that the compile wrote, by its full path. */
  left: (file: string, known: KnownFile) => void;
  /** Says of each file that stayed why, and of each `--replace` that no file fits. */
  sayStayed(warn: (line: string) => void): void;
  /** Whether a file stayed, or a `--replace` did nothing. */
  hasStayed(): boolean;
  /** Says which files stayed, and keeps a record of those that the compile wrote, once it failed. */
  afterFailure(): Promise<void>;
}

/** A file that `--replace` names. */
interface Replacement {
  /** What the command line says. */
  given: string;
  /** Where its paths from the output folder and from the current folder lead. */
  places: ReadonlySet<string>;
}

/** Stops on a `--replace` of a command that writes no file, or that asks about none. */
function refuseUnheard(project: RecordedProject | undefined, { output, check }: WriteAsked): void {
  if (project === undefined) {
    throw new UsageError(
      '--replace needs a .grimspec, which keeps the record of the files. A compile of a .scriv on its own replaces each file.',
      ['replace'],
    );
  }
  if (output === undefined || output === '-') {
    throw new UsageError(
      '--replace needs --output with a path. A compile to stdout writes no file.',
      ['replace'],
    );
  }
  if (check) {
    throw new UsageError('--check writes nothing, so it takes no --replace.', ['replace']);
  }
}

/** The file that `--replace` names. It stops where two files that are there fit. */
async function replacementOf(given: string, folder: string): Promise<Replacement> {
  const real = await realPath(disk, folder);
  const places = new Set<string>();
  for (const at of [path.resolve(folder, given), path.resolve(given)]) {
    const place = await realPath(disk, at);
    if (!isOutside(real, place)) {
      places.add(place);
    }
  }
  const there: string[] = [];
  for (const place of places) {
    if (await isThere(disk, place)) {
      there.push(path.join(folder, path.relative(real, place)));
    }
  }
  if (there.length > 1) {
    throw new UsageError(
      `--replace ${given} fits two files: ${there.join(' and ')}. Give the full path of one.`,
      ['replace'],
    );
  }
  return { given, places };
}

/** The folder that a compile writes its files to, which a compile to one file has its file in. */
async function outputFolder(scriv: string, output: string, asked: WriteAsked): Promise<string> {
  const field = asked.field ?? targetFileField(await projectAt(scriv));
  return asked['one-file'] || field === undefined
    ? path.dirname(path.resolve(outputFile(output, scriv)))
    : path.resolve(output);
}

/** Stops on a folder in the place of a file, before the compile writes the first. */
async function refuseFolders(files: readonly string[]): Promise<void> {
  for (const file of files) {
    const stats = await disk.stat(file).catch(() => undefined);
    if (stats?.isDirectory()) {
      throw new Error(
        `${path.resolve(file)} is a folder there already, so the compile wrote nothing. Move the folder, or give the page another path.`,
      );
    }
  }
}

/**
 * Looks at each file right before `project compile` writes it.
 *
 * @param project - The `.scriv`, and the `.grimspec` that keeps the record, if there is one.
 * @param asked - What the command line says of the files to write.
 * @param told - What the command says.
 * @returns None where the command keeps no record: with no `.grimspec`, or for a compile to stdout.
 * @throws UsageError When a `--replace` can name no file, or fits two.
 */
export async function changedFiles(
  project: RecordedProject | undefined,
  asked: WriteAsked,
  told: Told,
): Promise<ChangedFiles | undefined> {
  const { output, replace } = asked;
  if (replace.length > 0) {
    refuseUnheard(project, asked);
  }
  if (project === undefined || output === undefined || output === '-') {
    return undefined;
  }
  const folder = await outputFolder(project.scriv, output, asked);
  const replacements: Replacement[] = [];
  for (const given of replace) {
    replacements.push(await replacementOf(given, folder));
  }
  const unused = new Set(replacements);
  const kept: string[] = [];
  const written = new Map<string, string | Uint8Array>();
  const known = new Map<string, KnownFile>();
  const nameOf = (file: string) => path.relative(folder, path.resolve(file));
  let look: Promise<ChangedLook> | undefined;
  async function opened(all: readonly string[]) {
    await refuseFolders(all);
    const place = await writtenPlace(project!, folder, disk);
    const items = itemIds(await projectAt(project!.scriv));
    return await changedLook(
      place,
      items,
      all.map((file) => path.resolve(file)),
    );
  }
  function sayStayed(warn: (line: string) => void): void {
    kept.forEach((name) => warn(keptLine(path.join(folder, name), name)));
    unused.forEach(({ given }) =>
      warn(`--replace ${given}: the compile writes no such file, so the option did nothing.`),
    );
  }
  async function keep(): Promise<void> {
    const { dir, files, binder } = await projectAt(project!.scriv);
    const named = await namedFiles({ binder }, projectDocuments(dir, files).promises);
    await keepWritten(await writtenPlace(project!, folder, disk), { written, known, named });
  }
  return {
    kept,
    known,
    sayStayed,
    left: (file, by) => void known.set(nameOf(file), by),
    hasStayed: () => kept.length > 0 || unused.size > 0,
    async mayWrite({ file, content }, all) {
      const isChanged = await (look ??= opened(all));
      const at = path.resolve(file);
      const real = await realPath(disk, at);
      const agreed = replacements.filter(({ places }) => places.has(real));
      agreed.forEach((each) => unused.delete(each));
      if (agreed.length === 0 && (await isChanged(at, content))) {
        kept.push(nameOf(file));
        return false;
      }
      written.set(nameOf(file), content);
      return true;
    },
    async afterFailure() {
      kept.forEach((name) => told.warn(keptLine(path.join(folder, name), name)));
      if (written.size > 0) {
        await keep().catch((failed: unknown) => told.warn(unkeptWrittenLine(reasonOf(failed))));
      }
    },
  };
}
