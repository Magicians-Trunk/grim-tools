/**
 * What git is in the middle of in a repository. A commit of a project then would take a conflict's
 * marks for its text, or end another operation part way, so it waits until that has ended.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import type { Repository } from '@magicians/git-repository';
import * as path from 'pathe';
import { pageTitles } from 'scriv-tools/git';
import { ProjectGitError } from './git-error.ts';
import type { ConflictChange, GitOperation, PagesInConflict } from './git-error.ts';
import { runGit } from './git-program.ts';

/** What git keeps in its folder while an operation is in progress, the one that others are part of first. */
const KEPT: readonly [file: string, operation: GitOperation][] = [
  ['rebase-merge', 'rebasing'],
  ['rebase-apply/applying', 'patching'],
  ['rebase-apply', 'rebasing'],
  ['MERGE_HEAD', 'merging'],
  ['CHERRY_PICK_HEAD', 'cherryPicking'],
  ['REVERT_HEAD', 'reverting'],
  ['BISECT_LOG', 'bisecting'],
];

/** The steps that are left of a cherry-pick or a revert of several commits, one on each line. */
const STEPS = 'sequencer/todo';

/** Each operation, in English. */
const NAMES: Record<GitOperation, string> = {
  merging: 'A merge',
  rebasing: 'A rebase',
  patching: 'A git am',
  cherryPicking: 'A cherry-pick',
  reverting: 'A revert',
  bisecting: 'A bisect',
};

/** The operation in progress in a repository, if any. */
async function operationIn(
  files: FileCalls,
  { gitdir }: Repository,
): Promise<GitOperation | undefined> {
  for (const [file, operation] of KEPT) {
    const isThere = await files.stat(path.join(gitdir, file)).then(
      () => true,
      () => false,
    );
    if (isThere) {
      return operation;
    }
  }
  const steps = await files.readFile(path.join(gitdir, STEPS), 'utf8').catch(() => undefined);
  if (steps === undefined) {
    return undefined;
  }
  return steps.startsWith('revert') ? 'reverting' : 'cherryPicking';
}

/** The stages of a file in conflict: the version both sides came from, the current side's and the other's. */
const [BASE, CURRENT, OTHER] = ['1', '2', '3'];

/** What the two sides did to a file in conflict, or nothing for one that a rename put there. */
function changeOf(stages: readonly string[]): ConflictChange | undefined {
  if (stages.includes(CURRENT) && stages.includes(OTHER)) {
    return 'both';
  }
  if (!stages.includes(BASE) || stages.length === 1) {
    return undefined;
  }
  return stages.includes(CURRENT) ? 'otherDeleted' : 'currentDeleted';
}

/** The files of a repository with a conflict that nobody has resolved, each once, with its stages. */
async function conflictsIn({ top }: Repository): Promise<Map<string, string[]>> {
  const { out } = await runGit(top, ['ls-files', '--unmerged', '-z']);
  const stages = new Map<string, string[]>();
  // Each entry is the mode, the object and the stage of the file, then its path after a tab.
  for (const [, stage, file] of out.matchAll(/(\d)\t([^\0]+)\0/g)) {
    stages.set(file!, [...(stages.get(file!) ?? []), stage!]);
  }
  return stages;
}

/** Each kind of conflict, in the order that the message gives them. */
const CHANGES: readonly ConflictChange[] = ['both', 'otherDeleted', 'currentDeleted'];

/** The pages that have a file in conflict, by what the two sides did to the file. */
async function pagesInConflict(
  repository: Repository,
  conflicts: ReadonlyMap<string, readonly string[]>,
): Promise<PagesInConflict[]> {
  const found: PagesInConflict[] = [];
  for (const change of CHANGES) {
    const files = [...conflicts].flatMap(([file, stages]) =>
      changeOf(stages) === change ? [file] : [],
    );
    const titles = await pageTitles(repository, files);
    if (titles.length > 0) {
      found.push({ change, titles });
    }
  }
  return found;
}

/** What to know of the pages with a conflict of one kind: which side alone each file holds. */
function pagesLine({ change, titles }: PagesInConflict, operation?: GitOperation): string {
  const pages = titles.join(', ');
  const [current, other] =
    operation === 'rebasing'
      ? ['the branch that you rebase onto', 'your own commit']
      : ['the current branch', 'the other side'];
  if (change === 'both') {
    return `Both sides changed these pages: ${pages}. Their files have no marks. They hold the side of ${current}, and git add keeps that side alone.`;
  }
  const [deleter, changer] = change === 'otherDeleted' ? [other, current] : [current, other];
  return `One side deleted files of these pages: ${pages}. It is ${deleter}. The files hold the changes of ${changer}. To keep a file, use git add. To delete it, use git rm.`;
}

/**
 * Stops where git is in the middle of something in a repository, or has a conflict.
 *
 * @param files - The computer's disk.
 * @param repository - The repository.
 * @throws {@link ProjectGitError} What is in progress, and what to do next.
 */
export async function refuseUnderWay(files: FileCalls, repository: Repository): Promise<void> {
  const operation = await operationIn(files, repository);
  const conflicts = await conflictsIn(repository);
  if (operation === undefined && conflicts.size === 0) {
    return;
  }
  const pages = await pagesInConflict(repository, conflicts);
  const said = [...conflicts.keys()].join('\n');
  const stop =
    operation === undefined
      ? `Git has a conflict in these files. Resolve it, then commit again:\n${said}`
      : `${NAMES[operation]} is in progress in ${repository.top}. Finish or abort it, then commit again.`;
  const words = [stop, ...pages.map((each) => pagesLine(each, operation))];
  throw new ProjectGitError(operation ?? 'conflicts', words.join('\n'), said, pages);
}
