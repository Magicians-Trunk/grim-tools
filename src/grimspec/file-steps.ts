/** The steps that a call makes on files in memory or on the disk: a write, a removal, and a list. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { dirname } from 'pathe';
import type { FileReads } from 'scriv-tools';

/** Writes a file, and makes the folders that it needs: a folder in memory is there only with a file in it. */
export const writeIn = (
  files: Pick<FileCalls, 'mkdir' | 'writeFile'>,
  file: string,
  bytes: Uint8Array,
): Promise<void> =>
  files.mkdir(dirname(file), { recursive: true }).then(() => files.writeFile(file, bytes));

/** Removes a file, if it is there. */
export const removeIn = (files: Pick<FileCalls, 'rm'>, file: string): Promise<void> =>
  files.rm(file, { force: true });

/** The codes of a list that finds no folder at its path: nothing is there, or a file. */
const NO_FOLDER = new Set(['ENOENT', 'ENOTDIR']);

/** No names for a folder that is not there. Any other failure again. */
function noneWithoutFolder(failed: unknown): string[] {
  if (!NO_FOLDER.has(String(Reflect.get(Object(failed), 'code')))) {
    throw failed;
  }
  return [];
}

/** The names in a folder. None where no folder is there. */
export const namesIn = (files: Pick<FileReads, 'readdir'>, folder: string): Promise<string[]> =>
  files.readdir(folder).catch(noneWithoutFolder);
