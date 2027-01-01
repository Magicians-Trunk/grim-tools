/**
 * How a window shows its project, which a `.grimspec` keeps on one computer: one file for each part,
 * `grimspec.<view>.json` at its top, or in the folder of the `.scriv`'s own in a `.grimspec` beside
 * it (see: `ownFolderIn`), written as every file kept there. Each is one person's, so the
 * `.gitignore` there lists them (see: `ownFilesIgnored`), and no commit takes them.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as pathe from 'pathe';
import { textBytes } from 'scriv-tools';
import { featureFile, featureText } from './grimspec-format.ts';
import type { IgnoresPlace } from './ignored-files.ts';
import { WINDOW_VIEWS } from './kept-files.ts';
import type { WindowView } from './kept-files.ts';

/**
 * Where the folder that keeps the views of a project keeps one of them.
 *
 * @param keeper - The folder that keeps them: the `.grimspec`, or the `.scriv`'s own folder in it.
 * @param view - The part of how the window shows the project.
 * @param paths - The path calls of the system that it is on. pathe's by default.
 */
export const viewFile = (keeper: string, view: WindowView, paths: IgnoresPlace['paths'] = pathe) =>
  paths.join(keeper, featureFile(view));

/**
 * What a folder keeps of one part of how a window shows its project: nothing where the file is not
 * there or can't be read as JSON, as a window then shows the project as it starts.
 *
 * @param files - The files that hold the folder.
 * @param keeper - The folder that keeps the views: the `.grimspec`, or the `.scriv`'s own folder in it.
 * @param view - The part of how the window shows it.
 */
export async function readView(
  files: Pick<FileCalls, 'readFile'>,
  keeper: string,
  view: WindowView,
): Promise<unknown> {
  try {
    return JSON.parse(await files.readFile(viewFile(keeper, view), 'utf8'));
  } catch {
    // aislop-ignore-next-line ai-slop/hidden-fallback -- the window shows the project as it starts
    return undefined;
  }
}

/** One part of how a window shows its project, and what a folder keeps of it. */
async function viewIn(
  files: Pick<FileCalls, 'readFile'>,
  keeper: string,
  view: WindowView,
): Promise<[WindowView, unknown]> {
  return [view, await readView(files, keeper, view)];
}

/**
 * Everything a folder keeps of how a window shows its project, each part by its name.
 *
 * @param files - The files that hold the folder.
 * @param keeper - The folder that keeps the views: the `.grimspec`, or the `.scriv`'s own folder in it.
 */
export async function readViews(
  files: Pick<FileCalls, 'readFile'>,
  keeper: string,
): Promise<[WindowView, unknown][]> {
  const read = await Promise.all(WINDOW_VIEWS.map((view) => viewIn(files, keeper, view)));
  return read.filter(([, kept]) => kept !== undefined);
}

/** How the views are written: each file whole, by the paths of the system that it is on. */
export interface ViewsPlace extends Pick<IgnoresPlace, 'paths'> {
  /** Writes a file whole, and makes its folder first where it isn't there. */
  write(file: string, text: string): Promise<void>;
}

/**
 * Keeps one part of how a window shows its project.
 *
 * @param at - How the files are written.
 * @param keeper - The folder that keeps the views: the `.grimspec`, or the `.scriv`'s own folder in it.
 * @param view - The part of how the window shows it.
 * @param value - What the window keeps of it.
 */
export async function writeView(
  at: ViewsPlace,
  keeper: string,
  view: WindowView,
  value: object,
): Promise<void> {
  await at.write(viewFile(keeper, view, at.paths), featureText(value));
}

/**
 * One part of how a window shows its project, as the file at the top of a new `.grimspec`: its name and
 * its bytes.
 *
 * @param view - The part of how the window shows it.
 * @param value - What the window keeps of it.
 */
export const viewEntry = (view: WindowView, value: object): [string, Uint8Array] => [
  featureFile(view),
  textBytes(featureText(value)),
];
