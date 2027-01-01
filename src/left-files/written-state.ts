/**
 * Whether the compiled files of a project hold its last changes, and which of them something else
 * changed. Both go by the record of the written files, and neither needs a compile.
 */
import * as path from 'pathe';
import { bytesIfThere, isThere, textBytes } from 'scriv-tools';
import type { FileReads } from 'scriv-tools';
import { keptMarkdownStyle, keptSuffixFiles } from '../grimspec/feature-files.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { committedReader } from '../run/committed-file.ts';
import { hashOf } from '../run/hash-of.ts';
import { isOwnSince, moveThatBrought } from './brought-pages.ts';
import { committedLook } from './changed-since.ts';
import type { NamedFiles } from './named-files.ts';
import { keepState, readState, readWritten } from './written-record.ts';
import type { WrittenPlace } from './written-record.ts';

/** The files of a `.scriv` that a save changes with any change of its binder, its texts or its compile. */
const TELLING_FILES = ['Files/Data/docs.checksum', 'Settings/compile.xml'];

/** The hash of a file, or nothing where it is not there. */
async function hashAt(reads: FileReads, file: string): Promise<string> {
  const bytes = await bytesIfThere(reads, file);
  return bytes === undefined ? '' : await hashOf(bytes);
}

/**
 * A hash that changes with each saved change of the project, of the graph that it compiles by, and of the
 * choices of the compile that change its files. The graph and the choices are at the top of the `.grimspec`,
 * also of one beside the `.scriv`. It reads a few small files, and no text of the project.
 *
 * @param reads - What reads the files. By default, they are as the disk has them.
 */
export async function projectState(
  { fileSystem, scriv, grimspec }: Pick<WrittenPlace, 'fileSystem' | 'scriv' | 'grimspec'>,
  reads: FileReads = fileSystem,
): Promise<string> {
  const names = (await reads.readdir(scriv)).filter((name) => name.endsWith('.scrivx'));
  const files = [
    ...[...names, ...TELLING_FILES].map((file) => path.join(scriv, file)),
    path.join(grimspec, COMPILE_GRAPH_FILE),
  ];
  const hashes = await Promise.all(files.map((file) => hashAt(reads, file)));
  // The compile file holds other choices too, which change no file.
  const kept = path.join(grimspec, path.basename(scriv));
  const choices = [await keptSuffixFiles(reads, kept), await keptMarkdownStyle(reads, kept)];
  return await hashOf(textBytes([...hashes, JSON.stringify(choices)].join('\n')));
}

/** Whether each file of a page that the record has is there. One that no page writes any more can go. */
async function areThere(place: WrittenPlace): Promise<boolean> {
  const pages = [...(await readWritten(place))].filter(
    ([, { left, oneFile }]) => !left && !oneFile,
  );
  const found = await Promise.all(
    pages.map(([file]) => isThere(place.fileSystem, path.join(place.folder, file))),
  );
  return found.every(Boolean);
}

/**
 * Whether the files of the folder hold each change of the project: a compile wrote all of them, or an
 * ingest took them in, the project did not change since, and each file is there.
 *
 * @returns None where the record knows no such time, as for a folder that never took the files.
 */
export async function isWritten(place: WrittenPlace): Promise<boolean | undefined> {
  const state = await readState(place);
  return state === undefined
    ? undefined
    : state === (await projectState(place)) && (await areThere(place));
}

/**
 * Keeps that the files on the disk hold each change of the project, once files came into it and its save
 * ended. Changes that waited for a write before still wait.
 *
 * @param place - The folder that the files came in from, and where the record is.
 * @param was - What `isWritten` gave before the files came in.
 * @param named - What the items of the project name now.
 * @param made - The files that came in as pages of their own, by their paths from the folder. Where nothing
 *   knows how the files stood, only these are sure to hold their pages: a page that the project had can hold
 *   an edit that no write put in its file.
 */
export async function keepIfWhole(
  place: WrittenPlace,
  was: boolean | undefined,
  { files }: NamedFiles,
  made: readonly string[],
): Promise<void> {
  const cameIn = new Set(made);
  if (was ?? [...files].every((file) => cameIn.has(file))) {
    await keepState(place, await projectState(place));
  }
}

/** The state of the project as git last committed it. A file that no commit has counts as it is on the disk. */
async function committedState(place: WrittenPlace): Promise<string> {
  const { fileSystem } = place;
  const committed = committedReader(fileSystem);
  return await projectState(place, {
    readdir: (folder) => fileSystem.readdir(folder),
    stat: (file) => fileSystem.stat(file),
    readFile: async (file) => (await committed(file)) ?? (await fileSystem.readFile(file)),
  });
}

/** What a commit that has no such file gives for it. */
const NO_BYTES = new Uint8Array();

/** The state of the project at a commit. A file that the commit does not have counts as empty. */
async function stateAt(place: WrittenPlace, commit: string): Promise<string> {
  const { fileSystem } = place;
  const committed = committedReader(fileSystem, commit);
  return await projectState(place, {
    readdir: (folder) => fileSystem.readdir(folder),
    stat: (file) => fileSystem.stat(file),
    readFile: async (file) => (await committed(file)) ?? NO_BYTES,
  });
}

/**
 * Whether git brought a page with another project than the one that the files were written from, as a
 * pull does. The project on the disk differs from it then, and so it does where the person changed it. So
 * the log of git tells the two apart: a page of the person's own commit came with no project, and neither
 * did one that a pull brought alone. A page that the person's own commits changed from the one written
 * stays theirs, also once a merge or a checkout brings it. Where the log does not say how the page came, the last commit has
 * another project too after a pull. Where the record knows no project, nothing says that git brought none.
 *
 * @param file - The full path of the page, which git has committed as it is.
 * @param had - The hash of the page as it was written.
 */
async function cameWithProject(place: WrittenPlace, file: string, had: string): Promise<boolean> {
  const state = await readState(place);
  if (state === (await projectState(place))) {
    return false;
  }
  const move = await moveThatBrought(file, place.fileSystem);
  if (move === undefined) {
    return state !== (await committedState(place));
  }
  if (move.isOwn || (await isOwnSince(file, had, place.fileSystem))) {
    return false;
  }
  return (await stateAt(place, move.from)) !== (await stateAt(place, move.to));
}

/**
 * The pages on the disk that something else changed since a compile wrote them or an ingest took them in.
 *
 * @param place - The folder of the pages, and where the record is.
 * @param pages - The files to look at, by their paths from the folder.
 * @returns Those that changed. One that is not there, or that the record does not know, is none, and so
 *   is one that git has committed as it is with another project, as after a pull.
 */
export async function changedPages(
  place: WrittenPlace,
  pages: readonly string[],
): Promise<string[]> {
  const record = await readWritten(place);
  const { fileSystem, folder } = place;
  const isCommitted = committedLook(
    fileSystem,
    folder,
    pages.map((file) => path.join(folder, file)),
  );
  const changed: string[] = [];
  for (const file of pages) {
    const had = record.get(path.normalize(file));
    const at = path.join(folder, file);
    const now = had && (await bytesIfThere(fileSystem, at));
    if (
      now &&
      (await hashOf(now)) !== had.hash &&
      !((await isCommitted(at, now)) && (await cameWithProject(place, at, had.hash)))
    ) {
      changed.push(file);
    }
  }
  return changed;
}
