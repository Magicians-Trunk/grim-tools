/**
 * The files whose changes came into items that the project had. The record keeps the bytes of each that
 * came in whole, so that a later compile knows the file. An undo, or a project that git took back, holds
 * none of those changes, so the file then counts as one that something else changed.
 */
import * as path from 'pathe';
import { bytesIfThere, openProject, sameBytes } from 'scriv-tools';
import type { UpdatedFile } from 'scriv-tools';
import { hashOf } from '../run/hash-of.ts';
import { changesOf, holdChanges, itemParts } from './item-changes.ts';
import type { ItemParts, ReadProject } from './item-changes.ts';
import { madeSince } from './made-items.ts';
import { blocksOf, withoutTexts, withTexts } from './page-texts.ts';
import type { TextsChanged } from './page-texts.ts';
import { readTexts, readWritten, withRecord, writeWritten } from './written-record.ts';
import type { WrittenFile, WrittenPlace } from './written-record.ts';

/** What the record keeps of a file whose changes come in, besides its bytes. */
export interface HeldFile {
  /** The IDs of the items that hold the changes, those that the file makes too. */
  items: readonly string[];
  /** What the project held before the changes, of the items and of what belongs to no item. */
  before: ItemParts;
}

/**
 * What the project holds of the items of some files, right before the changes of the files come in.
 *
 * @param project - The project.
 * @returns For each file, its items, and what the project holds of them.
 */
export async function heldBefore(
  project: ReadProject,
  updated: readonly Pick<UpdatedFile, 'file' | 'items'>[],
): Promise<Map<string, HeldFile>> {
  const held = new Map<string, HeldFile>();
  for (const { file, items } of updated) {
    held.set(file, { items, before: await itemParts(project, items) });
  }
  return held;
}

/** A file whose changes came in whole. */
export interface FileTakenIn extends HeldFile {
  /** The bytes that it came in with. */
  bytes: Uint8Array;
}

/** Whether a project holds none of the changes of a file that the record has. */
export type WithoutLook = (file: WrittenFile) => Promise<boolean>;

/**
 * The look whether a project holds the changes of files that the record has, as it does not after git
 * took the project back. It reads the project once, at the first file with changes. A project that it
 * can't read holds none.
 */
export function withoutLook({ fileSystem, scriv }: WrittenPlace): WithoutLook {
  let opened: Promise<ReadProject> | undefined;
  return async ({ changes, items = [] }) => {
    if (changes === undefined) {
      return false;
    }
    opened ??= openProject(scriv, fileSystem);
    try {
      return !holdChanges(changes, await itemParts(await opened, items));
    } catch {
      return true;
    }
  };
}

/** What the record had before files came in. */
export interface RecordedBefore {
  /** What it had of each file that it now has anew, or none where it had nothing. */
  files: ReadonlyMap<string, WrittenFile | undefined>;
  /** What it had of the blocks of each file, or none where it had nothing, and what it has now. */
  texts: TextsChanged;
}

/**
 * Keeps the files whose changes came in whole, once the project is saved. A file that changed since it
 * was read keeps what the record has of it, and so does one that a compile wrote with the same bytes.
 *
 * @param place - The folder that holds the files, and where the record is.
 * @param files - The files, by their paths from the folder.
 * @param records - What the record keeps of the blocks of each file, as `newRecords` of scriv-tools gives
 *   it. By default, the project has the text of each of `files` as a whole.
 * @returns What the record had of each file that it now has anew, for `forgetUpdated`.
 */
export const keepUpdated = (
  place: WrittenPlace,
  files: ReadonlyMap<string, FileTakenIn>,
  records?: ReadonlyMap<string, string>,
): Promise<RecordedBefore> => withRecord(place, () => addUpdated(place, files, records));

/** Does what {@link keepUpdated} does, while no other process writes the record. */
async function addUpdated(
  place: WrittenPlace,
  files: ReadonlyMap<string, FileTakenIn>,
  records: ReadonlyMap<string, string> | undefined,
): Promise<RecordedBefore> {
  const record = await readWritten(place);
  const project = await openProject(place.scriv, place.fileSystem);
  const earlier = new Map<string, WrittenFile | undefined>();
  for (const [file, { bytes, items, before }] of files) {
    const now = await bytesIfThere(place.fileSystem, path.join(place.folder, file));
    const hash = await hashOf(bytes);
    const had = record.get(file);
    const isWritten = had?.hash === hash && had.changes === undefined && had.items === undefined;
    if (now !== undefined && sameBytes(now, bytes) && !isWritten) {
      earlier.set(file, had);
      const changes = changesOf(before, await itemParts(project, items));
      record.set(file, { hash, items: [...items], changes });
    }
  }
  const held = await readTexts(place);
  const blocks =
    records === undefined
      ? await blocksOf(
          held,
          [...files].map(([file, { bytes }]) => [file, bytes]),
        )
      : new Map([...records].map(([file, text]) => [file, { text }]));
  const texts = await withTexts(place, held, blocks);
  if (earlier.size > 0 || texts.changed.size > 0) {
    const changed = [...files.values()].flatMap(({ items }) => items);
    const made = await madeSince(place, [], changed);
    await writeWritten(place, record, { last: 'whereNone', texts: texts.all, made });
  }
  return { files: earlier, texts: texts.changed };
}

/**
 * Gives the record back what it had of files before their changes came in, as an undo takes the changes
 * out of the project. A file that a compile wrote since stays as the record has it.
 *
 * @param earlier - What `keepUpdated` gave.
 */
export const forgetUpdated = (place: WrittenPlace, earlier: RecordedBefore): Promise<void> =>
  withRecord(place, () => putBack(place, earlier));

/** Does what {@link forgetUpdated} does, while no other process writes the record. */
async function putBack(place: WrittenPlace, earlier: RecordedBefore): Promise<void> {
  const record = await readWritten(place);
  const taken = [...earlier.files].filter(([file]) => record.get(file)?.changes !== undefined);
  const texts = await withoutTexts(place, await readTexts(place), earlier.texts);
  if (taken.length === 0 && texts === undefined) {
    return;
  }
  for (const [file, had] of taken) {
    if (had === undefined) {
      record.delete(file);
    } else {
      record.set(file, had);
    }
  }
  await writeWritten(place, record, { last: 'stays', ...(texts ? { texts } : {}) });
}
