/** Both sides of some files of a project, by their bytes. */
import { sameBytes } from 'scriv-tools';
import type { MadeFiles } from 'scriv-tools';
import { inWindow } from '../grimspec/kept-files.ts';
import type { OpenProject } from './open-project.ts';

/** The bytes of some files of a project, by their paths in it. None for a file that is not there. */
export type FileSide = ReadonlyMap<string, Uint8Array | undefined>;

/** Whether each file is as one side has it. */
export async function areAsIn(
  { project, files }: Pick<OpenProject, 'project' | 'files'>,
  side: FileSide,
): Promise<boolean> {
  const there = files.stamps();
  for (const [name, bytes] of side) {
    const file = inWindow(project.dir, name);
    if (!sameBytes(there.has(file) ? await files.promises.readFile(file) : undefined, bytes)) {
      return false;
    }
  }
  return true;
}

/** The files that a look at the compiled files made, on both sides. */
export const madeSides = ({
  written,
  removed,
  was,
}: MadeFiles): Record<'was' | 'now', FileSide> => ({
  was: new Map(was),
  now: new Map([...written, ...removed.map((file): [string, undefined] => [file, undefined])]),
});
