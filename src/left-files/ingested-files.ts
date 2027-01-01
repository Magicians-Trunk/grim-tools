/** The files that an ingest took in, as the record of the written files keeps them. */
import { madeSince } from './made-items.ts';
import { hashOf } from '../run/hash-of.ts';
import { readWritten, withRecord, writeWritten } from './written-record.ts';
import type { WrittenPlace } from './written-record.ts';

/** A file that an ingest took in. */
export interface IngestedFile {
  /** The bytes that it came in with. */
  bytes: Uint8Array;
  /** The items that the ingest made from it, by ID, as `madeItems` gives them. */
  items: readonly string[];
}

/**
 * Keeps the files that an ingest took in, so that a later compile can offer one that no page writes. A
 * file that made no item changed items of the project, so the record keeps what it has of that file.
 *
 * @param place - The folder that the ingest read, and where the record is.
 * @param files - The files that came in, by their paths from the folder.
 */
export const keepIngested = (
  place: WrittenPlace,
  files: ReadonlyMap<string, IngestedFile>,
): Promise<void> => withRecord(place, () => addIngested(place, files));

/** Does what {@link keepIngested} does, while no other process writes the record. */
async function addIngested(
  place: WrittenPlace,
  files: ReadonlyMap<string, IngestedFile>,
): Promise<void> {
  const record = await readWritten(place);
  for (const [file, { bytes, items }] of files) {
    if (items.length > 0) {
      record.set(file, { hash: await hashOf(bytes), items: [...items] });
    }
  }
  const made = await madeSince(
    place,
    [...files.values()].flatMap(({ items }) => items),
  );
  await writeWritten(place, record, { last: 'whereNone', made });
}
