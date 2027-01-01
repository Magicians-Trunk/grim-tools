/** The write of a new project, in the place of one that can be there. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { heldOnDisk, isThere, makeSteps, memoryFiles, nameBeside } from 'scriv-tools';
import type { FileStep } from 'scriv-tools';

/** The end of the name that a project has while a new one takes its place. */
const REPLACED = 'replaced';

/**
 * Writes a new project whole. The project that is there keeps another name until the new one is in
 * its place, and gets its own back where a write fails.
 */
export const writeNew = (
  fileSystem: FileCalls,
  dir: string,
  steps: readonly FileStep[],
  replaces: boolean,
): Promise<void> => heldOnDisk([dir], fileSystem, () => writeNow(fileSystem, dir, steps, replaces));

/** Writes a new project whole, as {@link writeNew} does, while no other process writes there. */
async function writeNow(
  fileSystem: FileCalls,
  dir: string,
  steps: readonly FileStep[],
  replaces: boolean,
): Promise<void> {
  const aside = path.join(path.dirname(dir), nameBeside(dir, REPLACED));
  if (replaces) {
    if (await isThere(fileSystem, aside)) {
      throw new Error(
        `${aside} is there, which an earlier run left when it stopped part way. It holds the project as it was. Move it to another place, then run the node again.`,
      );
    }
    await fileSystem.rename(dir, aside);
  }
  try {
    await makeSteps(memoryFiles(), fileSystem, steps);
  } catch (failed) {
    await fileSystem.rm(dir, { recursive: true, force: true });
    if (replaces) {
      await fileSystem.rename(aside, dir);
    }
    throw failed;
  }
  if (replaces) {
    await fileSystem.rm(aside, { recursive: true });
  }
}
