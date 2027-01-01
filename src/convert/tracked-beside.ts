/** The `.grimspec` folders beside a `.scriv` that track it, for a caller that was given none. */
import { isGrimSpecFolder } from '../grimspec/grimspec-format.ts';
import { isFolder, placeOf } from '../grimspec/scriv-list.ts';
import { trackedBy } from '../grimspec/track-scriv.ts';
import { isSamePlace } from '../run/real-paths.ts';
import type { ConvertFiles } from './convert-files.ts';

/** Whether a `.grimspec` tracks a `.scriv`. One whose list does not read tracks none. */
async function tracks(at: ConvertFiles, grimspec: string, root: string) {
  for (const entry of await trackedBy(at, grimspec).catch(() => [])) {
    if (await isSamePlace(at.files, await placeOf(at, grimspec, entry), root)) {
      return true;
    }
  }
  return false;
}

/**
 * Each `.grimspec` in the folder of a `.scriv` that tracks it. It looks in no other folder.
 *
 * @param at - Where the project is.
 * @param root - The `.scriv`.
 * @returns The path of each.
 */
export async function trackersBeside(at: ConvertFiles, root: string): Promise<string[]> {
  const { files, paths } = at;
  const folder = paths.dirname(root);
  const found: string[] = [];
  for (const name of (await files.readdir(folder)).filter(isGrimSpecFolder)) {
    const grimspec = paths.join(folder, name);
    if ((await isFolder(at, grimspec)) && (await tracks(at, grimspec, root))) {
      found.push(grimspec);
    }
  }
  return found;
}
