/** The files that `item ingest` takes in, and how the record of the written files keeps them. */
import { disk } from '@magicians/filesystem/disk';
import * as path from 'pathe';
import { projectDocuments } from 'scriv-tools';
import type { UpdatedFile } from 'scriv-tools';
import { projectAt } from 'scriv-tools/cli';
import type { TextsIn } from 'scriv-tools/cli';
import { keepIngested } from './ingested-files.ts';
import { itemIds, madeItems, namedFiles } from './named-files.ts';
import { endSaving, markSaving } from './page-texts.ts';
import { heldBefore, keepUpdated } from './updated-files.ts';
import type { HeldFile } from './updated-files.ts';
import type { WrittenPlace } from './written-record.ts';
import { isWritten, keepIfWhole } from './written-state.ts';

/** What an ingest takes in, as it is right before its save. */
export interface TakenIn {
  /** The items that the project had before the ingest, by ID. */
  before: ReadonlySet<string>;
  /** The bytes that each file comes in with, by its path from the folder. */
  bytesIn: ReadonlyMap<string, Uint8Array>;
  /**
   * Each file that changes items that the project had, with what the project held of them before. None
   * for a file that does not come in whole.
   */
  updated: ReadonlyMap<string, HeldFile | undefined>;
  /** What the record keeps of the blocks of each file, by its path from the folder. */
  records: TextsIn['records'];
  /** Whether the files on the disk held each change of the project before the ingest. */
  wasWritten: boolean | undefined;
}

/** Reads what an ingest takes in, before it saves the project. */
export async function takenIn(
  place: WrittenPlace,
  files: readonly string[],
  updated: readonly UpdatedFile[],
  records: TextsIn['records'],
): Promise<TakenIn> {
  const { scriv, folder } = place;
  const bytesIn = new Map<string, Uint8Array>();
  for (const file of files) {
    bytesIn.set(file, await disk.readFile(path.join(folder, file)));
  }
  const project = await projectAt(scriv);
  const held = await heldBefore(project, updated);
  return {
    before: itemIds(project),
    bytesIn,
    updated: new Map(
      updated.map(({ file, isWhole }) => [file, isWhole ? held.get(file) : undefined]),
    ),
    records,
    wasWritten: await isWritten(place),
  };
}

/** Keeps the files that an ingest took in, each with the items that it made or changed. */
export async function keepCameIn(
  record: WrittenPlace,
  { before, bytesIn, updated, records, wasWritten }: TakenIn,
): Promise<void> {
  const { dir, files, binder } = await projectAt(record.scriv);
  const { promises } = projectDocuments(dir, files);
  const made = await madeItems(before, { binder }, promises);
  const cameIn = [...bytesIn].map(
    ([file, bytes]) =>
      [file, { bytes, items: (updated.has(file) ? undefined : made.get(file)) ?? [] }] as const,
  );
  await keepIngested(record, new Map(cameIn));
  const changed = [...updated].flatMap(([file, held]) =>
    held === undefined ? [] : [[file, { ...held, bytes: bytesIn.get(file)! }] as const],
  );
  await keepUpdated(record, new Map(changed), records);
  const pages = cameIn.filter(([, { items }]) => items.length > 0).map(([file]) => file);
  await keepIfWhole(record, wasWritten, await namedFiles({ binder }, promises), pages);
}

/** The record of the files of one ingest. */
export interface IngestRecord {
  /**
   * Hears the files that the ingest takes in, right before it saves the project. Nothing is saved where the
   * record can't take its mark.
   */
  take(
    files: readonly string[],
    updated: readonly UpdatedFile[],
    texts: Pick<TextsIn, 'records'>,
  ): Promise<void>;
  /** Keeps those files, once the project is saved. */
  keep(): Promise<void>;
  /** Hears that an error stopped the ingest. A project that no save wrote then keeps its record. */
  stopped(): Promise<void>;
}

/**
 * The record of the files of an ingest into a project with a `.grimspec`.
 *
 * @param keeps - Whether the record keeps anything, as it does not for a dry run, and whether the items keep
 *   the paths of the files. Without them, it keeps only what the blocks of each file were.
 * @param unkept - Takes what stopped the write of the record.
 */
export function ingestRecord(
  place: WrittenPlace,
  { isKept, keepsPaths }: { isKept: boolean; keepsPaths: boolean },
  unkept: (failed: unknown) => void,
): IngestRecord {
  let taken: TakenIn | undefined;
  let blocks: TextsIn['records'] | undefined;
  return {
    async take(files, updated, { records }) {
      if (!isKept) {
        return;
      }
      blocks = records;
      taken = keepsPaths ? await takenIn(place, files, updated, records) : undefined;
      await markSaving(place, [...records.keys()]);
    },
    async keep() {
      if (taken !== undefined) {
        await keepCameIn(place, taken).catch(unkept);
      } else if (blocks !== undefined) {
        await keepUpdated(place, new Map(), blocks).catch(unkept);
      }
    },
    async stopped() {
      if (blocks !== undefined) {
        await endSaving(place).catch(unkept);
      }
    },
  };
}
