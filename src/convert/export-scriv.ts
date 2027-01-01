/** Export as Scrivener Project: a copy of a project's `.scriv` alone, in a new folder. */
import { heldOnDisk, inAnyCase } from 'scriv-tools';
import { grimspecAround } from '../grimspec/grimspec-format.ts';
import { isIn, realPath } from '../run/real-paths.ts';
import { copyWhole, refuseLinks, refuseTaken, takeAway } from './convert-files.ts';
import type { ConvertFiles, CopyAsked } from './convert-files.ts';
import { ConvertError } from './convert-words.ts';
import { namesPlaces, newRun, stagedName } from './run-names.ts';

/** What an export takes. */
export interface ExportAsked extends CopyAsked {
  /** The project's `.scriv`. */
  root: string;
  /** Where the copy goes. A name with no `.scriv` gets it. */
  to: string;
  /** The `.grimspec` beside the `.scriv` that keeps its files, if one does. */
  beside?: string | undefined;
}

/**
 * Where an export puts its copy, once nothing stops it. It writes nothing.
 *
 * @param at - Where the project is.
 * @param asked - The project, and the place of the copy.
 * @returns The copy's path.
 * @throws {@link ConvertError} When the place is the project itself or in it, or in its `.grimspec`,
 *   which holds one project. Also when something is there, or the project has a link that leads to no
 *   file or out of the project.
 */
export async function checkExport(
  at: ConvertFiles,
  { root, to, beside, words }: ExportAsked,
): Promise<string> {
  const { files, paths } = at;
  const ending = paths.extname(root);
  const copy = inAnyCase(paths.extname(to), ending) ? to : `${to}${ending}`;
  const [real, place] = [await realPath(files, root), await realPath(files, copy)];
  if (isIn(real, place)) {
    const name = paths.basename(root);
    throw new ConvertError('intoItself', words.intoItself({ copy, name, path: root }));
  }
  const grimspec = grimspecAround([root, real], paths) ?? beside;
  if (grimspec !== undefined && isIn(await realPath(files, grimspec), place)) {
    throw new ConvertError('intoGrimspec', words.intoGrimspec({ copy, grimspec }));
  }
  await refuseTaken(at, copy, words);
  await refuseLinks(at, root, words);
  return copy;
}

/**
 * Writes a copy of a project's `.scriv` to a new folder, with none of what a `.grimspec` keeps
 * beside it, and without Scrivener's lock. The project stays as it is. The copy has its name only
 * once it is whole.
 *
 * @param at - Where the project is.
 * @param asked - The project, and the place of the copy.
 * @returns The copy's path.
 * @throws {@link ConvertError} As `checkExport`.
 * @throws `ProjectBusyError` When another process still writes the project after some seconds.
 * @throws What the file system gave, where it refused a step. Nothing of the copy stays.
 */
export async function exportScriv(at: ConvertFiles, asked: ExportAsked): Promise<string> {
  const copy = await checkExport(at, asked);
  const run = newRun();
  const staged = stagedName(copy, run);
  try {
    return await heldOnDisk([asked.root, copy], at.files, async () => {
      await copyWhole(at, asked.root, staged, asked);
      asked.stop?.throwIfAborted();
      await refuseTaken(at, copy, asked.words);
      await at.files.rename(staged, copy);
      return copy;
    });
  } catch (failed) {
    // What stopped the export is what its caller hears.
    await takeAway(at, staged).catch(() => undefined);
    throw namesPlaces(failed, run);
  }
}
