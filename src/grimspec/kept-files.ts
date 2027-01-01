/**
 * The files that a `.grimspec` keeps beside the `.scriv`, by their paths from inside the project,
 * and where a window holds them: the files of the project, and those that are one computer's, which
 * its `.gitignore` lists. A path from inside the project that starts with `../` names a file at the
 * top of the `.grimspec`, so the `.scriv` holds none of them.
 */
import {
  featureFile,
  isKeptInGrimSpec,
  PROPOSALS_FOLDER,
  SCRIPTS_FOLDER,
} from './grimspec-format.ts';

/**
 * The folder at the top of a `.grimspec` beside the `.scriv` files that it tracks, which holds a
 * folder of each one's own (see: `ownFolderIn`). It is one computer's, so the `.gitignore` there
 * lists it, and it is no part of the project.
 */
export const VIEWS_FOLDER = 'views';

/** The ending of a Scrivener project's folder, which the name of its own folder leaves out. */
const SCRIV_ENDING = /\.scriv$/i;

/** A part of a path that goes up a folder. */
const UP = '..';

/**
 * A tracked `.scriv`'s own folder in the `.grimspec` beside it, by its path from there: under
 * `views/`, the `.scriv`'s path from the `.grimspec` without the parts that go up, and without its
 * `.scriv` ending. So `../packages/a/Guide.scriv` has `views/packages/a/Guide`. It keeps how the
 * window shows that `.scriv`, its compile preview and its post nodes' output, so no two `.scriv`
 * files write over each other's.
 *
 * @param relative - The `.scriv`'s path from the `.grimspec`, with `/` between its parts.
 */
export function ownFolderIn(relative: string): string {
  const parts = relative.split('/');
  const first = parts.findIndex((part) => part !== UP);
  const kept = parts.slice(first);
  const last = kept.length - 1;
  kept[last] = kept[last]!.replace(SCRIV_ENDING, '');
  return [VIEWS_FOLDER, ...kept].join('/');
}

/**
 * The folder that keeps GrimSpec's own files beside a `.scriv`, as a path from the `.scriv`: the
 * `.grimspec` it sits in, or the `.grimspec` beside it that tracks it, which the app's main process
 * finds for it.
 */
const BESIDE = '..';

/**
 * A file at the top of a `.grimspec`, by its path inside the `.scriv` it holds, such as
 * `../grimspec.spelling.json` from `grimspec.spelling.json`.
 */
export const besideProject = (name: string) => `${BESIDE}/${name}`;

/** Where a `.grimspec` keeps its proposals, by its path inside the `.scriv` it holds. */
export const PROPOSALS = besideProject(PROPOSALS_FOLDER);

/** Where a `.grimspec` keeps the scripts of its formats, by its path inside the `.scriv` it holds. */
export const SCRIPTS = besideProject(SCRIPTS_FOLDER);

/**
 * A file the `.grimspec` keeps beside the `.scriv`, by its path inside the `.grimspec`, from its
 * path inside the project, such as `proposals/fix.patch` from `../proposals/fix.patch`.
 */
export const pathInGrimspec = (file: string) => file.split('/').slice(1).join('/');

/** One part of how a window shows its project, which a `.grimspec` keeps on this computer. */
export type WindowView = 'window' | 'layout' | 'tabs' | 'minimap' | 'diff' | 'preview';

/**
 * How one person's window shows a project, which a `.grimspec` keeps on their computer, each in a
 * file of its own: where the window was (`window`), how its panels lay (`layout`), the documents
 * open in its tabs (`tabs`), how the Minimap shows (`minimap`), whether the Diff lists its commits
 * (`diff`), and where the compile's preview writes its files on this computer (`preview`), which
 * wins over the project's choice. They are no part of the project: no save writes them, and git ignores them.
 */
export const WINDOW_VIEWS: readonly WindowView[] = [
  'window',
  'layout',
  'tabs',
  'minimap',
  'diff',
  'preview',
];

/** Whether a name is one of the parts of how a window shows its project. */
export const isWindowView = (name: string): name is WindowView =>
  WINDOW_VIEWS.some((view) => view === name);

/** The files that keep how a window shows its project, by their names at the top of a `.grimspec`. */
const VIEW_FILES = new Set<string>(WINDOW_VIEWS.map(featureFile));

/**
 * The file at the top of a `.grimspec` that keeps the record of a save under way of its project,
 * which brings the edits back after a crash. It is one computer's, so the `.gitignore` there lists
 * it, and it is no part of the project.
 */
export const JOURNAL_FILE = featureFile('save-journal');

/**
 * The name of a record of a save under way that the app could not read, and set aside at the top
 * of the `.grimspec`, beside where it was.
 *
 * @param when - When the app set it aside, in milliseconds since 1970, which tells two apart.
 */
export const journalAside = (when: number) => `grimspec.save-journal.unreadable-${when}.json`;

/**
 * The file that keeps what each compile to files wrote on this computer, and what each ingest took in.
 * It is one computer's, so the `.gitignore` beside it lists it, and it is no part of the project.
 */
export const WRITTEN_FILES = featureFile('written-files');

/** The files of a `.grimspec` that are one computer's and no part of the project, by name. */
const OWN_FILES = new Set<string>([...VIEW_FILES, JOURNAL_FILE, WRITTEN_FILES]);

/**
 * Whether a file, by its path inside a project, is one the `.grimspec` around it keeps beside the
 * `.scriv` as part of the project: a feature's file at its top, other than one of how the window
 * shows it or the record of a save under way, a proposal, or the script of a compile format.
 */
export const isKeptBeside = (file: string) =>
  file.startsWith(`${BESIDE}/`) &&
  isKeptInGrimSpec(pathInGrimspec(file)) &&
  !OWN_FILES.has(pathInGrimspec(file));

/** The file at the top of a `.grimspec` that tells git what it ignores there. */
export const GRIMSPEC_IGNORES = '.gitignore';

/** The lines of a `.gitignore` that ignore how a window shows the project, under their comment. */
const VIEWS_IGNORED = [
  '# How GrimSpec shows the project on one computer',
  ...[...VIEW_FILES].map((file) => `/${file}`),
];

/**
 * The lines of a `.gitignore` that ignore the record of a save under way, under their comment: the
 * record, the file a write of it goes through, and each record set aside.
 */
const JOURNAL_IGNORED = [
  '# Edits GrimSpec has yet to save on this computer',
  '/grimspec.save-journal.*',
];

/**
 * The lines of a `.gitignore` that ignore the folder of each tracked `.scriv`'s own, under their
 * comment.
 */
const OWN_FOLDERS_IGNORED = [
  '# What GrimSpec keeps of each .scriv on one computer',
  `/${VIEWS_FOLDER}/`,
];

/** The folder at the top of a `.grimspec` that holds what each post node's tool printed last. */
export const POST_OUTPUT_FOLDER = 'post-output';

/**
 * The lines of a `.gitignore` that ignore what the post nodes' tools printed, under their comment:
 * the output of one computer's runs.
 */
const OUTPUT_IGNORED = [
  '# What the post nodes printed on this computer',
  `/${POST_OUTPUT_FOLDER}/`,
];

/**
 * The folder at the top of a `.grimspec` that holds what the compile's preview last made, for the
 * post nodes that run with the preview. It is one computer's, so the `.gitignore` there lists it,
 * and it is no part of the project.
 */
export const PREVIEW_FOLDER = 'preview';

/** The lines of a `.gitignore` that ignore the preview's folder, under their comment. */
const PREVIEW_IGNORED = [
  "# The compile's preview, which the post nodes run on",
  `/${PREVIEW_FOLDER}/`,
];

/**
 * The folder at the top of a `.grimspec` that holds the copies that one run of the uncompile works on:
 * the project, and the files that its whole compile writes. The run removes its own when it ends, so
 * the `.gitignore` there lists the folder for a run that was cut short.
 */
export const UNCOMPILE_FOLDER = 'uncompile';

/** The lines of a `.gitignore` that ignore the uncompile's folder, under their comment. */
const UNCOMPILE_IGNORED = [
  '# The copies that an uncompile runs the tools on',
  `/${UNCOMPILE_FOLDER}/`,
];

/** The lines of a `.gitignore` that ignore the record of the files written, under their comment. */
const WRITTEN_IGNORED = [
  '# The files that a compile wrote or an ingest took in on this computer',
  `/${WRITTEN_FILES}`,
];

/** The text of a `.gitignore` with each line wanted, or nothing when it has them all already. */
function ignoring(text: string, wanted: readonly string[]): string | undefined {
  const lines = new Set(text.split('\n'));
  const missing = wanted.filter((line) => !lines.has(line));
  if (missing.length === 0) {
    return undefined;
  }
  const start = text === '' || text.endsWith('\n') ? text : `${text}\n`;
  return `${start}${missing.join('\n')}\n`;
}

/**
 * The text of a `.gitignore` with each line of another one, or nothing when it has them all already.
 * It adds only the lines missing, at its end.
 *
 * @param text - What the `.gitignore` holds now.
 * @param other - What the other one holds.
 */
export const ignoringToo = (text: string, other: string) =>
  ignoring(
    text,
    other.split('\n').filter((line) => line !== ''),
  );

/** The lines of a `.gitignore` that ignore every file of one computer, each group under its comment. */
const OWN_IGNORED = [
  ...VIEWS_IGNORED,
  ...OWN_FOLDERS_IGNORED,
  ...JOURNAL_IGNORED,
  ...OUTPUT_IGNORED,
  ...PREVIEW_IGNORED,
  ...UNCOMPILE_IGNORED,
  ...WRITTEN_IGNORED,
];

/**
 * The text of a `.grimspec`'s `.gitignore` once it ignores every file there that is one computer's,
 * or nothing when it does already. It adds only the lines missing, at its end, and keeps every line
 * the person wrote.
 *
 * @param text - What the `.gitignore` holds now: nothing where there is none.
 */
export const ownFilesIgnored = (text: string) => ignoring(text, OWN_IGNORED);

/** The folders at the top of a `.grimspec` that are one computer's. */
const OWN_FOLDERS = [VIEWS_FOLDER, POST_OUTPUT_FOLDER, PREVIEW_FOLDER, UNCOMPILE_FOLDER];

/** A record of a save that the app could not read, or a write of the record that was cut short. */
const JOURNAL_BESIDE = /^grimspec\.save-journal\.[^/]*$/;

/**
 * Whether a file of a `.grimspec` is one computer's, which no commit takes.
 *
 * @param file - Its path inside the `.grimspec`.
 */
export const isOneComputers = (file: string) =>
  OWN_FILES.has(file) ||
  JOURNAL_BESIDE.test(file) ||
  OWN_FOLDERS.some((folder) => file.startsWith(`${folder}/`));

/**
 * The text of a `.grimspec`'s `.gitignore` once it ignores the uncompile's folder, or nothing when it
 * does already. It adds only the lines missing, at its end, and keeps every line the person wrote.
 *
 * @param text - What the `.gitignore` holds now: nothing where there is none.
 */
export const uncompileIgnored = (text: string) => ignoring(text, UNCOMPILE_IGNORED);

/**
 * The folder that holds a path's last part, such as a project's folder in the window: `''` for one
 * at the top.
 */
export const aboveOf = (dir: string) => dir.slice(0, dir.lastIndexOf('/'));

/**
 * Where the window holds a file, from its path inside the project: under the project's folder, or
 * beside it for a path that starts with `../`, such as a file the `.grimspec` keeps. The window never holds a path with `..` in it.
 *
 * @param dir - The project's folder in the window, such as `/p.scriv`.
 * @param file - The file's path inside the project, such as `../proposals/fix.patch`.
 */
export const inWindow = (dir: string, file: string) =>
  file.startsWith(`${BESIDE}/`) ? `${aboveOf(dir)}/${pathInGrimspec(file)}` : `${dir}/${file}`;

/**
 * A file's path inside the project, from where the window holds it: the reverse of `inWindow`.
 *
 * @param dir - The project's folder in the window, such as `/p.scriv`.
 * @param path - Where the window holds the file, such as `/proposals/fix.patch`.
 */
export const insideProject = (dir: string, path: string) =>
  path.startsWith(`${dir}/`)
    ? path.slice(dir.length + 1)
    : besideProject(path.slice(aboveOf(dir).length + 1));
