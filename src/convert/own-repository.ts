/** The git repository of its own that a `.grimspec` outside any repository gets. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { openRepository } from '@magicians/git-repository';
import { readConfig } from '@magicians/git-repository/config';
import { init, setConfig, writeRef } from 'isomorphic-git';
import * as path from 'pathe';
import type { ConvertFiles } from './convert-files.ts';
import { takeAway } from './convert-files.ts';
import { stagedName } from './run-names.ts';

/**
 * Whether a folder is in no git repository, so a `.grimspec` made there gets one of its own.
 *
 * @param files - The file system that holds the folder.
 * @param folder - The folder.
 */
export const isOutsideGit = async (files: FileCalls, folder: string): Promise<boolean> =>
  (await openRepository(folder, files)) === undefined;

/** The bit of a file's mode that says that its owner may run it. */
const RUNS = 0o100;

/** A name with an accent, and the same name with the accent as a letter of its own. */
const [COMPOSED, DECOMPOSED] = ['\u00E4', 'a\u0308'];

/** Whether something is at a path. */
const isAt = (files: FileCalls, file: string) =>
  files.lstat(file).then(
    () => true,
    () => false,
  );

/** Whether a try of something on the disk shows that the disk can do it. */
const canDo = (tried: Promise<boolean>) => tried.catch(() => false);

/** Whether the disk keeps which files run as programs. */
async function keepsRunBit(files: FileCalls, file: string) {
  const { mode } = await files.lstat(file);
  await files.chmod(file, mode ^ RUNS);
  const { mode: changed } = await files.lstat(file);
  await files.chmod(file, mode);
  return ((mode ^ changed) & RUNS) !== 0;
}

/** Whether the disk keeps links. */
async function keepsLinks(files: FileCalls, link: string) {
  await files.symlink('testing', link);
  const isLink = (await files.lstat(link)).isSymbolicLink();
  await files.unlink(link);
  return isLink;
}

/** Whether the disk finds a file by its name with the accents written the other way. */
async function mixesAccents(files: FileCalls, folder: string) {
  const file = path.join(folder, COMPOSED);
  await files.writeFile(file, '');
  const isFound = await isAt(files, path.join(folder, DECOMPOSED));
  await files.unlink(file);
  return isFound;
}

/**
 * Keeps in a new repository's config what its disk can do, as `git init` finds it out on the disk.
 * Without it, git takes a link for a text file, or a name with an accent for two.
 */
async function keepDisk(files: FileCalls, folder: string): Promise<void> {
  const gitdir = path.join(folder, '.git');
  const config = path.join(gitdir, 'config');
  // Git keeps a value that is not its default, and leaves out the others.
  const values = {
    filemode: await canDo(keepsRunBit(files, config)),
    symlinks: (await canDo(keepsLinks(files, path.join(gitdir, 'link')))) ? undefined : false,
    ignorecase: (await isAt(files, path.join(gitdir, 'CoNfIg'))) || undefined,
    precomposeunicode: (await canDo(mixesAccents(files, gitdir))) || undefined,
  };
  for (const [key, value] of Object.entries(values)) {
    await setConfig({ fs: { promises: files }, dir: folder, path: `core.${key}`, value });
  }
}

/**
 * Makes a folder a new git repository, on the branch that git's own config names for one, if it
 * names any.
 */
export async function makeRepository(files: FileCalls, folder: string): Promise<void> {
  const fs = { promises: files };
  await init({ fs, dir: folder });
  await keepDisk(files, folder);
  const config = await readConfig((await openRepository(folder, files))!);
  const branch = config.get('init.defaultBranch');
  if (branch !== undefined) {
    const value = `refs/heads/${branch}`;
    await writeRef({ fs, dir: folder, ref: 'HEAD', value, symbolic: true, force: true });
  }
}

/**
 * Gives a folder a git repository, whole at once: one that is half made would pass for one.
 *
 * @param at - Where the folder is.
 * @param folder - The folder, which has no repository.
 * @param run - The name of the run, for what it makes on the way.
 */
export async function giveRepository(at: ConvertFiles, folder: string, run: string): Promise<void> {
  const { files, paths } = at;
  const made = paths.join(folder, '.git');
  const staged = stagedName(made, run);
  try {
    await files.mkdir(staged);
    await makeRepository(files, staged);
    await files.rename(paths.join(staged, '.git'), made);
  } finally {
    await takeAway(at, staged);
  }
}
