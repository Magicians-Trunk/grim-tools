/**
 * The project that a command names, with the `.grimspec` that keeps GrimSpec's files for it: around
 * the `.scriv`, or beside it, where `--grimspec` gives it.
 */
import * as path from 'pathe';
import { disk } from '@magicians/filesystem/disk';
import { UsageError } from '@magicians/command-line/errors';
import { pathInput, quoted } from 'scriv-tools/cli';
import { GrimSpecContentsError, NotTrackedError } from '../grimspec/grimspec-format.ts';
import { projectPlace } from '../grimspec/project-place.ts';
import { ScrivListFileError } from '../grimspec/track-scriv.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';

/** The project that a command acts on, and the `.grimspec` beside it. */
export const projectArgs = {
  project: {
    type: 'positional',
    description: 'The project: its .grimspec or .scriv folder, or the .scrivx file in the .scriv.',
    required: true,
  },
  grimspec: {
    type: 'string',
    valueHint: 'folder',
    description:
      'The .grimspec beside a .scriv that tracks it, for a .scriv in no .grimspec. The command writes nothing of it into the .scriv.',
  },
} as const;

/** The input of `--grimspec`. */
export const besideInput = { grimspec: pathInput.optional() };

/** What a command line gives of the project. */
export interface ProjectGiven {
  /** The project, as given. */
  project: string;
  /** The `.grimspec` beside it, where the command line gives one. */
  grimspec?: string | undefined;
}

/**
 * The four choices for a `.scriv` with no `.grimspec`, for the error of a command that needs one:
 * the command that converts it, and the other three that GrimSpec offers.
 */
export const FOUR_CHOICES =
  'If the .scriv has no .grimspec, grim-tools project convert puts it in a new one. ' +
  'GrimSpec has the other choices. ' +
  'In a .grimspec Beside It makes a .grimspec beside the .scriv. ' +
  'In a .grimspec You Choose… connects the .scriv to a .grimspec that is there already. ' +
  'For This Session Only keeps no files, so this command has no .grimspec to use.';

/**
 * How a command line names one project of a `.grimspec`: with `--grimspec` where it is beside it.
 * Each path is quoted for a shell.
 */
const namedIn = (grimspec: string, scriv: string) =>
  path.dirname(scriv) === grimspec
    ? `  ${quoted(scriv)}`
    : `  ${quoted(scriv)} --grimspec ${quoted(grimspec)}`;

/**
 * The place of the project that a command line names.
 *
 * @param given - The project and the `.grimspec` beside it, as given.
 * @returns The `.scriv`, and its `.grimspec` if it has one.
 * @throws UsageError When a `.grimspec` has more than one project, with how to give each, or
 *   `--grimspec` names a folder that does not keep the project's files.
 * @throws What the file system gave, where it refused a read of the list of a `.grimspec`.
 */
export async function placeAt({ project, grimspec }: ProjectGiven): Promise<ProjectPlace> {
  try {
    return await projectPlace(project, disk, grimspec);
  } catch (error) {
    if (error instanceof ScrivListFileError) {
      throw error.cause;
    }
    if (error instanceof NotTrackedError) {
      throw new UsageError(error.message, ['grimspec']);
    }
    if (error instanceof GrimSpecContentsError && error.projects.length > 0) {
      const each = error.projects.map((scriv) => namedIn(error.grimspec, scriv)).join('\n');
      throw new UsageError(
        `${error.grimspec} has more than one Scrivener project, and the command takes one. Give one of these:\n${each}`,
        ['project'],
      );
    }
    throw error;
  }
}
