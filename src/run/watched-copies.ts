/** The watch of a run on copies: what its tools had no copy of, and which real files they changed. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import type { FileCopies } from './file-copies.ts';
import { afterRealChange } from './run-places.ts';
import { unnamedLines } from './unnamed-files.ts';

/** What the watch reads, and who hears of it. */
export interface CopiesWatch {
  /** Reads the real files, before the tools run and after. */
  fileSystem: FileCalls;
  /** The real output folder. With none, the run names no file there that the tools had no copy of. */
  output?: string | undefined;
  /** The full path that each compiled file really has, in that folder. */
  compiled: readonly string[];
  /** Takes each line that a person should know. */
  warn: (line: string) => void;
  /** Takes the line of each real file that changed. With none, `warn` does. */
  realChange?: ((line: string) => void) | undefined;
}

/**
 * Runs some of the tools of a run on copies. It then names each file that the tools had no copy of and
 * can look for by themselves, and each real file that changed, whether or not a tool failed.
 *
 * @param copies - The copies of the run.
 * @param watch - What it reads, and who hears of it.
 * @param work - What runs the tools.
 */
export async function watchedCopies<Result>(
  copies: Pick<FileCopies, 'copied' | 'realFiles'>,
  { fileSystem, output, compiled, warn, realChange = warn }: CopiesWatch,
  work: () => Promise<Result>,
): Promise<Result> {
  await copies.realFiles.changed();
  const [ended] = await Promise.allSettled([work()]);
  if (output !== undefined) {
    const copied = [...copies.copied().values()];
    (await unnamedLines(fileSystem, output, compiled, copied)).forEach((line) => warn(line));
  }
  const changed = await copies.realFiles.changed();
  changed.forEach((line) => realChange(line));
  if (ended.status === 'rejected') {
    throw changed.length === 0 ? ended.reason : afterRealChange(ended.reason);
  }
  return ended.value;
}
