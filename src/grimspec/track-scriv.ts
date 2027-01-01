/**
 * The writes of the `grimspec.scriv.json` of a `.grimspec` beside the `.scriv` files that it tracks,
 * which lists them. It keeps the place of each by a path relative to the `.grimspec`, and by its
 * full path, for when the relative one finds nothing. A browser has no full path, so it keeps only
 * the relative one. The file is written as every file of a `.grimspec` is, with its keys in order
 * and one entry on each line, so git merges it. The same code reads and writes it on the desktop
 * and in a browser, through the file layer.
 */
import { heldOnDisk } from 'scriv-tools';
import type { PlatformPath } from 'node:path';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { featureText } from './grimspec-format.ts';
import { ownFolderIn } from './kept-files.ts';
import { placeOf, SCRIV_LIST, trackedIn } from './scriv-list.ts';
import type { TrackedScriv } from './scriv-list.ts';

/** The calls of a path module that the list makes: node's on the desktop, pathe's in a browser. */
export type ListPaths = Pick<PlatformPath, 'resolve' | 'relative' | 'join' | 'basename' | 'sep'>;

/** Where the list of a `.grimspec` is read and written: the desktop's disk, or a browser's folder. */
export interface ListFiles {
  /** The file layer over the folders. */
  files: FileCalls;
  /** Joins and compares paths as the place of the files does. */
  paths: ListPaths;
  /** Writes a file whole, from what `change` makes of its text: nothing where it makes none. */
  changeWhole(file: string, change: (text: string) => string | undefined): Promise<void>;
  /** Whether the list keeps each `.scriv`'s full path: a browser has none. */
  fullPaths: boolean;
}

/** What a call on the list did to a file when the file layer refused it. */
export type ListDoing = 'read' | 'write' | 'remove';

/** The file layer refused a read, write or removal of the list of a `.grimspec`. */
export class ScrivListFileError extends Error {
  /** The list, by its full path. */
  readonly file: string;
  /** What the call did to it. */
  readonly doing: ListDoing;

  /**
   * @param file - The list, by its full path.
   * @param doing - What the call did to it.
   * @param cause - What the file layer gave.
   */
  constructor(file: string, doing: ListDoing, cause: unknown) {
    super(`Could not ${doing} ${file}.`, { cause });
    this.file = file;
    this.doing = doing;
    this.name = 'ScrivListFileError';
  }
}

/** The list of a `.grimspec` is there, but it isn't a list of `.scriv` files. */
export class NotAListError extends Error {
  /** The `.grimspec`, by path. */
  readonly grimspec: string;
  /** The name of the list in it. */
  readonly list = SCRIV_LIST;

  /** @param grimspec - The `.grimspec`, by path. */
  constructor(grimspec: string) {
    super(`${SCRIV_LIST} in ${grimspec} isn't a list of .scriv files.`);
    this.grimspec = grimspec;
    this.name = 'NotAListError';
  }
}

/**
 * A `.grimspec` tracks a `.scriv` whose own folder there would also be another's, so that the two
 * would write over each other's (see: `ownFolderIn`).
 */
export class SameOwnFolderError extends Error {
  /** The `.grimspec`'s name. */
  readonly grimspec: string;
  /** The `.scriv` it tracks already, by its full path. */
  readonly project: string;

  /**
   * @param grimspec - The `.grimspec`'s name.
   * @param project - The `.scriv` it tracks already, by its full path.
   */
  constructor(grimspec: string, project: string) {
    super(`${grimspec} tracks ${project}, whose own folder there would also be this project's.`);
    this.grimspec = grimspec;
    this.project = project;
    this.name = 'SameOwnFolderError';
  }
}

/** Whether a failed read found no file there. */
const isMissing = (failed: unknown) => Reflect.get(Object(failed), 'code') === 'ENOENT';

/**
 * The `.scriv` files that a `.grimspec` tracks, as its `grimspec.scriv.json` lists them: none where
 * it has no such file. An entry that isn't a path from the `.grimspec` counts for none.
 *
 * @throws ScrivListFileError When the file is there but can't be read.
 * @throws NotAListError When it isn't a list.
 */
export async function trackedBy(
  at: Pick<ListFiles, 'files' | 'paths'>,
  grimspec: string,
): Promise<TrackedScriv[]> {
  const file = at.paths.join(grimspec, SCRIV_LIST);
  const text = await at.files.readFile(file, 'utf8').catch((failed: unknown) => {
    if (isMissing(failed)) {
      return undefined;
    }
    throw new ScrivListFileError(file, 'read', failed);
  });
  if (text === undefined) {
    return [];
  }
  try {
    return trackedIn(text);
  } catch {
    throw new NotAListError(grimspec);
  }
}

/** A `.scriv`'s path from a `.grimspec`, with `/` between its parts on every system. */
const relativeTo = (at: ListFiles, grimspec: string, root: string) =>
  at.paths.relative(grimspec, root).split(at.paths.sep).join('/');

/** The text of the list of a `.grimspec` that tracks each `.scriv` of `roots`. */
export const scrivListText = (at: ListFiles, grimspec: string, roots: readonly string[]) =>
  featureText({
    scriv: roots.map((root) => ({
      relative: relativeTo(at, grimspec, root),
      ...(at.fullPaths ? { absolute: root } : {}),
    })),
  });

/**
 * Writes the list of the `.scriv` files a `.grimspec` tracks. With none, the `.grimspec` keeps no list.
 *
 * @param grimspec - The `.grimspec`.
 * @param roots - The full path of each `.scriv` it tracks: in a browser, its path in the folder.
 */
export async function writeScrivList(
  at: ListFiles,
  grimspec: string,
  roots: readonly string[],
): Promise<void> {
  const file = at.paths.join(grimspec, SCRIV_LIST);
  if (roots.length === 0) {
    await at.files.rm(file, { force: true }).catch((failed: unknown) => {
      throw new ScrivListFileError(file, 'remove', failed);
    });
    return;
  }
  await at
    .changeWhole(file, () => scrivListText(at, grimspec, roots))
    .catch((failed: unknown) => {
      throw new ScrivListFileError(file, 'write', failed);
    });
}

/** Where each `.scriv` a `.grimspec` tracks is now, in the order of its list. */
const placesIn = async (at: ListFiles, grimspec: string) =>
  Promise.all((await trackedBy(at, grimspec)).map((entry) => placeOf(at, grimspec, entry)));

/**
 * Adds a `.scriv` to the list of a `.grimspec`, after those it tracks already, as the person chose.
 * One there already stays where it is on the list.
 *
 * @param grimspec - The `.grimspec`.
 * @param root - The `.scriv`'s real path.
 * @throws SameOwnFolderError When another `.scriv` it tracks has the same folder of its own in it,
 *   so that the two would write over each other's.
 * @throws ScrivListFileError When the list can't be read or written.
 */
export const trackScriv = (at: ListFiles, grimspec: string, root: string): Promise<void> =>
  heldOnDisk([grimspec], at.files, () => trackNow(at, grimspec, root));

/** Adds a `.scriv` to the list, as {@link trackScriv} does. */
async function trackNow(at: ListFiles, grimspec: string, root: string): Promise<void> {
  const real = at.paths.resolve(root);
  const places = await placesIn(at, grimspec);
  if (!places.includes(real)) {
    const own = ownFolderIn(relativeTo(at, grimspec, real));
    const clash = places.find((place) => ownFolderIn(relativeTo(at, grimspec, place)) === own);
    if (clash !== undefined) {
      throw new SameOwnFolderError(at.paths.basename(grimspec), clash);
    }
  }
  await writeScrivList(at, grimspec, places.includes(real) ? places : [...places, real]);
}

/**
 * Where each `.scriv` a `.grimspec` tracks is now, but one, in the order of its list.
 *
 * @param grimspec - The `.grimspec`.
 * @param roots - Each path to the `.scriv` left out: the one it opened by, and its real path.
 */
export async function othersTracked(at: ListFiles, grimspec: string, roots: readonly string[]) {
  const resolved = roots.map((root) => at.paths.resolve(root));
  return (await placesIn(at, grimspec)).filter((place) => !resolved.includes(place));
}

/**
 * Takes a `.scriv` off the list of a `.grimspec`, and keeps the others on it.
 *
 * @param grimspec - The `.grimspec`.
 * @param roots - Each path to the `.scriv`: the one it opened by, and its real path.
 */
export const untrackScriv = (
  at: ListFiles,
  grimspec: string,
  roots: readonly string[],
): Promise<void> =>
  heldOnDisk([grimspec], at.files, async () => {
    await writeScrivList(at, grimspec, await othersTracked(at, grimspec, roots));
  });
