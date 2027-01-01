/**
 * A proposal of the changes to the compiled files that a person chose. The look's own process makes the
 * changes on a copy of the project, and the open project keeps what they do to its files as a patch. The
 * project stays as it is.
 */
import { PROPOSAL_EXTENSION } from '../grimspec/grimspec-format.ts';
import { patchFile, writePatch } from './patch-write.ts';
import type { MadeFiles } from 'scriv-tools';
import type { Patch } from './patch-types.ts';
import { areAsIn, madeSides } from './file-sides.ts';
import { changesOf } from './proposal-changes.ts';
import type { ProposalChange } from './proposal-changes.ts';
import { proposed } from './proposal-merge.ts';
import { forgetFirstRead, keepProposalIn, placeOf } from './proposal-reading.ts';
import type { OpenProject } from './open-project.ts';

/** The name of the file of such a proposal, without its ending. */
const NAME = 'changed-files';

/** The folder of the snapshots, which the review of a proposal takes no part of. */
const SNAPSHOTS = 'Snapshots/';

/** What a proposal says of itself. */
export interface ProposalWords {
  /** One line that says what the proposal does. */
  subject: string;
  /** Its date, as `git format-patch` writes one. */
  date: string;
  /** The project's folder, by its path from the top of the repository, which the patch names files by. */
  inRepository: string;
}

/** The sets of changes that go in only together, each once, by the changes' keys. */
const setsOf = (changes: readonly ProposalChange[]): string[][] =>
  changes
    .filter(({ key, together }) => together?.every((other) => key < other))
    .map(({ key, together }) => [key, ...together!]);

/**
 * Keeps the changes that a look made as a proposal beside the others, under the first free name.
 *
 * @returns The proposal's name.
 * @throws Error When one of the files is not as the look read it, when the changes leave the project as
 *   it is, or when the review can't read the proposal. No proposal is kept then.
 */
export async function proposeBroughtIn(
  open: OpenProject,
  made: MadeFiles,
  { subject, date, inRepository }: ProposalWords,
): Promise<string> {
  const { was: before, now: after } = madeSides(made);
  if (!(await areAsIn(open, before))) {
    throw new Error(open.proposals.words.changedSince);
  }
  const files = [...after.keys()]
    .filter((file) => !file.startsWith(SNAPSHOTS))
    .toSorted()
    .map((file) => patchFile(`${inRepository}/${file}`, before.get(file), after.get(file)));
  const patch: Patch = { subject, date, files };
  const name = await keepProposalIn(open, NAME, writePatch(patch));
  const place = placeOf(open, name, PROPOSAL_EXTENSION);
  try {
    // The merge keeps the files that the proposal starts from, so it still fits after a later edit.
    const merge = await proposed(open, name, new Map());
    const changes = await changesOf(open, merge, made.moves);
    const together = setsOf(changes);
    await open.proposals.writeFile(open.files.promises, place, writePatch({ ...patch, together }));
  } catch (failed) {
    await open.proposals.removeFile(open.files.promises, place);
    // The next proposal takes the name, and starts from files of its own.
    forgetFirstRead(open, name);
    throw failed;
  }
  return name;
}
