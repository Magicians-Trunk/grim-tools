/** The files that a run names, where a file that the run made stands for a real one. */
import type { NamedFile } from './tool-files.ts';

/**
 * How a run names a file: a word of the run leads to it, it is a format's script, or its name alone
 * stands in a text of the run.
 */
export type Found = 'led' | 'script' | 'named';

/**
 * The files that a run names, each by a real path of its own. A file that the run made stands for the
 * real one at the path that it takes. Where the run leads to that one too, each counts: the run's own
 * file then has the path that it has in the run.
 *
 * @param found - Each file by its real path, or a file that the run made by its path in the run.
 * @param led - The real path of each file that the run leads to, not by a name in its text alone.
 * @param isMade - Whether the run made the file at a path.
 */
export function apartFiles(
  found: ReadonlyMap<string, NamedFile>,
  led: ReadonlySet<string>,
  isMade: (at: string) => boolean,
): NamedFile[] {
  const made = [...found].filter(([at]) => isMade(at)).map(([, { real }]) => real);
  const taken = new Set(led);
  const files: NamedFile[] = [];
  for (const [at, file] of found) {
    if (isMade(at)) {
      files.push(taken.has(file.real) ? { ...file, real: at } : file);
      taken.add(file.real);
    } else if (led.has(at) || !made.includes(at)) {
      files.push(file);
    }
  }
  return files;
}
