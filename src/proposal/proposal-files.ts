/** The files of a project's proposals, in the `proposals/` folder of the `.grimspec` that keeps them. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import {
  MARKS_EXTENSION,
  PROPOSAL_EXTENSION,
  proposalFile,
  PROPOSALS_FOLDER,
} from '../grimspec/grimspec-format.ts';

/**
 * When each proposal came about, as its file says: the time of the file's creation, which a patch with
 * no `Date:` of its own goes by.
 *
 * @param files - The file system that holds the `.grimspec`.
 * @param grimspec - The `.grimspec`.
 * @returns Each proposal's name with its file's creation time in milliseconds. None where the folder
 *   isn't there.
 */
export async function proposalTimes(
  files: Pick<FileCalls, 'readdir' | 'stat'>,
  grimspec: string,
): Promise<[string, number][]> {
  const folder = path.join(grimspec, PROPOSALS_FOLDER);
  const names = await files.readdir(folder).catch(() => []);
  const patches = names.filter((name) => name.endsWith(PROPOSAL_EXTENSION));
  return Promise.all(
    patches.map(async (name): Promise<[string, number]> => [
      name.slice(0, -PROPOSAL_EXTENSION.length),
      (await files.stat(path.join(folder, name))).birthtimeMs,
    ]),
  );
}

/** Whether a file is there. */
const isThere = (files: Pick<FileCalls, 'access'>, file: string) =>
  files.access(file).then(
    () => true,
    () => false,
  );

/** The name that a proposal takes from the patch that a person chose: its file's, with no extension. */
export const chosenName = (chosen: string): string => path.basename(chosen, path.extname(chosen));

/**
 * Copies a patch into the `proposals/` folder of a `.grimspec`, under its own name where no proposal
 * has it, and otherwise under the first free name after it: `fix.patch`, then `fix 2.patch`. A name
 * whose marks are still there is not free, so a copy never takes another proposal's marks.
 *
 * @param files - The file system that holds both.
 * @param grimspec - The `.grimspec`.
 * @param chosen - The patch, from anywhere.
 * @returns The proposal's name, its file's name without `.patch`.
 */
export async function copyProposal(
  files: Pick<FileCalls, 'access' | 'constants' | 'copyFile' | 'mkdir'>,
  grimspec: string,
  chosen: string,
): Promise<string> {
  const base = chosenName(chosen);
  const folder = path.join(grimspec, PROPOSALS_FOLDER);
  await files.mkdir(folder, { recursive: true });
  for (let count = 1; ; count += 1) {
    const name = count === 1 ? base : `${base} ${count}`;
    if (await isThere(files, path.join(folder, `${name}${MARKS_EXTENSION}`))) {
      continue;
    }
    try {
      await files.copyFile(
        chosen,
        path.join(grimspec, proposalFile(name)),
        files.constants.COPYFILE_EXCL,
      );
      return name;
    } catch (failed) {
      if (Reflect.get(Object(failed), 'code') !== 'EEXIST') {
        throw failed;
      }
    }
  }
}
