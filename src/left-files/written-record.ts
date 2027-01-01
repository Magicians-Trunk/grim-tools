/**
 * The record of the files that a project's compiles wrote on this computer, and that its ingests took
 * in: the hash of each, by its path from the folder that holds it. It says which files a compile may
 * offer to remove, and what the blocks of each page were, so that an ingest can tell which side changed.
 * git ignores it, so a fresh clone has none, and its first compile starts one. The projects of one
 * `.grimspec` can share the file, and each has its own files in it.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { at as inRepository, openRepository } from '@magicians/git-repository';
import { listFiles } from 'isomorphic-git';
import * as path from 'pathe';
import { bytesIfThere, heldOnDisk, isThere, writeFileWholeAsync } from 'scriv-tools';
import { z } from 'zod';
import { keptCompiledFolder } from '../grimspec/feature-files.ts';
import { featureText } from '../grimspec/grimspec-format.ts';
import { ownFolderIn, WRITTEN_FILES } from '../grimspec/kept-files.ts';
import { realPath } from '../run/real-paths.ts';

/** How often a side of a project holds each part of it, by the hash of the part. */
const partCounts = z.record(z.string(), z.number());

/** What the changes of a file did to one side of the project. */
const sideChanges = z.object({
  /** The parts that they took away, with how often the side still held each. */
  gone: partCounts,
  /** The parts that they brought, with how often the side held each before. */
  brought: partCounts,
  /** The words that they brought, with how often the side held each before. */
  words: partCounts,
});

/** What the changes of a file did to one side of the project. */
export type SideChanges = z.infer<typeof sideChanges>;

/** What the changes of a file did to the project, by each side that they changed. */
const itemChanges = z.record(z.string(), sideChanges);

/** What the changes of a file did to the project, by each side that they changed. */
export type ItemChanges = z.infer<typeof itemChanges>;

/** A file, as a compile wrote it or an ingest took it in. */
const writtenFile = z.object({
  /** The SHA-256 hash of the bytes that it had then. */
  hash: z.string(),
  /** A compile found that no page writes the file any more, and it stayed. */
  left: z.literal(true).optional(),
  /**
   * The items that hold what came in from the file, by ID, until a compile writes the file. A project
   * that holds none of them, as after an undo, never had the file.
   */
  items: z.array(z.string()).optional(),
  /**
   * What the changes of the file did to the project, until a compile writes the file. It tells a project
   * that holds them from one that git took back, also where something else changed that one since.
   */
  changes: itemChanges.optional(),
  /** No item named the file as a compile wrote it: an image, or a file that a script named. */
  unnamed: z.literal(true).optional(),
  /** A node or a person changed the file while the nodes of its compile ran, so it never goes. */
  unsure: z.literal(true).optional(),
  /** A compile to one file wrote it, so no compile to many files counts it as one of its own. */
  oneFile: z.literal(true).optional(),
  /** Its compile wrote pages under other names than their items give. */
  renamed: z.literal(true).optional(),
});

/** A file, as a compile wrote it or an ingest took it in. */
export interface WrittenFile extends z.infer<typeof writtenFile> {}

/** The files of a folder, by their paths from there. */
export type WrittenFiles = ReadonlyMap<string, WrittenFile>;

/** The files of each folder, by the folder's path from the folder that keeps the record. */
const writtenFolders = z.record(z.string(), z.record(z.string(), writtenFile));

/** What the record has of the blocks of a page as its file last came in or went out. */
const pageText = z.object({
  /** A hash of each block, as `textRecord` of scriv-tools gives them, and no text. */
  text: z.string(),
  /** The start of the hash of the bytes that `text` is from. None where no file had just these blocks. */
  of: z.string().optional(),
  /** The time of the last write of any item's text by then, in milliseconds, as the disk has it. */
  at: z.number(),
  /** The last commit by then. None outside git. */
  commit: z.string().optional(),
  /** The items that something wrote before a save took the file in, by ID. */
  written: z.array(z.string()).optional(),
  /**
   * The state of the project right before a save took the file in. The record of that save takes it away, so
   * one that stays says that the save ended with no record.
   */
  saving: z.string().optional(),
});

/** What the record has of the blocks of a page as its file last came in or went out. */
export interface PageText extends z.infer<typeof pageText> {}

/** The state of a folder whose files do not hold all of the project. No project has it. */
const NOT_WHOLE = '';

/**
 * The version of the record's form. A record of another version, or of none, is no record, so a compile
 * asks before it replaces a file that git does not have committed.
 */
const RECORD_VERSION = 2;

/** The record: the files of each project, by the `.scriv`'s path from the folder that keeps the record. */
const writtenRecord = z.object({
  version: z.literal(RECORD_VERSION),
  projects: z.record(z.string(), writtenFolders),
  /**
   * The folder of compiled files that each project last wrote to. It is one that it took files in from
   * only while the project had none.
   */
  last: z.record(z.string(), z.string()).default({}),
  /**
   * The state of each project as the files of a folder last held all of it, as `projectState` gives it,
   * by the folder. It is `NOT_WHOLE` once a write left some of it out.
   */
  states: z.record(z.string(), z.record(z.string(), z.string())).default({}),
  /**
   * What the blocks of each file of a folder were as it last came in or went out, by the folder and the
   * file.
   */
  texts: z.record(z.string(), z.record(z.string(), z.record(z.string(), pageText))).default({}),
  /**
   * The items that an ingest made, by the project and the item, each with the time of its last write
   * then, in milliseconds. An item with another time has text that something else wrote.
   */
  made: z.record(z.string(), z.record(z.string(), z.number())).default({}),
});

/** A project, and the `.grimspec` that holds or tracks it. */
export interface RecordedProject {
  /** The `.scriv`. */
  scriv: string;
  /** The `.grimspec`, which can be beside the `.scriv`. */
  grimspec: string;
}

/** Where the record is, and the folder whose files it names. */
export interface WrittenPlace extends RecordedProject {
  /** Reads and writes the record, and reads the files that it names. */
  fileSystem: FileCalls;
  /** The folder that keeps the record: the `.grimspec`, or the `.scriv`'s own folder in it. */
  keeper: string;
  /** The full path of the folder that the compile writes to, or that the ingest reads. */
  folder: string;
  /**
   * Git tracks the record, so another computer can have written it, and it can name files that no
   * compile here wrote. So no file goes by it. It still says which files a compile may write again.
   */
  isTracked: boolean;
}

/** A path as a disk that ignores letter case finds it. */
const folded = (file: string) => file.normalize('NFC').toLowerCase();

/** Whether git tracks the record in a folder. */
async function isRecordTracked(fileSystem: FileCalls, keeper: string): Promise<boolean> {
  if (!(await isThere(fileSystem, path.join(keeper, WRITTEN_FILES)))) {
    return false;
  }
  const repository = await openRepository(keeper, fileSystem);
  if (repository === undefined) {
    return false;
  }
  const record = folded(path.join(repository.inside, WRITTEN_FILES));
  return (await listFiles(inRepository(repository))).some((file) => folded(file) === record);
}

/**
 * Where the record of a project's files is, and the folder whose files it names.
 *
 * @param project - The `.scriv`, and the `.grimspec` that keeps the record.
 */
export async function writtenPlace(
  { scriv, grimspec }: RecordedProject,
  folder: string,
  fileSystem: FileCalls,
): Promise<WrittenPlace> {
  const inside = path.relative(
    await realPath(fileSystem, grimspec),
    await realPath(fileSystem, scriv),
  );
  const keeper = inside.startsWith('../') ? path.join(grimspec, ownFolderIn(inside)) : grimspec;
  const isTracked = await isRecordTracked(fileSystem, keeper);
  return { fileSystem, scriv, grimspec, keeper, folder, isTracked };
}

/** The record as its file holds it. One that is not there, or is no record, holds nothing. */
async function readRecord({
  fileSystem,
  keeper,
}: WrittenPlace): Promise<z.infer<typeof writtenRecord>> {
  const bytes = await bytesIfThere(fileSystem, path.join(keeper, WRITTEN_FILES));
  try {
    return writtenRecord.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    // aislop-ignore-next-line ai-slop/hidden-fallback -- with no record, a compile offers no file
    return { version: RECORD_VERSION, projects: {}, last: {}, states: {}, texts: {}, made: {} };
  }
}

/** The name in the record of the project or of a folder, which holds however a link leads there. */
async function keyOf({ fileSystem, keeper }: WrittenPlace, at: string): Promise<string> {
  return path.relative(await realPath(fileSystem, keeper), await realPath(fileSystem, at));
}

/** The files that the record has of a folder. */
export async function readWritten(place: WrittenPlace): Promise<Map<string, WrittenFile>> {
  const { projects } = await readRecord(place);
  const folders = projects[await keyOf(place, place.scriv)] ?? {};
  return new Map(Object.entries(folders[await keyOf(place, place.folder)] ?? {}));
}

/** What the blocks of each file of the folder were as it last came in or went out, by its path from there. */
export async function readTexts(place: WrittenPlace): Promise<Map<string, PageText>> {
  const { texts } = await readRecord(place);
  const folders = texts[await keyOf(place, place.scriv)] ?? {};
  return new Map(Object.entries(folders[await keyOf(place, place.folder)] ?? {}));
}

/** The items of the project that an ingest made, by ID, each with the time of its last write then. */
export async function readMade(place: WrittenPlace): Promise<Map<string, number>> {
  const { made } = await readRecord(place);
  return new Map(Object.entries(made[await keyOf(place, place.scriv)] ?? {}));
}

/** The full path of each folder that the record has files of, with the files by their paths from there. */
export async function writtenFoldersOf(place: WrittenPlace): Promise<Map<string, WrittenFiles>> {
  const { projects } = await readRecord(place);
  const folders = projects[await keyOf(place, place.scriv)] ?? {};
  const keeper = await realPath(place.fileSystem, place.keeper);
  return new Map(
    Object.entries(folders).map(([folder, files]) => [
      path.join(keeper, folder),
      new Map(Object.entries(files)),
    ]),
  );
}

/** The state that the project had as the files of the folder last held all of it, or none where they never did. */
export async function readState(place: WrittenPlace): Promise<string | undefined> {
  const { states } = await readRecord(place);
  return states[await keyOf(place, place.scriv)]?.[await keyOf(place, place.folder)];
}

/**
 * Does work that reads the record and writes it, while no other process writes the record. So two
 * compiles to one folder keep the entries of each other.
 */
export const withRecord = <T>(
  { fileSystem, scriv, grimspec }: Pick<WrittenPlace, 'fileSystem' | 'scriv' | 'grimspec'>,
  work: () => Promise<T>,
): Promise<T> => heldOnDisk([scriv, grimspec], fileSystem, work);

/** Keeps the state that the project has as the files of the folder hold all of it, once they came in. */
export const keepState = (place: WrittenPlace, state: string): Promise<void> =>
  withRecord(place, async () => {
    await writeWritten(place, await readWritten(place), { state, last: 'whereNone' });
  });

/**
 * The files that a compile wrote for the pages of a project, or that an ingest took in, by their full
 * real paths. It leaves out a file that no item named as a compile wrote it, such as an image, unless a
 * compile found that no page needs it any more: nothing says which page such a file is from. It leaves
 * out the one file of a compile to one file too, which is no page.
 *
 * @returns For each file, the items that hold what came in from it, by ID. None for one that a compile
 *   wrote since.
 */
export async function writtenPages(
  project: RecordedProject,
  fileSystem: FileCalls,
): Promise<Map<string, string[]>> {
  const place = await writtenPlace(project, project.grimspec, fileSystem);
  const { projects } = await readRecord(place);
  const folders = projects[await keyOf(place, place.scriv)] ?? {};
  const keeper = await realPath(fileSystem, place.keeper);
  return new Map(
    Object.entries(folders).flatMap(([folder, files]) =>
      Object.entries(files)
        .filter(([, { unnamed, left, oneFile }]) => !oneFile && (!unnamed || left))
        .map(([file, { items = [] }]) => [path.join(keeper, folder, file), items] as const),
    ),
  );
}

/** The full path of the folder of compiled files that the project wrote to last, if the record has one. */
export async function lastWrittenFolder(place: WrittenPlace): Promise<string | undefined> {
  const { last } = await readRecord(place);
  const folder = last[await keyOf(place, place.scriv)];
  return folder === undefined
    ? undefined
    : path.join(await realPath(place.fileSystem, place.keeper), folder);
}

/** What the record keeps beside the files of a folder. */
interface KeptBeside {
  /** The state of the project, where the files of the folder now hold all of it. */
  state?: string;
  /** Whether a write left some of the project out, so that the folder holds all of no state. */
  isPart?: boolean;
  /**
   * Whether the folder of compiled files that the project wrote to last stays that one: for a file
   * that is no page of a folder it `stays`, and an ingest names its folder only `whereNone` is there.
   */
  last?: 'stays' | 'whereNone';
  /** What the blocks of each file of the folder are now. By default, they stay as the record has them. */
  texts?: ReadonlyMap<string, PageText>;
  /** The items that an ingest made, with the time of the last write of each. By default, they stay. */
  made?: ReadonlyMap<string, number>;
}

/** Whether a folder of compiled files that the record or the `.grimspec` names is still there. */
async function hasFolder(
  { fileSystem, scriv, grimspec, keeper }: WrittenPlace,
  last: string | undefined,
): Promise<boolean> {
  const kept = await keptCompiledFolder(fileSystem, path.join(grimspec, path.basename(scriv)));
  const folders = [
    ...(last === undefined ? [] : [path.join(await realPath(fileSystem, keeper), last)]),
    ...(kept === undefined ? [] : [path.resolve(grimspec, kept)]),
  ];
  const areThere = await Promise.all(folders.map((folder) => isThere(fileSystem, folder)));
  return areThere.includes(true);
}

/**
 * Keeps the files of a folder in the record. It makes no `.grimspec` again that a person moved or
 * deleted.
 */
export const writeWritten = (
  place: WrittenPlace,
  files: WrittenFiles,
  beside: KeptBeside = {},
): Promise<void> => withRecord(place, () => writeNow(place, files, beside));

/** Keeps the files of a folder in the record, as {@link writeWritten} does. */
async function writeNow(
  place: WrittenPlace,
  files: WrittenFiles,
  { state, isPart = false, last: rule, texts, made }: KeptBeside,
): Promise<void> {
  const { fileSystem, grimspec, keeper } = place;
  await fileSystem.stat(grimspec);
  const { projects, last, states, texts: held, made: known } = await readRecord(place);
  const project = await keyOf(place, place.scriv);
  const folder = await keyOf(place, place.folder);
  const folders = { ...projects[project], [folder]: Object.fromEntries(files) };
  // A project that a Make Project node makes is in the record too, and holds no compiled file.
  const isMade = path.extname(folder) === '.scriv';
  const keepsLast =
    rule === 'stays' || (rule === 'whereNone' && (await hasFolder(place, last[project])));
  const now = isPart ? NOT_WHOLE : state;
  const record: z.infer<typeof writtenRecord> = {
    version: RECORD_VERSION,
    projects: { ...projects, [project]: folders },
    last: isMade || keepsLast ? last : { ...last, [project]: folder },
    states:
      now === undefined ? states : { ...states, [project]: { ...states[project], [folder]: now } },
    texts:
      texts === undefined
        ? held
        : { ...held, [project]: { ...held[project], [folder]: Object.fromEntries(texts) } },
    made:
      made === undefined || (made.size === 0 && known[project] === undefined)
        ? known
        : { ...known, [project]: Object.fromEntries(made) },
  };
  await fileSystem.mkdir(keeper, { recursive: true });
  await writeFileWholeAsync(fileSystem, path.join(keeper, WRITTEN_FILES), featureText(record));
}
