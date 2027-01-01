/**
 * The commit of a project's own changes, by the git program, so that the hooks of the repository run
 * and git signs it as the person set it to. Nothing else in the repository goes in, and what the
 * person staged of other files stays staged.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { at, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import type { Identity } from '@magicians/git-repository/identity';
import type { ProgramRun } from '@magicians/git-repository/program';
import { currentBranch } from 'isomorphic-git';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import { hasIdentity, keepIdentity, refuseNoIdentity } from './commit-identity.ts';
import { ProjectGitError } from './git-error.ts';
import { gitMissing, refuseNoGit, runGit } from './git-program.ts';
import { refuseUnderWay } from './git-operation.ts';
import { filesInGit, readInGit } from './own-changes.ts';
import type { FilesInGit, ProjectChange } from './own-changes.ts';

/** What a commit takes. */
export interface CommitAsked {
  /** The commit's message. */
  message: string;
  /** The name and email for the repository's own config, where git has none for it. */
  identity?: Identity | undefined;
  /** Stops git, and each hook and signer that it runs, once it aborts. No commit is made then. */
  signal?: AbortSignal | undefined;
  /** Files beside the project that the commit takes too, by their paths from the top. */
  besides?: readonly string[];
}

/** The repository of a project, or a stop where it is in none. */
async function repositoryOf(files: FileCalls, scriv: string): Promise<Repository> {
  const repository = await openRepository(scriv, files);
  if (repository === undefined) {
    throw new ProjectGitError('noRepository', `${scriv} is in no git repository.`);
  }
  return repository;
}

/**
 * Commits a project's own changes, and no other, with the repository's hooks on. A commit that git or
 * a hook refuses leaves each file as it is, and the index as it was.
 *
 * @param files - The computer's disk.
 * @param place - The project, and the `.grimspec` that keeps its files.
 * @param asked - The message, and who commits where git has no one.
 * @returns The changes that the commit has: none where there is nothing to commit, and no commit.
 * @throws {@link ProjectGitError} Why it made no commit.
 */
export async function commitChanges(
  files: FileCalls,
  place: ProjectPlace,
  { message, identity, signal, besides = [] }: CommitAsked,
): Promise<ProjectChange[]> {
  const repository = await repositoryOf(files, place.scriv);
  await refuseNoGit(files);
  await refuseUnderWay(files, repository);
  const open = await readInGit(files, repository, place, besides);
  if (open.changes.every((each) => besides.includes(each.path))) {
    if (open.isIgnored) {
      throw new ProjectGitError(
        'ignored',
        `Git ignores ${place.scriv}, so no commit takes it. Take it out of the .gitignore first.`,
      );
    }
  }
  return commitAs(open, { message, identity, signal });
}

/**
 * Commits the changes to some files, and nothing else, with the repository's hooks on.
 *
 * @param repository - The repository.
 * @param paths - The files, by their paths from its top.
 * @param asked - The message, and who commits where git has no one.
 * @returns The changes that the commit has: none where there is nothing to commit, and no commit.
 * @throws {@link ProjectGitError} Why it made no commit.
 */
export const commitFiles = async (
  repository: Repository,
  paths: readonly string[],
  asked: Omit<CommitAsked, 'besides'>,
): Promise<ProjectChange[]> =>
  paths.length === 0 ? [] : commitAs(await filesInGit(repository, paths), asked);

/** Commits the changes, by who commits. It makes no commit of none. */
async function commitAs(
  open: FilesInGit,
  { message, identity, signal }: CommitAsked,
): Promise<ProjectChange[]> {
  if (open.changes.length === 0) {
    return [];
  }
  await refuseNoIdentity(open.repository, identity);
  if (identity !== undefined) {
    await keepIdentity(open.repository, identity);
  }
  await commitOpen(open, message, signal);
  return open.changes;
}

/**
 * Puts the index back as it was: without the new files that git heard of, and with the entries that
 * they took the place of, such as those of a folder that is a file now.
 */
async function putBack({ repository: { top }, untracked, gone }: FilesInGit) {
  if (untracked.length === 0) {
    return;
  }
  await runGit(top, ['rm', '--cached', '--quiet', '--force', '--ignore-unmatch'], {
    paths: untracked,
  });
  const input = gone
    .flatMap(({ path, inIndex }) =>
      inIndex === undefined ? [] : [`${inIndex.mode} ${inIndex.oid}\t${path}\0`],
    )
    .join('');
  if (input !== '') {
    await runGit(top, ['update-index', '-z', '--index-info'], { input });
  }
}

/** Whether the repository is at another commit than it was. */
async function hasNewCommit({ repository: { top }, head }: FilesInGit) {
  const now = await runGit(top, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  return now.ok && now.out !== head;
}

/** What stopped a commit, once the index is as it was. */
async function stopped(open: FilesInGit, { out, err }: ProgramRun, signal?: AbortSignal) {
  await putBack(open);
  if (signal?.aborted === true) {
    return new ProjectGitError('stopped', 'Git was stopped, and made no commit.');
  }
  const said = [out, err].filter(Boolean).join('\n');
  return new ProjectGitError('refused', `Git made no commit:\n${said}`, said);
}

/**
 * Commits the changes by their paths. Git commits by path only what it tracks, so it first hears of
 * the new ones, with none of what they hold. Where the commit fails, it forgets them again.
 */
async function commitOpen(open: FilesInGit, message: string, signal?: AbortSignal) {
  const { repository, changes, untracked } = open;
  const { top } = repository;
  if (untracked.length > 0) {
    const heard = await runGit(top, ['add', '--intent-to-add'], { paths: untracked, signal });
    if (!heard.ok) {
      throw await stopped(open, heard, signal);
    }
  }
  const paths = changes.map((each) => each.path);
  const made = await runGit(top, ['commit', '--quiet', '--only', '-m', message], { paths, signal });
  // A stop can come as a hook runs after the commit, which stands then.
  if (!made.ok && !(signal?.aborted === true && (await hasNewCommit(open)))) {
    throw await stopped(open, made, signal);
  }
}

/** What a commit of a project needs of the person first, and what to know of it. */
export interface CommitNeeds {
  /** Why the computer runs no git, if it runs none. */
  missing: 'noAppleTools' | 'noGit' | undefined;
  /** Whether git has no name or no email for the commits. */
  needsIdentity: boolean;
  /** Whether the repository is on no branch, so that the commit is on none. */
  isDetached: boolean;
}

/**
 * Says what a commit of a project needs first. It writes nothing.
 *
 * @param files - The computer's disk.
 * @param scriv - The project's `.scriv`.
 * @throws {@link ProjectGitError} When the project is in no repository.
 */
export async function commitNeeds(files: FileCalls, scriv: string): Promise<CommitNeeds> {
  const repository = await repositoryOf(files, scriv);
  return {
    missing: await gitMissing(files),
    needsIdentity: !(await hasIdentity(repository)),
    isDetached: (await currentBranch(at(repository))) === undefined,
  };
}
