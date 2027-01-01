/**
 * `grimspec propose`: a copy's edits to a project, kept as a git patch in the `proposals/` folder
 * of its `.grimspec`, for an editor to go through. It never changes the project itself. A `.scriv`
 * with no `.grimspec` keeps no proposals.
 */
import * as path from 'node:path';
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import { heldOnDisk, sameBytes } from 'scriv-tools';
import { disk } from '@magicians/filesystem/disk';
import { worktreeTop } from '@magicians/git-repository';
import {
  defineInputCommand,
  isOnDisk,
  previewing,
  previewingInput,
  projectAt,
  tell,
  writeOnDisk,
  wrote,
} from 'scriv-tools/cli';
import { z } from 'zod';
import { proposalFile } from '../grimspec/grimspec-format.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import type { PatchFile } from '../proposal/patch-types.ts';
import { patchFile, writePatch } from '../proposal/patch-write.ts';
import { changedSinceLines, filesUnder, writtenSince } from './copied-files.ts';
import { besideInput, FOUR_CHOICES, placeAt, projectArgs } from './opened.ts';

/** A proposal's name: letters, digits, dots, dashes and underscores, as a file name keeps them. */
const NAME = /^[\w.-]+$/;

const read = async (file: string | undefined) =>
  file === undefined ? undefined : new Uint8Array(await disk.readFile(file));

/** Where a patch names a project's files from: its repository's root, or else from its own folder's name. */
async function placeOf(dir: string): Promise<string> {
  const top = await worktreeTop(dir);
  const real = await disk.realpath(dir);
  return top === undefined
    ? path.basename(real)
    : path
        .relative(await disk.realpath(top), real)
        .split(path.sep)
        .join('/');
}

/**
 * The patch that makes a copy's edits on the project: each file that differs, with paths from the
 * project's repository's root.
 *
 * @param projectDir - The project's `.scriv` folder.
 * @param copyDir - The copy's.
 * @returns Each file's part of the patch, in path order, and the paths in the project of those that
 *   changed there after the copy was made.
 */
async function proposedFiles(projectDir: string, copyDir: string) {
  const was = await filesUnder(projectDir, 'project');
  const now = await filesUnder(copyDir, 'copy');
  const place = await placeOf(projectDir);
  const paths = [...new Set([...was.keys(), ...now.keys()])].toSorted();
  const files: PatchFile[] = [];
  const differing: string[] = [];
  for (const inside of paths) {
    const [before, after] = [await read(was.get(inside)), await read(now.get(inside))];
    if (!before || !after || !sameBytes(before, after)) {
      files.push(patchFile(`${place}/${inside}`, before, after));
      differing.push(inside);
    }
  }
  return { files, since: await writtenSince(differing, was, now) };
}

/**
 * The `.grimspec` that keeps a project's proposals.
 *
 * @throws UsageError When the project is a `.scriv` with no `.grimspec`, which keeps none.
 */
function grimspecOf({ grimspec }: ProjectPlace, given: string): string {
  if (grimspec === undefined) {
    throw new UsageError(
      `${given} is in no .grimspec, and a proposal needs one. Give --grimspec with the .grimspec beside the .scriv that tracks it. ${FOUR_CHOICES}`,
      ['project', 'grimspec'],
    );
  }
  return grimspec;
}

/** The arguments of `grimspec propose`. */
const proposeArgs = {
  ...projectArgs,
  copy: {
    type: 'positional',
    description: 'The copy of the project that has the edits.',
    required: true,
  },
  name: {
    type: 'string',
    description: 'The name of the proposal: letters, digits, dots, dashes and underscores.',
    required: true,
  },
  subject: {
    type: 'string',
    valueHint: 'line',
    description:
      'One line that tells what the proposal does. GrimSpec uses it in the commit message. If you do not give it, the line is the name of the proposal.',
  },
  ...previewing,
} satisfies ArgsDef;

/** The whole input of `grimspec propose`. */
const proposeInput = z.object({
  project: z.string(),
  ...besideInput,
  copy: z.string(),
  name: z.string().regex(NAME, 'it takes only letters, digits, dots, dashes and underscores'),
  subject: z.string().optional(),
  ...previewingInput,
});

/** Stops where a proposal has the name already. */
async function refuseTakenName(target: string, name: string): Promise<void> {
  if (await isOnDisk(target)) {
    throw new UsageError(
      `There is already a proposal with the name ${name}: ${target}. Give a different --name.`,
      ['name'],
      EXIT.alreadyThere,
    );
  }
}

/** Runs `grimspec propose` on its input. */
async function runPropose(
  _context: CommandContext<typeof proposeArgs>,
  input: z.infer<typeof proposeInput>,
) {
  const place = await placeAt(input);
  const grimspec = grimspecOf(place, input.project);
  const project = await projectAt(place.scriv);
  const copy = await projectAt((await placeAt({ project: input.copy })).scriv);
  if (copy.identifier !== project.identifier) {
    throw new UsageError(`${input.copy} is a different project, not a copy of ${input.project}.`, [
      'copy',
    ]);
  }
  const target = path.join(grimspec, proposalFile(input.name));
  await refuseTakenName(target, input.name);
  const { files, since } = await proposedFiles(project.dir, copy.dir);
  if (files.length === 0) {
    throw new UsageError(`${input.copy} has no changes to ${input.project}.`, ['copy']);
  }
  const patch = writePatch({ subject: input.subject ?? input.name, files });
  if (!input['dry-run']) {
    await heldOnDisk([project.dir, grimspec], disk, async () => {
      await refuseTakenName(target, input.name);
      await writeOnDisk(target, patch);
    });
  }
  const warnings = await changedSinceLines(since, project, copy);
  tell({ ...wrote([target]), warnings }, input);
}

export const propose = defineInputCommand({
  name: 'grim-tools grimspec propose',
  meta: {
    description:
      'Keep the edits that a copy makes to a project as a git patch, and print the path of the patch. ' +
      'The patch is proposals/<name>.patch in the .grimspec, and GrimSpec shows it in Proposed Changes. ' +
      'The files of the project do not change. ' +
      'Where the project changed after the copy was made, the proposal takes those changes back too, and the command names their documents. ' +
      'A link in the project or the copy stops the command. A .scriv with no .grimspec keeps no proposals, so the command stops on one with exit code 2.',
  },
  args: proposeArgs,
  input: proposeInput,
  run: runPropose,
});
