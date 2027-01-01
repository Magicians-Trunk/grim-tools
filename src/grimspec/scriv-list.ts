/**
 * The list of the `.scriv` files that a `.grimspec` beside them tracks, in its `grimspec.scriv.json`,
 * and the place of each one. It runs on the desktop's disk and on a browser's folder.
 */
import type { PlatformPath } from 'node:path';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { featureFile } from './grimspec-format.ts';

/**
 * The file at the top of a `.grimspec` beside the `.scriv` files that it tracks, which lists them.
 * A `.grimspec` that holds its `.scriv` has none.
 */
export const SCRIV_LIST = featureFile('scriv');

/** Whether a file, by its name at the top of a `.grimspec`, is its list of the `.scriv` files it tracks. */
export const isScrivList = (name: string) => name === SCRIV_LIST;

/** One `.scriv` that a `.grimspec` beside it tracks. */
export interface TrackedScriv {
  /** Its path from the `.grimspec`, with `/` between its parts on every system. */
  relative: string;
  /**
   * Its full path, for when the relative one finds nothing. A browser has no full path, so an
   * entry that a browser wrote has none.
   */
  absolute?: string;
}

/** Where a tracked `.scriv` is looked for: a file system, and the paths of its system. */
export interface ScrivPlaces {
  /** The file system. */
  files: Pick<FileCalls, 'stat'>;
  /** Its path calls: node's on the desktop, pathe's in a browser. */
  paths: Pick<PlatformPath, 'resolve'>;
}

/** Whether a value read from the file is one entry of its list: a full path is optional. */
const isTracked = (entry: unknown): entry is TrackedScriv =>
  typeof Reflect.get(Object(entry), 'relative') === 'string' &&
  ['string', 'undefined'].includes(typeof Reflect.get(Object(entry), 'absolute'));

/**
 * The `.scriv` files that the text of a `grimspec.scriv.json` lists. An entry that isn't a path
 * from the `.grimspec` counts for none.
 *
 * @param text - The file's text.
 * @returns Each entry, in the order of the list.
 * @throws SyntaxError When the text is not JSON.
 */
export function trackedIn(text: string): TrackedScriv[] {
  const { scriv } = Object(JSON.parse(text));
  return Array.isArray(scriv) ? scriv.filter(isTracked) : [];
}

/** Whether a folder is there. What the system can't look at is none. */
export const isFolder = ({ files }: Pick<ScrivPlaces, 'files'>, at: string): Promise<boolean> =>
  files.stat(at).then(
    (found) => found.isDirectory(),
    () => false,
  );

/**
 * Where a tracked `.scriv` is now: by its path from the `.grimspec`, where a folder is there, else
 * by its full path. An entry with no full path is where its path from the `.grimspec` says.
 *
 * @param places - The file system to look at.
 * @param grimspec - The `.grimspec` that tracks it.
 * @param tracked - Its entry in the list.
 * @returns Its path.
 */
export async function placeOf(
  places: ScrivPlaces,
  grimspec: string,
  tracked: TrackedScriv,
): Promise<string> {
  const near = places.paths.resolve(grimspec, tracked.relative);
  return tracked.absolute === undefined || (await isFolder(places, near))
    ? near
    : places.paths.resolve(tracked.absolute);
}
