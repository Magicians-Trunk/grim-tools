/**
 * The write of the `.gitignore` of a `.grimspec`, which lists what one computer keeps there. GrimSpec
 * writes it as it makes the `.grimspec`, or when the person asks for it. No other write adds it: a
 * new `.gitignore` that git doesn't track stops a switch to a branch that has one.
 */
import { GRIMSPEC_IGNORES, ownFilesIgnored } from './kept-files.ts';
import type { ListFiles, ListPaths } from './track-scriv.ts';

/** How the `.gitignore` is written: whole, by the paths of the system that it is on. */
export interface IgnoresPlace extends Pick<ListFiles, 'changeWhole'> {
  /** The path calls: node's on the desktop, pathe's in a browser. */
  paths: Pick<ListPaths, 'join'>;
}

/**
 * Has git ignore every file of a `.grimspec` that is one computer's. It adds only the lines missing,
 * at the end of the `.gitignore` there, and keeps every line that the person wrote.
 *
 * @param at - How the `.gitignore` is written.
 * @param grimspec - The `.grimspec`.
 */
export const ignoreOwnFiles = (
  { changeWhole, paths }: IgnoresPlace,
  grimspec: string,
): Promise<void> => changeWhole(paths.join(grimspec, GRIMSPEC_IGNORES), ownFilesIgnored);
