/**
 * The move of a project into the `.grimspec` that is to hold it, where a Make Project node made the
 * `.scriv` alone before.
 */
import * as path from 'pathe';
import { heldOnDisk, openProject, textBytes } from 'scriv-tools';
import type { SaveResult } from 'scriv-tools';
import { writeIn } from '../grimspec/file-steps.ts';
import { GRIMSPEC_IGNORES, ownFilesIgnored } from '../grimspec/kept-files.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import type { WrittenPlace } from '../left-files/written-record.ts';
import { reasonOf } from '../run/tools.ts';
import { keepMoved } from './changed-project.ts';
import { movesIn } from './made-place.ts';
import type { MadeRun } from './made-place.ts';

/** What to say where the record of the project could not be written, once the project is. */
export const unkeptMade = (failed: unknown): string =>
  `The node could not keep a record of the project, so its next run counts the project as changed by something else: ${reasonOf(failed)}`;

/** Stops where the project that is to move is a link, since a move takes only the link. */
export async function refuseLink({ made: { scriv }, fileSystem }: MadeRun): Promise<void> {
  if ((await fileSystem.lstat(scriv)).isSymbolicLink()) {
    const to = await fileSystem.realpath(scriv);
    throw new Error(
      `${scriv} is a link to ${to}, so the node can't move it into a .grimspec. Give the Make Project node a path beside ${to}.`,
    );
  }
}

/**
 * Moves the project into its new `.grimspec`. Where a step fails, the project goes back to its place,
 * and no `.grimspec` stays.
 *
 * @returns The place of the project in the `.grimspec`.
 */
async function moveIn({ made: { scriv, grimspec }, fileSystem }: MadeRun): Promise<ProjectPlace> {
  const project = grimspec!;
  const inside = path.join(project, path.basename(scriv));
  try {
    await writeIn(
      fileSystem,
      path.join(project, GRIMSPEC_IGNORES),
      textBytes(ownFilesIgnored('')!),
    );
    await heldOnDisk([scriv, project], fileSystem, () => fileSystem.rename(scriv, inside));
  } catch (failed) {
    await fileSystem.rm(project, { recursive: true, force: true });
    throw failed;
  }
  return { scriv: inside, grimspec: project };
}

/** What a run wrote and removed, once the project is in its place. */
interface Placed {
  made: ProjectPlace;
  written: string[];
  removed: string[];
  said: string[];
}

/** Moves the project into the `.grimspec` that is to hold it, with its record, where it is beside it. */
export async function placed(
  run: MadeRun,
  { written, removed }: SaveResult,
  place: WrittenPlace | undefined,
): Promise<Placed> {
  const { made, fileSystem } = run;
  if (!movesIn(made)) {
    return { made, written, removed, said: [] };
  }
  const now = await moveIn(run);
  const unkept = place && (await keepMoved(place, now.scriv).catch(unkeptMade));
  const { files } = await openProject(now.scriv, fileSystem);
  return {
    made: now,
    written: [path.join(now.grimspec!, GRIMSPEC_IGNORES), ...files.stamps().keys()],
    removed: [made.scriv],
    said: [
      `The node moves ${made.scriv} into ${now.grimspec}.`,
      ...(unkept === undefined ? [] : [unkept]),
    ],
  };
}
