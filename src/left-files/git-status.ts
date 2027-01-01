/** The status that git gives files of a folder, by one look at the repository that holds it. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { openRepository } from '@magicians/git-repository';
import { worktreeStatus } from '@magicians/git-repository/worktree-status';
import * as path from 'pathe';

/**
 * Whether git has each of some files committed as it is on the disk, so that nobody loses it.
 *
 * @param files - The files, by their paths from the folder.
 * @returns The answer for each file that git tracks or does not ignore. None where no repository holds
 *   the folder.
 */
export async function statusIn(
  fileSystem: FileCalls,
  folder: string,
  files: readonly string[],
): Promise<ReadonlyMap<string, boolean> | undefined> {
  const repository = await openRepository(folder, fileSystem);
  if (repository === undefined) {
    return undefined;
  }
  const { inside } = repository;
  const rows = await worktreeStatus(repository, {
    filepaths: files.map((file) => path.join(inside, file)),
  });
  return new Map(
    rows.map(([file, head, onDisk]) => [path.relative(inside, file), head === 1 && onDisk === 1]),
  );
}
