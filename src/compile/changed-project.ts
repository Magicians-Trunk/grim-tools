/**
 * What something else changed in the project of a Make Project node since the node last wrote it, such as
 * a person in Scrivener. The record of the written files knows the project as the node left it.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { flatten, isSittingFile } from 'scriv-tools';
import type { IngestedByRules, Project, SaveResult } from 'scriv-tools';
import { changedLook, uncommittedLook } from '../left-files/changed-since.ts';
import type { ChangedLook } from '../left-files/changed-since.ts';
import {
  readWritten,
  withRecord,
  writeWritten,
  writtenPlace,
} from '../left-files/written-record.ts';
import type { WrittenPlace } from '../left-files/written-record.ts';
import { hashOf } from '../run/hash-of.ts';

/** Where the record of the project is, by its folder, or none where no `.grimspec` keeps one. */
export async function madePlace(
  source: Pick<Project, 'dir'>,
  grimspec: string | undefined,
  dir: string,
  fileSystem: FileCalls,
): Promise<WrittenPlace | undefined> {
  return grimspec === undefined
    ? undefined
    : await writtenPlace({ scriv: source.dir, grimspec }, dir, fileSystem);
}

/** The look at the files of the project. With no record, a file changed unless git has it committed. */
const lookBy = async (
  { dir }: Pick<Project, 'dir'>,
  place: WrittenPlace | undefined,
  files: readonly string[],
  fileSystem: FileCalls,
): Promise<ChangedLook> =>
  place === undefined
    ? uncommittedLook(fileSystem, dir, files)
    : await changedLook(place, new Set(), files);

/** Nothing takes the place of the file, so that its look goes by its own bytes alone. */
const NOTHING = new Uint8Array();

/**
 * The full path of each file of a project that something else changed since the node wrote it. What
 * Scrivener keeps for one sitting, such as the window's layout, is no change.
 */
async function changedFiles(
  project: Project,
  place: WrittenPlace | undefined,
  fileSystem: FileCalls,
): Promise<string[]> {
  const { dir, files } = project;
  const parts = [...files.stamps().keys()].filter(
    (file) => !isSittingFile(path.relative(dir, file)),
  );
  const look = await lookBy(project, place, parts, fileSystem);
  const changed: string[] = [];
  for (const file of parts) {
    if (await look(file, NOTHING)) {
      changed.push(file);
    }
  }
  return changed;
}

/**
 * Stops a run that would replace a project that something else changed since the node wrote it.
 *
 * @throws Error When a file of the project changed. The message says what a person can do.
 */
export async function refuseChanged(
  project: Project,
  place: WrittenPlace | undefined,
  fileSystem: FileCalls,
): Promise<void> {
  if ((await changedFiles(project, place, fileSystem)).length > 0) {
    throw new Error(
      `Something else changed ${project.dir} since the node last made it, so the node does not replace it. Move the project to keep the changes, or delete it to lose them.`,
    );
  }
}

/** Whether the node made the project, by its record, and nothing else changed it since. */
export const isAsMade = async (
  project: Project,
  place: WrittenPlace | undefined,
  fileSystem: FileCalls,
): Promise<boolean> =>
  place !== undefined &&
  (await readWritten(place)).size > 0 &&
  (await changedFiles(project, place, fileSystem)).length === 0;

/** Keeps the record of a project that moved, under its new place. */
export const keepMoved = (from: WrittenPlace, folder: string): Promise<void> =>
  withRecord(from, async () => {
    await writeWritten({ ...from, folder }, await readWritten(from));
  });

/** What something else changed in a project that takes files in again. */
export interface TheirChanges {
  /** What to say of each item whose text a file replaces. */
  said: string[];
  /** Whether a file that the save writes holds what something else changed, by its full path. */
  isTheirs: (file: string) => boolean;
}

/** What a new project holds of anything else. */
export const NOT_THEIRS: TheirChanges = { said: [], isTheirs: () => false };

/**
 * What something else changed in a project since the node wrote it, for a run that takes files into it.
 * Call it before the save. A text that a file replaces is the node's own then, and the snapshot of it
 * holds what something else wrote.
 *
 * @param project - The project, with the changes of the files in it.
 */
export async function theirChanges(
  project: Project,
  { documents }: Pick<IngestedByRules, 'documents'>,
  place: WrittenPlace | undefined,
  fileSystem: FileCalls,
): Promise<TheirChanges> {
  const { dir, binder } = project;
  const theirs = new Set(await changedFiles(project, place, fileSystem));
  const snapshots: string[] = [];
  const said: string[] = [];
  // The ingest takes a snapshot of each text that a file takes the place of.
  const replaced = flatten(binder).filter(({ id }) => documents.get(id)?.snapshot !== undefined);
  for (const { id, title = '' } of replaced) {
    if (theirs.delete(path.join(dir, 'Files/Data', id, 'content.rtf'))) {
      snapshots.push(`${path.join(dir, 'Snapshots', id)}.snapshots/`);
      said.push(
        `Something else changed the text of "${title}" [${id}] in ${dir} since the node last wrote it, and a file takes its place. A snapshot of the item keeps the text.`,
      );
    }
  }
  return {
    said,
    isTheirs: (file) => theirs.has(file) || snapshots.some((folder) => file.startsWith(folder)),
  };
}

/**
 * Keeps the files of the project that the node wrote, so that the next run knows them as its own. A file
 * that holds what something else changed keeps what the record has of it, so it still counts as changed.
 */
export const keepMade = (
  place: WrittenPlace,
  saved: Pick<SaveResult, 'written' | 'removed'>,
  isTheirs: TheirChanges['isTheirs'],
): Promise<void> => withRecord(place, () => addMade(place, saved, isTheirs));

/** Does what {@link keepMade} does, while no other process writes the record. */
async function addMade(
  place: WrittenPlace,
  { written, removed }: Pick<SaveResult, 'written' | 'removed'>,
  isTheirs: TheirChanges['isTheirs'],
): Promise<void> {
  const { fileSystem, folder } = place;
  const record = await readWritten(place);
  const inside = (file: string) => path.relative(folder, path.resolve(folder, file));
  for (const file of removed) {
    record.delete(inside(file));
  }
  for (const file of written.map(inside).filter((each) => !isTheirs(path.join(folder, each)))) {
    record.set(file, { hash: await hashOf(await fileSystem.readFile(path.join(folder, file))) });
  }
  await writeWritten(place, record);
}
