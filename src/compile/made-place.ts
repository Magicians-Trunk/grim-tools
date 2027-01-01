/**
 * Where a Make Project node puts its project, and what a `.grimspec` around it keeps: how its files
 * write lists and tables. A `.scriv` alone has no place for that.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { folderStyle, isThere, linkOutOf, projectDocuments, textBytes } from 'scriv-tools';
import type { MarkdownStyle, Project, SaveResult } from 'scriv-tools';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import {
  GRIMSPEC_STYLE,
  keepsMarkdownStyle,
  keptFile,
  writeMarkdownStyle,
} from '../grimspec/feature-files.ts';
import { writeIn } from '../grimspec/file-steps.ts';
import { takesFolderStyle } from '../grimspec/folder-markdown-style.ts';
import { isGrimSpecFolder } from '../grimspec/grimspec-format.ts';
import { GRIMSPEC_IGNORES, ownFilesIgnored, WRITTEN_FILES } from '../grimspec/kept-files.ts';
import { projectPlace } from '../grimspec/project-place.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import type { WrittenPlace } from '../left-files/written-record.ts';
import { markdownStyleIn } from './kept-order.ts';

/** What the place of a run's project goes by. */
export interface MadeRun {
  /** The node's settings. */
  settings: NodeSettings<'make-project'>;
  /** Where the project goes. */
  fileSystem: FileCalls;
  /** The place of the project that the run makes. */
  made: ProjectPlace;
}

/**
 * The place of the project that the settings name. A `.grimspec` that is not there yet gets a `.scriv`
 * of its own name. Where one is beside it, that one is the project, and the run moves it in.
 *
 * Each `..` goes before any link is followed, so the check of the place and each write go to one path.
 */
export async function madeAt(named: string, fileSystem: FileCalls): Promise<ProjectPlace> {
  const project = path.resolve(named);
  if (!isGrimSpecFolder(project)) {
    return { scriv: project, grimspec: undefined };
  }
  if (await isThere(fileSystem, project)) {
    return await projectPlace(project, fileSystem);
  }
  const name = path.basename(project, path.extname(project));
  const beside = path.join(path.dirname(project), `${name}.scriv`);
  const scriv = (await isThere(fileSystem, beside)) ? beside : path.join(project, `${name}.scriv`);
  return { scriv, grimspec: project };
}

/** Stops a run whose project is the one that the compile reads, by any path that leads there. */
export async function refuseSource({
  settings,
  made,
  source,
  fileSystem,
}: MadeRun & { source: Project }): Promise<void> {
  const [written, read] = await Promise.all(
    [made.scriv, source.dir].map((dir) => fileSystem.realpath(dir)),
  );
  if (written === read) {
    throw new Error(
      `${settings.project} is the project that the compile reads. Give the Make Project node the path of another project.`,
    );
  }
}

/** Whether the project is beside the `.grimspec` that is to hold it, so that the run moves it in. */
export const movesIn = ({ scriv, grimspec }: ProjectPlace): boolean =>
  grimspec !== undefined && path.dirname(scriv) === path.dirname(grimspec);

/** The folder that the choices of a `.grimspec` go by, or none for a `.scriv` with none. */
const keptBy = ({ scriv, grimspec }: ProjectPlace): string | undefined =>
  grimspec === undefined ? undefined : path.join(grimspec, path.basename(scriv));

/** What becomes of the style of the files' lists and tables. */
export interface FilesStyle {
  /** The style, where the project takes it. */
  style?: Required<MarkdownStyle>;
  /** Whether the project writes lists and tables in another way, and keeps to its own. */
  staysOut?: boolean;
}

/**
 * The style of the files' lists and tables, where the project takes it, as an ingest does. Only a
 * `.grimspec` has a place to keep one. A project that moves into its `.grimspec` as the node made it
 * takes the style too, since all its text is from the node's files.
 *
 * @param asMade - Whether the project is as the node made it.
 */
export async function styleTaken(
  project: Project,
  { made, settings, fileSystem }: MadeRun,
  root: string,
  asMade: boolean,
): Promise<FilesStyle> {
  const kept = keptBy(made);
  if (kept === undefined || (await keepsMarkdownStyle(fileSystem, kept))) {
    return {};
  }
  const documents = projectDocuments(project.dir, project.files).promises;
  const style = {
    ...GRIMSPEC_STYLE,
    ...(await folderStyle(project.files.promises, root, settings.ingest.ignore)),
  };
  if (asMade || (await takesFolderStyle(project, documents, fileSystem, kept))) {
    return { style };
  }
  const usual = new Map<string, unknown>(Object.entries(GRIMSPEC_STYLE));
  return { staysOut: Object.entries(style).some(([key, value]) => usual.get(key) !== value) };
}

/** How the project writes lists and tables already, as its `.grimspec` keeps it. */
export const styleKept = async ({
  made: { scriv, grimspec },
  fileSystem,
}: MadeRun): Promise<MarkdownStyle | undefined> =>
  grimspec === undefined ? undefined : await markdownStyleIn(fileSystem, { scriv, grimspec });

/**
 * Runs the write of a project. A `.grimspec` that is new goes away again where the write fails. A
 * project that moves in later is written where it is.
 */
export async function inPlace<Taken extends { saved: SaveResult }>(
  { made, fileSystem }: MadeRun,
  write: () => Promise<Taken>,
): Promise<Taken> {
  const { grimspec } = made;
  if (grimspec === undefined || movesIn(made) || (await isThere(fileSystem, grimspec))) {
    return await write();
  }
  try {
    const taken = await write();
    const ignores = path.join(grimspec, GRIMSPEC_IGNORES);
    await writeIn(fileSystem, ignores, textBytes(ownFilesIgnored('')!));
    return { ...taken, saved: { ...taken.saved, written: [ignores, ...taken.saved.written] } };
  } catch (failed) {
    await fileSystem.rm(grimspec, { recursive: true, force: true });
    throw failed;
  }
}

/** Each link to a folder in a project that is there. */
async function linkedFolders(scriv: string, fileSystem: FileCalls): Promise<string[]> {
  if (!(await isThere(fileSystem, scriv))) {
    return [];
  }
  const entries = await fileSystem.readdir(scriv, { withFileTypes: true, recursive: true });
  const links = entries
    .filter((entry) => !entry.isDirectory() && !entry.isFile())
    .map(({ parentPath, name }) => path.join(parentPath, name));
  const found = await Promise.all(links.map((link) => fileSystem.stat(link)));
  return links.filter((_, at) => found[at]!.isDirectory());
}

/**
 * Stops before a run writes through a link that leads out of the `.scriv` or the `.grimspec` that it is
 * in: a folder of the project, the file that keeps its style, or the record of what the node wrote.
 */
export async function refuseLeaving(
  { made: { scriv, grimspec }, fileSystem }: MadeRun,
  record: Pick<WrittenPlace, 'grimspec' | 'keeper'> | undefined,
): Promise<void> {
  const kept = keptBy({ scriv, grimspec });
  const writes = (await linkedFolders(scriv, fileSystem)).map((at) => ({ folder: scriv, at }));
  if (kept !== undefined) {
    writes.push({ folder: grimspec!, at: keptFile(kept, 'compile') });
  }
  if (record !== undefined) {
    writes.push({ folder: record.grimspec, at: path.join(record.keeper, WRITTEN_FILES) });
  }
  for (const { folder, at } of writes) {
    const leaving = await linkOutOf(fileSystem, folder, at);
    if (leaving !== undefined) {
      throw new Error(
        `${leaving.link} is a link that leads out of ${folder}, to ${leaving.to}, so the node writes nothing. Remove the link, then run the node again.`,
      );
    }
  }
}

/** Keeps the style that the project took in its `.grimspec`, and gives the files that hold it. */
export async function keepStyle(
  { made, fileSystem }: MadeRun,
  style: Required<MarkdownStyle> | undefined,
): Promise<string[]> {
  if (style === undefined) {
    return [];
  }
  const kept = keptBy(made)!;
  await writeMarkdownStyle(fileSystem, kept, style);
  return (await keepsMarkdownStyle(fileSystem, kept)) ? [keptFile(kept, 'compile')] : [];
}
