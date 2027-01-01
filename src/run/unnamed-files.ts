/**
 * The files of the real output folder that a tool can find by itself, such as a formatter's config or
 * the list of the files that it ignores. No node names them, so a run on copies has none of them, and
 * says so.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { folded } from './file-names.ts';
import { shownText } from './tool-lines.ts';

/** The name of a file that a tool looks for by itself: one that starts with a dot, or a known config. */
const LOOKED_FOR = /^\.|^package\.json$|^(?:dprint|biome)\.jsonc?$|\.config\.[^.]+$/;

/** The files with a dot that no tool of a compile reads: most of git's own, and the Finder's. */
const NOT_READ = /^\.git(?!ignore$)|^\.DS_Store$/;

/** Each folder from the output folder down to one of these files. */
function foldersOf(output: string, files: readonly string[]): string[] {
  const folders = new Set([output]);
  for (const file of files) {
    for (let at = path.dirname(file); !folders.has(at); at = path.dirname(at)) {
      folders.add(at);
    }
  }
  return [...folders].toSorted();
}

/**
 * A line for each folder of the output that holds files which a tool can look for by itself, and gets
 * no copy of. It gives their names, and nothing that they hold.
 *
 * @param fileSystem - Where the folder is.
 * @param output - The real output folder.
 * @param files - The full path of each compiled file, in that folder.
 * @param copied - The real path of each file that the run copied.
 */
export async function unnamedLines(
  fileSystem: Pick<FileCalls, 'readdir' | 'realpath'>,
  output: string,
  files: readonly string[],
  copied: readonly string[],
): Promise<string[]> {
  const taken = new Set(copied.map(folded));
  const lines: string[] = [];
  for (const folder of foldersOf(output, files)) {
    // The first compile makes the folder, so it can be missing.
    const real = await fileSystem.realpath(folder).catch(() => undefined);
    const entries =
      real === undefined ? [] : await fileSystem.readdir(real, { withFileTypes: true });
    const names = entries
      .filter((entry) => !entry.isDirectory())
      .map(({ name }) => name)
      .filter((name) => LOOKED_FOR.test(name) && !NOT_READ.test(name))
      .filter((name) => !taken.has(folded(path.join(real!, name))))
      .toSorted();
    if (names.length > 0) {
      lines.push(
        `The tools get no copy of these files of ${shownText(folder)}: ${names.map(shownText).join(', ')}. A tool can look for them by itself. To copy one, name it in the node.`,
      );
    }
  }
  return lines;
}
