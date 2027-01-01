/**
 * The commit GrimSpec makes once Apply Decided makes a proposal's decided changes: the files of the
 * project that Apply Decided wrote or removed alone, through isomorphic-git, which runs none of the
 * repository's hooks. Nothing else in the repository goes in, not even the person's own uncommitted
 * edits to other files of the project. A file git ignores, such as a pile of proposals kept local,
 * never goes in. It is signed as git signs it, when the person's config says to.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { at, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { readConfig } from '@magicians/git-repository/config';
import type { GitConfig } from '@magicians/git-repository/config';
import { isExcluded } from '@magicians/git-repository/excludes';
import { identitiesOf } from '@magicians/git-repository/identity';
import { signingOf } from '@magicians/git-repository/signing';
import {
  add,
  commit,
  listFiles,
  readCommit,
  readTree,
  remove,
  resolveRef,
  writeBlob,
  writeTree,
} from 'isomorphic-git';
import type { TreeEntry } from 'isomorphic-git';
import { basename, join, normalize } from 'pathe';

/** What came of a commit: made, or nothing to commit. */
export type CommitMade = 'committed' | 'nothing';

/** git's mode of a plain file, and of a folder. */
const FILE_MODE = '100644';
const FOLDER_MODE = '040000';

/** The changes to a tree: each blob's id by its path from the tree, none for a file removed. */
type TreeChanges = Map<string, string | undefined>;

/**
 * The tree `oid`, none for an empty one, with `changes` made: its id, or none when nothing is left
 * in it.
 */
async function treeWith(
  repository: Repository,
  oid: string | undefined,
  changes: TreeChanges,
): Promise<string | undefined> {
  const entries = oid === undefined ? [] : (await readTree({ ...at(repository), oid })).tree;
  const byName = new Map(entries.map((entry): [string, TreeEntry] => [entry.path, entry]));
  const inFolders = new Map<string, TreeChanges>();
  for (const [path, blob] of changes) {
    const [name = path, ...rest] = path.split('/');
    if (rest.length > 0) {
      const inner = inFolders.get(name) ?? new Map();
      inFolders.set(name, inner.set(rest.join('/'), blob));
    } else if (blob === undefined) {
      byName.delete(name);
    } else {
      const mode = byName.get(name)?.mode ?? FILE_MODE;
      byName.set(name, { mode, path: name, oid: blob, type: 'blob' });
    }
  }
  for (const [name, inner] of inFolders) {
    const folder = await treeWith(repository, byName.get(name)?.oid, inner);
    if (folder === undefined) {
      byName.delete(name);
    } else {
      byName.set(name, { mode: FOLDER_MODE, path: name, oid: folder, type: 'tree' });
    }
  }
  if (byName.size === 0) {
    return undefined;
  }
  return writeTree({ ...at(repository), tree: [...byName.values()] });
}

/** The tree `oid` with `changes` made: an empty one when nothing is left in it. */
const rootTree = async (repository: Repository, oid: string | undefined, changes: TreeChanges) =>
  (await treeWith(repository, oid, changes)) ?? writeTree({ ...at(repository), tree: [] });

/**
 * Stages `paths`, each from the repository's top, and gives each one's change: its blob's id, or
 * none where the file is gone. It leaves out a file that git neither tracks nor would track.
 */
async function staged(
  files: Pick<FileCalls, 'readFile'>,
  repository: Repository,
  config: GitConfig,
  paths: string[],
): Promise<TreeChanges> {
  const tracked = new Set(await listFiles({ ...at(repository) }));
  const changes: TreeChanges = new Map();
  for (const filepath of paths) {
    const onDisk = await files.readFile(join(repository.top, filepath)).catch(() => undefined);
    if (onDisk === undefined) {
      if (!tracked.has(filepath)) {
        continue;
      }
      await remove({ ...at(repository), filepath });
      changes.set(filepath, undefined);
    } else if (tracked.has(filepath) || !(await isExcluded(repository, config, filepath))) {
      await add({ ...at(repository), filepath });
      changes.set(filepath, await writeBlob({ ...at(repository), blob: onDisk }));
    }
  }
  return changes;
}

/**
 * Commits what changed in some files of the project at a path, with a message.
 *
 * @param fileSystem - The file system that holds the project and its repository.
 * @param root - The project's folder.
 * @param message - The commit's message.
 * @param files - The files to commit, by their paths inside the project.
 * @returns Whether it made a commit, as nothing may have changed.
 * @throws Why it would not commit: the project is in no repository, a merge is in progress, git
 * has no one to commit as, or the signer would not sign.
 */
export async function commitProject(
  fileSystem: FileCalls,
  root: string,
  message: string,
  files: readonly string[],
): Promise<CommitMade> {
  if (files.length === 0) {
    return 'nothing';
  }
  const repository = await openRepository(root, fileSystem);
  if (repository === undefined) {
    throw new Error(`${basename(root)} is in no git repository.`);
  }
  const { inside } = repository;
  // A file the `.grimspec` keeps beside the project goes in by its own path from the top. One
  // outside the repository never goes in.
  const paths = files
    .map((file) => normalize(inside === '' ? file : `${inside}/${file}`))
    .filter((path) => !path.startsWith('../'));
  const merging = await resolveRef({ ...at(repository), ref: 'MERGE_HEAD' }).then(
    () => true,
    () => false,
  );
  if (merging) {
    throw new Error(
      `${basename(root)} is in a repository with a merge in progress. Finish or abort the merge, then apply again.`,
    );
  }
  // Who commits, and how it is signed, before anything is staged, so a gap leaves nothing staged.
  const config = await readConfig(repository);
  const { author, committer } = identitiesOf(config);
  const signing = signingOf(config, committer);
  const head = await resolveRef({ ...at(repository), ref: 'HEAD' }).catch(() => undefined);
  const headTree =
    head === undefined
      ? undefined
      : (await readCommit({ ...at(repository), oid: head })).commit.tree;
  const changes = await staged(fileSystem, repository, config, paths);
  if (changes.size === 0) {
    return 'nothing';
  }
  const tree = await rootTree(repository, headTree, changes);
  if (tree === headTree) {
    return 'nothing';
  }
  await commit({ ...at(repository), message, author, committer, tree, ...signing });
  return 'committed';
}
