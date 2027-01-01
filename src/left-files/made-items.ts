/** The items that an ingest made, and whose text nothing else wrote since. */
import { itemTimes } from './item-times.ts';
import { readMade } from './written-record.ts';
import type { WrittenPlace } from './written-record.ts';

/**
 * The items that an ingest made, each with the time of its last write, but for one that something else wrote
 * since. A copy or a checkout of the project writes each item again, so it leaves none.
 */
export async function stillMade(place: WrittenPlace): Promise<Map<string, number>> {
  const made = await readMade(place);
  const times = await itemTimes(place.scriv, place.fileSystem);
  return new Map([...made].filter(([id, time]) => times.get(id) === time));
}

/**
 * The items that an ingest made, once a save took files in: those that it made now, and those that it
 * changed and that nothing else wrote before.
 *
 * @param now - The items that the ingest made, by ID.
 * @param changed - The items that it changed. The mark of the save left only those of the record that
 *   nothing else wrote.
 */
export async function madeSince(
  place: WrittenPlace,
  now: Iterable<string>,
  changed: Iterable<string> = [],
): Promise<Map<string, number>> {
  const made = await readMade(place);
  const times = await itemTimes(place.scriv, place.fileSystem);
  const again = [...now, ...[...changed].filter((id) => made.has(id))];
  const written = again.flatMap((id): [string, number][] => {
    const time = times.get(id);
    return time === undefined ? [] : [[id, time]];
  });
  return new Map([...made, ...written]);
}
