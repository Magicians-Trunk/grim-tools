/** The scripts of the compile formats that a `.grimspec` keeps, in the files that a project holds. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import type { MemoryFiles } from 'scriv-tools';
import { SCRIPTS_FOLDER } from './grimspec-format.ts';

/** The folder that holds the scripts of a `.grimspec`. */
export const scriptsIn = (grimspec: string) => path.join(grimspec, SCRIPTS_FOLDER);

/**
 * Takes each script that a `.grimspec` keeps into a project's files in memory, as it is now, so that a
 * run on copies can copy it. A link counts for nothing, since no run takes one (see:
 * `refuseLinkedScripts`).
 *
 * @param files - The project's files in memory.
 * @param grimspec - The `.grimspec`.
 * @param fileSystem - Where it is.
 */
export async function takeInScripts(
  files: Pick<MemoryFiles, 'takeIn'>,
  grimspec: string,
  fileSystem: Pick<FileCalls, 'lstat' | 'readdir' | 'readFile'>,
): Promise<void> {
  const folder = scriptsIn(grimspec);
  const found = await fileSystem.lstat(folder).catch(() => undefined);
  if (!found?.isDirectory()) {
    return;
  }
  const entries = await fileSystem.readdir(folder, { withFileTypes: true });
  for (const { name } of entries.filter((entry) => entry.isFile())) {
    const file = path.join(folder, name);
    files.takeIn(file, await fileSystem.readFile(file));
  }
}

/**
 * The full path of each script of a `.grimspec` in the files that hold it. The files of a commit hold
 * a linked `scripts/` folder as a file, whose read says that it is a link.
 *
 * @param files - The files in memory.
 * @param grimspec - The `.grimspec`.
 */
export const scriptsHeld = (
  files: Pick<MemoryFiles, 'all' | 'unread'>,
  grimspec: string,
): string[] =>
  [...files.all().keys(), ...files.unread()].filter((file) =>
    [file, path.dirname(file)].includes(scriptsIn(grimspec)),
  );
