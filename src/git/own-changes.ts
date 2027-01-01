/**
 * The changes to a project that no commit has. They are those of its `.scriv`, and of the
 * `.grimspec` that holds or tracks it, without the other projects in that `.grimspec`. The lock that
 * Scrivener keeps in an open project, and what a save that was cut short left, are no changes.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import * as path from 'pathe';
import { SCRIVENER_LOCK } from '../convert/convert-files.ts';
import { projectsInGrimSpec } from '../grimspec/grimspec-format.ts';
import { isOneComputers } from '../grimspec/kept-files.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import { gitMissing, runGit } from './git-program.ts';
import { gitStatus, sameAsCommit } from './git-status.ts';
import type { GitStatus, IndexEntry, TrackedFile } from './git-status.ts';

/** One file of a project that differs from the last commit. */
export interface ProjectChange {
  /** Its path from the top of the repository. */
  path: string;
  /** What happened to it since the last commit. */
  change: 'added' | 'changed' | 'removed';
}

/** A project in its repository, with the changes that no commit has. */
export interface ProjectInGit {
  /** The top folder of the repository. */
  top: string;
  /** Each file of the project that no commit has as it is now, by its path. */
  changes: ProjectChange[];
  /** Whether git ignores the whole project, so that no commit takes it. */
  isIgnored: boolean;
  /** Whether git lists files of the `.grimspec` that are one computer's, which no commit takes. */
  listsOwn?: boolean;
  /** Why the computer runs no git, if it runs none. Then nobody knows the changes. */
  missing?: 'noAppleTools' | 'noGit';
}

/** Files in their repository, with their changes as a commit takes them. */
export interface FilesInGit {
  repository: Repository;
  changes: ProjectChange[];
  /** The paths of the changes whose files git does not track. */
  untracked: string[];
  /** The files whose index holds something else than the last commit. */
  staged: string[];
  /** The files that git tracks and that are not on the disk. */
  gone: TrackedFile[];
  /** The commit that the repository is at, if it has one. */
  head: string | undefined;
}

/** A project in its repository, as a commit takes it. */
export interface OpenInGit extends FilesInGit {
  /** Whether git ignores the whole project, so that no commit takes it. */
  isIgnored: boolean;
  /** Whether git lists files of the `.grimspec` that are one computer's, which no commit takes. */
  listsOwn: boolean;
}

/** What GrimSpec and scriv-tools name what they write beside a project, until it is whole. */
const LEFT_BY_A_SAVE = /\.(?:grimspec-saving\.tmp|scriv-tools-writing)(?:\/|$)/;

/** Whether a path is a folder or in it, both from the top of the repository. The top is `''`. */
const isIn = (folder: string, file: string) =>
  folder === '' || file === folder || file.startsWith(`${folder}/`);

/**
 * What the project's files are, by their paths from the top of its repository. A Mac's git gives
 * each name with its accents composed, whichever way the disk has them, so names compare that way.
 */
async function ownFiles(files: FileCalls, top: string, { scriv, grimspec }: ProjectPlace) {
  const fromTop = async (folder: string) => path.relative(top, await files.realpath(folder));
  const project = await fromTop(scriv);
  const folders = [project];
  const others: string[] = [];
  let keeper: string | undefined;
  if (grimspec !== undefined) {
    keeper = await fromTop(grimspec);
    folders.push(keeper);
    for (const name of projectsInGrimSpec(await files.readdir(grimspec))) {
      others.push(path.join(keeper, name));
    }
  }
  const inside = folders.filter((folder) => folder !== '..' && !folder.startsWith('../'));
  const lock = path.join(project, SCRIVENER_LOCK);
  const kept = others.filter((other) => other !== project).map((other) => other.normalize());
  return {
    project,
    folders: inside,
    isOwn: (file: string) =>
      !kept.some((other) => isIn(other, file.normalize())) &&
      file.normalize() !== lock.normalize() &&
      !LEFT_BY_A_SAVE.test(file),
    isOneComputers: (file: string) =>
      keeper !== undefined && isOneComputers(path.relative(keeper, file)),
  };
}

/** Whether git ignores a path, by the files and the folders that it ignores. */
const isIgnoredIn = (ignored: string[], file: string) => ignored.some((each) => isIn(each, file));

/**
 * What happened to each file that git tracks. A file on the disk as the last commit has it is no
 * change, whatever the index holds.
 */
async function trackedChanges(top: string, { tracked, untracked, ignored }: GitStatus) {
  const besideIndex = new Set(untracked);
  const files = tracked.map((file) => {
    // Git tells of a file that the index leaves out as one that it doesn't track, or ignores.
    const isLeftOut =
      file.inIndex === undefined && (besideIndex.has(file.path) || isIgnoredIn(ignored, file.path));
    return {
      ...file,
      isThere: file.onDisk !== undefined || isLeftOut,
    };
  });
  const same = await sameAsCommit(
    top,
    files.flatMap(({ path: file, inCommit, onDisk = inCommit?.mode, isThere }) =>
      isThere && inCommit?.mode === onDisk && isPlainFile(inCommit)
        ? [{ path: file, oid: inCommit.oid }]
        : [],
    ),
  );
  return files.flatMap(({ path: file, inCommit, isThere }): ProjectChange[] => {
    if (same.has(file) || (inCommit === undefined && !isThere)) {
      return [];
    }
    if (inCommit === undefined) {
      return [{ path: file, change: 'added' }];
    }
    return [{ path: file, change: isThere ? 'changed' : 'removed' }];
  });
}

/** Whether git keeps a file as a file, and not as a link or as another repository. */
const isPlainFile = (entry: IndexEntry | undefined): entry is IndexEntry =>
  entry?.mode.startsWith('100') === true;

/**
 * Whether git ignores the whole project, so that no commit ever takes it: git tracks none of its
 * files, and ignores those that it has.
 */
async function isProjectIgnored(top: string, project: string, status: GitStatus) {
  const { tracked, untracked, ignored } = status;
  const isInProject = (file: string) => isIn(project, file.normalize());
  const isWithProject = (each: string) => isInProject(each) || isIn(each.normalize(), project);
  if (
    [...tracked.map((file) => file.path), ...untracked].some(isInProject) ||
    !ignored.some(isWithProject)
  ) {
    return false;
  }
  const { out } = await runGit(top, ['ls-files', '-z', '--', project || '.']);
  return out === '';
}

/**
 * Reads the changes to a project that no commit has, with the git program.
 *
 * @param files - The computer's disk.
 * @param repository - The repository that the project is in.
 * @param place - The project, and the `.grimspec` that keeps its files.
 * @param besides - Other files to look at, by their paths from the top of the repository.
 * @throws {@link ProjectGitError} What git says, where it can't read the repository.
 */
export async function readInGit(
  files: FileCalls,
  repository: Repository,
  place: ProjectPlace,
  besides: readonly string[] = [],
): Promise<OpenInGit> {
  const { top } = repository;
  const { project, folders, isOwn, isOneComputers: isLocal } = await ownFiles(files, top, place);
  const found = await gitStatus(top, [...folders.map((folder) => folder || '.'), ...besides]);
  const status = {
    ...found,
    tracked: found.tracked.filter((file) => isOwn(file.path)),
    untracked: found.untracked.filter((file) => isOwn(file) && !isLocal(file)),
  };
  return {
    ...(await openWith(repository, status)),
    isIgnored: await isProjectIgnored(top, project.normalize(), status),
    listsOwn: found.untracked.some(isLocal),
  };
}

/** The changes that a status gives, as a commit takes them. */
async function openWith(repository: Repository, status: GitStatus) {
  const tracked = await trackedChanges(repository.top, status);
  const known = new Set(status.tracked.map((file) => file.path));
  const added = status.untracked.filter((file) => !known.has(file));
  return {
    repository,
    changes: [
      ...tracked,
      ...added.map((file) => ({ path: file, change: 'added' as const })),
    ].toSorted((one, other) => (one.path < other.path ? -1 : 1)),
    untracked: added,
    staged: status.tracked
      .filter(({ inCommit, inIndex }) => inCommit?.oid !== inIndex?.oid)
      .map((file) => file.path),
    gone: status.tracked.filter((file) => file.onDisk === undefined),
    head: status.head,
  };
}

/**
 * Reads which of some files have changes that no commit has.
 *
 * @param repository - The repository.
 * @param files - The files, by their paths from its top.
 * @throws {@link ProjectGitError} What git says, where it can't read the repository.
 */
export const filesInGit = async (
  repository: Repository,
  files: readonly string[],
): Promise<FilesInGit> => openWith(repository, await gitStatus(repository.top, files));

/**
 * Says which changes to a project no commit has.
 *
 * @param files - The computer's disk.
 * @param place - The project, and the `.grimspec` that keeps its files.
 * @returns The top of its repository, and each change. None for a project in no repository.
 * @throws {@link ProjectGitError} What git says, where it can't read the repository.
 */
export async function uncommittedChanges(
  files: FileCalls,
  place: ProjectPlace,
): Promise<ProjectInGit | undefined> {
  const repository = await openRepository(place.scriv, files);
  if (repository === undefined) {
    return undefined;
  }
  const { top } = repository;
  const missing = await gitMissing(files);
  if (missing !== undefined) {
    return { top, changes: [], isIgnored: false, missing };
  }
  const { changes, isIgnored, listsOwn } = await readInGit(files, repository, place);
  return { top, changes, isIgnored, listsOwn };
}
