/**
 * The steps on files that Convert to GrimSpec Project and Export as Scrivener Project make. They run
 * on the desktop's disk and on a browser's folder, and never replace what is there.
 */
import type { PlatformPath } from 'node:path';
import { linkOutOf } from 'scriv-tools';
import { GRIMSPEC_EXTENSION } from '../grimspec/grimspec-format.ts';
import type { ListFiles, ListPaths } from '../grimspec/track-scriv.ts';
import { ConvertError } from './convert-words.ts';
import type { ConvertWords } from './convert-words.ts';

/** The calls of a path module that a convert makes: those of the list, and two more. */
export type ConvertPaths = ListPaths & Pick<PlatformPath, 'dirname' | 'extname'>;

/** Where a convert or an export works: the desktop's disk, or a browser's folder. */
export type ConvertFiles = ListFiles & {
  /** Joins and splits paths as the place of the files does. */
  paths: ConvertPaths;
  /** Waits until a file is on the disk itself. A browser has no such call, so it does nothing. */
  sync(file: string): Promise<void>;
  /**
   * Whether a move of a folder is a copy and then a removal, as in a browser. One that fails can
   * leave a part in each place.
   */
  movesByCopy: boolean;
};

/** The lock that Scrivener keeps in a project that it has open. */
export const SCRIVENER_LOCK = 'Files/user.lock';

/**
 * The `.grimspec` that a convert makes for a `.scriv`: beside it, with its name.
 *
 * @param paths - The paths of the system that the `.scriv` is on.
 * @param root - The `.scriv`, such as `/work/Notes.scriv`.
 * @returns Its `.grimspec`, such as `/work/Notes.grimspec`.
 */
export const grimspecBeside = (paths: ConvertPaths, root: string) =>
  paths.join(
    paths.dirname(root),
    `${paths.basename(root, paths.extname(root))}${GRIMSPEC_EXTENSION}`,
  );

/** Whether a file or folder is there. */
export const isTaken = ({ files }: Pick<ConvertFiles, 'files'>, path: string) =>
  files.access(path).then(
    () => true,
    () => false,
  );

/** What a call that copies takes from its caller. */
export interface CopyAsked {
  /** The words of each message, in the language of the person. */
  words: ConvertWords;
  /** The person's stop, which a call takes between two files. It then throws the reason of the stop. */
  stop?: AbortSignal | undefined;
}

/** How a copy and its check take the links of a folder. */
export interface LinkRules {
  /** What no link may lead out of: the folder itself by default, or one around it. */
  within?: string | undefined;
  /** Whether the link at a path in the folder stays a link in the copy. None does by default. */
  keeps?: (path: string) => boolean;
}

/** Stops where something is at a path already. */
export async function refuseTaken(at: ConvertFiles, path: string, words: ConvertWords) {
  if (await isTaken(at, path)) {
    const name = at.paths.basename(path);
    throw new ConvertError('alreadyThere', words.alreadyThere({ name, path }));
  }
}

/** Takes away a folder or a file with all in it, where one is there. */
export async function takeAway(at: ConvertFiles, path: string) {
  if (await isTaken(at, path)) {
    await at.files.rm(path, { recursive: true, force: true });
  }
}

/** Everything in a folder, by its path from it with `/` between its parts, in order. A link is no folder. */
export async function pathsUnder({ files, paths }: ConvertFiles, folder: string) {
  const entries = await files.readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .map((entry) => ({
      path: paths
        .relative(folder, paths.join(entry.parentPath, entry.name))
        .split(paths.sep)
        .join('/'),
      isFolder: entry.isDirectory(),
      isLink: !entry.isDirectory() && !entry.isFile(),
    }))
    .toSorted((one, other) => (one.path < other.path ? -1 : 1));
}

/** Whether what a path leads to is a file, and not where nothing is there. */
const isFileOrNone = [(found: { isFile(): boolean }) => found.isFile(), () => false] as const;

/**
 * Stops where a link on the way from a folder to a path in it leads out of the folder, since a copy would
 * hold what the link leads to. It also stops where the link leads to nothing.
 */
export async function refuseLeaving(
  at: ConvertFiles,
  folder: string,
  path: string,
  words: ConvertWords,
) {
  const leaving = await linkOutOf(at.files, folder, path);
  if (leaving !== undefined) {
    if (!(await isTaken(at, leaving.link))) {
      const to = await at.files.readlink(leaving.link);
      throw new ConvertError('holdsLink', words.holdsLink({ path: leaving.link, to }));
    }
    throw new ConvertError(
      'linkLeaves',
      words.linkLeaves({ path: leaving.link, to: leaving.to, folder }),
    );
  }
}

/**
 * Stops where a folder to copy has a link that leads to no file, such as one to a folder, since a copy
 * takes only files. It also stops at a link that leads out.
 *
 * @param at - Where the folder is.
 * @param folder - The folder to copy.
 * @param words - The words of each message.
 * @param rules - What no link may lead out of, and the links that stay links.
 */
export async function refuseLinks(
  at: ConvertFiles,
  folder: string,
  words: ConvertWords,
  { within = folder, keeps = () => false }: LinkRules = {},
) {
  const { files, paths } = at;
  const links = (await pathsUnder(at, folder)).filter(({ isLink }) => isLink);
  for (const { path } of links.filter((each) => !keeps(each.path))) {
    const link = paths.join(folder, path);
    if (!(await files.stat(link).then(...isFileOrNone))) {
      throw new ConvertError(
        'holdsLink',
        words.holdsLink({ path: link, to: await files.readlink(link) }),
      );
    }
    await refuseLeaving(at, within, link, words);
  }
}

/**
 * Copies a file, or a folder with all in it but Scrivener's lock, to a place where nothing is. Right before
 * the copy of each file, it stops where a link leads out, since one can appear after the check of them all.
 */
export async function copyWhole(
  at: ConvertFiles,
  from: string,
  to: string,
  asked: CopyAsked & LinkRules,
) {
  const { files, paths } = at;
  const { within = from, keeps = () => false } = asked;
  const copyOne = async (source: string, target: string) => {
    await refuseLeaving(at, within, source, asked.words);
    await files.copyFile(source, target, files.constants.COPYFILE_EXCL);
  };
  asked.stop?.throwIfAborted();
  if (!(await files.stat(from)).isDirectory()) {
    await copyOne(from, to);
    return;
  }
  await files.mkdir(to);
  // In the order of their paths, so each folder comes before what is in it.
  for (const { path, isFolder, isLink } of await pathsUnder(at, from)) {
    asked.stop?.throwIfAborted();
    if (isFolder) {
      await files.mkdir(paths.join(to, path));
    } else if (isLink && keeps(path)) {
      await files.symlink(await files.readlink(paths.join(from, path)), paths.join(to, path));
    } else if (path !== SCRIVENER_LOCK) {
      await copyOne(paths.join(from, path), paths.join(to, path));
    }
  }
}

/** Where the link at a path leads, as it is written, or none where the path is no link. */
const linkAt = ({ files }: ConvertFiles, path: string) =>
  files.readlink(path).catch(() => undefined);

/** Whether a file of a copy holds the bytes of the file that it copies. It looks at the size first. */
async function isSameFile({ files }: ConvertFiles, copy: string, from: string) {
  const [one, other] = await Promise.all([files.stat(copy), files.stat(from)]);
  if (one.size !== other.size) {
    return false;
  }
  const [bytes, held] = await Promise.all([files.readFile(copy), files.readFile(from)]);
  return bytes.every((byte, place) => byte === held[place]);
}

/**
 * Whether all in a copy is in what it copies too, with the same bytes, so that nothing goes with the
 * copy. A link that stayed a link is in both where the two lead to one place, as they are written. It
 * stops at the first that differs.
 */
export async function isSpare(at: ConvertFiles, copy: string, from: string): Promise<boolean> {
  const link = await linkAt(at, copy);
  if (link !== undefined && link === (await linkAt(at, from))) {
    return true;
  }
  if (!(await isTaken(at, copy))) {
    return false;
  }
  const isFolder = (await at.files.stat(copy)).isDirectory();
  if (!(await isTaken(at, from)) || (await at.files.stat(from)).isDirectory() !== isFolder) {
    return false;
  }
  if (!isFolder) {
    return await isSameFile(at, copy, from);
  }
  for (const name of await at.files.readdir(copy)) {
    if (!(await isSpare(at, at.paths.join(copy, name), at.paths.join(from, name)))) {
      return false;
    }
  }
  return true;
}
