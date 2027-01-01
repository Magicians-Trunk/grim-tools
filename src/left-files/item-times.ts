/** When something last wrote the text of each item, as the disk has it. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { isThere } from 'scriv-tools';

/** The folder of a `.scriv` that has a folder for each item, by its ID. */
export const ITEMS_FOLDER = 'Files/Data';

/** The file of an item's text, in its folder. */
export const ITEM_TEXT = 'content.rtf';

/**
 * The time of the last change of each item's text file, by the ID of the item, in milliseconds. The system
 * sets it, also where a copy keeps the time of the write.
 *
 * @param scriv - The `.scriv`.
 */
export async function itemTimes(
  scriv: string,
  fileSystem: FileCalls,
): Promise<Map<string, number>> {
  const items = path.join(scriv, ITEMS_FOLDER);
  if (!(await isThere(fileSystem, items))) {
    return new Map();
  }
  const timed = async (id: string): Promise<[string, number][]> => {
    const text = path.join(items, id, ITEM_TEXT);
    return (await isThere(fileSystem, text)) ? [[id, (await fileSystem.stat(text)).ctimeMs]] : [];
  };
  const folders = (await fileSystem.readdir(items, { withFileTypes: true })).filter((each) =>
    each.isDirectory(),
  );
  return new Map((await Promise.all(folders.map(({ name }) => timed(name)))).flat());
}
