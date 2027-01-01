/** A file as git last committed it, for the config that an uncompile gives a tool. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { at, openRepository } from '@magicians/git-repository';
import { Errors, readBlob, resolveRef } from 'isomorphic-git';
import * as path from 'pathe';
import type { CommittedReader } from './output-files.ts';

/** Nothing, where no such commit is there, or it has no file of that path. Throws any other error. */
export function noneThere(failed: unknown): undefined {
  if (!(failed instanceof Errors.NotFoundError || failed instanceof Errors.ObjectTypeError)) {
    throw failed;
  }
  return undefined;
}

/**
 * Gives what reads the bytes of a file at the last commit of the repository that it is in, or at the
 * commit given. The read gives nothing where no repository holds the file, or the commit does not.
 *
 * @param fileSystem - The file system that holds the repository.
 * @param commit - The commit, by its full ID.
 */
export const committedReader =
  (fileSystem: FileCalls, commit?: string): CommittedReader =>
  async (file) => {
    const repository = await openRepository(path.dirname(file), fileSystem);
    if (repository === undefined) {
      return undefined;
    }
    const oid = commit ?? (await resolveRef({ ...at(repository), ref: 'HEAD' }).catch(noneThere));
    if (oid === undefined) {
      return undefined;
    }
    const filepath = path.join(repository.inside, path.basename(file));
    const found = await readBlob({ ...at(repository), oid, filepath }).catch(noneThere);
    return found?.blob;
  };
