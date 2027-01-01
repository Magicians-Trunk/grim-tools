/**
 * The files that no page writes any more: a page moved to another file, went to the Trash or joined
 * another page, and its old file stayed on the disk. A compile to files offers to remove each one that
 * it wrote before, or that an ingest took in, while the file has the bytes that it had then.
 */
import * as path from 'pathe';
import {
  bytesIfThere,
  isOutside,
  isThere,
  linkOutOf,
  namesFile,
  sameBytes,
  textBytes,
} from 'scriv-tools';
import { hashOf } from '../run/hash-of.ts';
import type { KnownFile } from '../run/node-files.ts';
import { realPath } from '../run/real-paths.ts';
import { reasonOf } from '../run/tools.ts';
import { statusIn } from './git-status.ts';
import type { NamedFiles } from './named-files.ts';
import { filesOfOthers } from './other-projects.ts';
import { plainLinksTo } from './plain-links.ts';
import type { PlainLink } from './plain-links.ts';
import { withoutLook } from './updated-files.ts';
import { blocksOf, withTexts } from './page-texts.ts';
import { readState, readTexts, readWritten, withRecord, writeWritten } from './written-record.ts';
import { projectState } from './written-state.ts';
import type { WrittenFile, WrittenPlace } from './written-record.ts';

/** The pages of a compile to files. Each path is from the folder that it writes to. */
export interface CompiledPages {
  /** What the compile wrote to each file, images included, as the tools after Write left it. */
  written: ReadonlyMap<string, string | Uint8Array>;
  /** What the items of the project name, as `namedFiles` gives it. */
  named: NamedFiles;
  /** What the items name that the project's own compile takes, as `takenFiles` gives it. */
  taken: ReadonlySet<string>;
  /** The files that the compile made, where a script in the place of Write can give them other names. */
  compiled?: readonly string[];
  /** The files of the compile that stayed as something else changed them, so it wrote none of them. */
  kept?: readonly string[];
  /**
   * By which bytes the project knows files of `written`, once the nodes after the write ended, as
   * `knownFile` gives them. It knows any other by its bytes in `written`.
   */
  known?: ReadonlyMap<string, KnownFile>;
  /** The state of the project as the compile read it (see: `projectState`). With none, it is as it is now. */
  state?: string | undefined;
}

/** A file that the file system did not remove. */
export interface FailedRemoval {
  /** The path of the file from the folder of the compiled files. */
  file: string;
  /** What the file system gave. */
  why: string;
}

/** What became of the files that no page writes any more. Each path is from the folder. */
export interface SettledFiles {
  /** Those removed, or in a dry run, those that would go. */
  removed: string[];
  /** Those that stay, since nobody agreed to remove them. */
  stay: string[];
  /** Those that stay with no question, since git tracks the record that names them. */
  tracked: string[];
  /** Those that stay because someone changed them since the compile or the ingest. */
  changed: string[];
  /** Those that should go, and that the file system did not remove. */
  failed: FailedRemoval[];
  /** The plain links of the pages to those removed, which the removal breaks. */
  broken: PlainLink[];
}

/** What a look at a file of the record finds. */
type Look =
  /** Nothing is there, or the path is a file that a page or another project writes. */
  | 'gone'
  /** It has the bytes that it had, and nothing keeps it from a removal. */
  | 'left'
  /** Someone changed it since. */
  | 'changed'
  /** git ignores it, or a link leads it out of the folder. */
  | 'kept'
  /** The project holds nothing that came in from it, or another project can't be read. */
  | 'unsure';

/** Looks at files of the record that no page writes, by what the record has of them. */
async function looks(
  place: WrittenPlace,
  record: ReadonlyMap<string, WrittenFile>,
  files: readonly string[],
  { files: names, items }: NamedFiles,
): Promise<Map<string, Look>> {
  if (files.length === 0) {
    return new Map();
  }
  const { fileSystem, folder } = place;
  const full = (file: string) => path.join(folder, file);
  // git gives no status of a file that it ignores. Where no repository holds the folder, it ignores none.
  const taken = await statusIn(fileSystem, folder, files);
  const places = new Set(
    await Promise.all([...names].map((file) => realPath(fileSystem, full(file)))),
  );
  const isWithout = withoutLook(place);
  // Another project that can't be read can write each of the files, so none of them goes.
  const others = await filesOfOthers(place).catch(() => undefined);
  async function lookAt(file: string): Promise<Look> {
    const at = full(file);
    const stats = await fileSystem.lstat(at).catch(() => undefined);
    const real = await realPath(fileSystem, at);
    if (stats === undefined || places.has(real) || others?.has(real)) {
      return 'gone';
    }
    const entry = record.get(file)!;
    const { hash, changes, unsure } = entry;
    // A file whose changes came in names the items that hold them. One that names none says nothing.
    const made = entry.items ?? (changes && []);
    const isGone = made?.some((id) => items.has(id)) === false;
    if (others === undefined || isGone || (await isWithout(entry))) {
      return 'unsure';
    }
    const leaves = isOutside(folder, at) || (await linkOutOf(fileSystem, folder, at)) !== undefined;
    if (leaves || !stats.isFile() || taken?.has(file) === false) {
      return 'kept';
    }
    const isSameNow = !unsure && (await hashOf(await fileSystem.readFile(at))) === hash;
    return isSameNow ? 'left' : 'changed';
  }
  const found = new Map<string, Look>();
  for (const file of files) {
    found.set(file, await lookAt(file));
  }
  return found;
}

/** Whether a compile wrote pages under other names than their items give, as a script can. */
function isRenamed({ written, compiled = [], kept = [], named }: CompiledPages): boolean {
  const isNamed = (file: string) =>
    (written.has(file) || kept.includes(file)) && named.files.has(path.normalize(file));
  const files = [...compiled, ...written.keys()];
  return files.some((file) => namesFile(file) && !isNamed(file)) || !files.some(isNamed);
}

/**
 * Whether a compile wrote each page, of some that items name, that has a file on the disk. Where pages have other names than their items give, the disk
 * does not say which pages have a file, so the compile has to write each of them.
 *
 * @param pages - The files that the items name.
 */
async function isWhole(
  { fileSystem, folder }: WrittenPlace,
  { written, compiled = [] }: Pick<CompiledPages, 'written' | 'compiled'>,
  pages: ReadonlySet<string>,
  renamed: boolean,
): Promise<boolean> {
  const full = (file: string) => path.join(folder, file);
  const done = new Set<string>();
  for (const file of [...compiled, ...written.keys()]) {
    done.add(await realPath(fileSystem, full(file)));
  }
  for (const file of [...pages].filter(namesFile)) {
    const isDone = done.has(await realPath(fileSystem, full(file)));
    if (!isDone && (renamed || (await isThere(fileSystem, full(file))))) {
      return false;
    }
  }
  return true;
}

/**
 * The files of the record that no page writes any more. One that no item named, such as an image, is
 * one only after a whole compile, since a page that this compile left out can still need it.
 */
async function unwritten(
  place: WrittenPlace,
  record: ReadonlyMap<string, WrittenFile>,
  names: ReadonlySet<string>,
  pages: CompiledPages,
): Promise<string[]> {
  const files = [...record].filter(([file, { oneFile }]) => !oneFile && !names.has(file));
  const unnamed = files.filter(([, { unnamed: is }]) => is);
  const renamed = isRenamed(pages) || unnamed.some(([, file]) => file.renamed);
  // A page that this compile left out can still need a file that no item names.
  const whole = unnamed.length > 0 && (await isWhole(place, pages, pages.named.files, renamed));
  return files.flatMap(([file, { unnamed: is }]) => (is && !whole ? [] : [file])).toSorted();
}

/** Removes files, and takes each one that went out of the record, also where another cannot go. */
async function removeFiles(
  place: WrittenPlace,
  record: Map<string, WrittenFile>,
  files: readonly string[],
): Promise<Pick<SettledFiles, 'removed' | 'failed'>> {
  const removed: string[] = [];
  const failed: FailedRemoval[] = [];
  for (const file of files) {
    try {
      await place.fileSystem.rm(path.join(place.folder, file));
      record.delete(file);
      removed.push(file);
    } catch (refused) {
      failed.push({ file, why: reasonOf(refused) });
    }
  }
  await writeWritten(place, record);
  return { removed, failed };
}

const bytesOf = (content: string | Uint8Array) =>
  typeof content === 'string' ? textBytes(content) : content;

/** Whether someone changed a file of a compile after its write, so that it no longer holds the page. */
function isEdited(
  [file, content]: [string, string | Uint8Array],
  { known }: Pick<CompiledPages, 'known'>,
): boolean {
  const left = known?.get(file);
  return left !== undefined && !sameBytes(left.bytes, bytesOf(content));
}

/** What the record keeps of a file that a compile wrote. */
async function entryOf(
  file: string,
  content: string | Uint8Array,
  { named, known }: Pick<CompiledPages, 'named' | 'known'>,
): Promise<WrittenFile> {
  const { bytes, unsure }: KnownFile = known?.get(file) ?? { bytes: bytesOf(content) };
  return {
    hash: await hashOf(bytes),
    ...(unsure ? { unsure } : {}),
    ...(named.files.has(path.normalize(file)) ? {} : { unnamed: true }),
  };
}

/**
 * The record once a compile wrote its pages, by what a look found of the files that no page writes. A
 * file that is not there leaves it, such as one that somebody deleted of a page left out.
 */
async function recordAfter(
  { fileSystem, folder }: WrittenPlace,
  record: ReadonlyMap<string, WrittenFile>,
  first: ReadonlyMap<string, Look>,
  pages: CompiledPages,
): Promise<Map<string, WrittenFile>> {
  const after = new Map<string, WrittenFile>();
  for (const [file, { left: _left, ...had }] of record) {
    const look = first.get(file);
    if (look !== 'gone' && (await isThere(fileSystem, path.join(folder, file)))) {
      after.set(file, look === undefined || look === 'unsure' ? had : { ...had, left: true });
    }
  }
  const renamed = isRenamed(pages);
  for (const [file, content] of pages.written) {
    const entry = await entryOf(file, content, pages);
    after.set(file, renamed ? { ...entry, renamed } : entry);
  }
  return after;
}

/** Each file that a page of the project has, by its path from the folder. */
const pagesOf = ({ written, named, kept = [] }: CompiledPages): Set<string> =>
  new Set([...written.keys(), ...kept, ...named.files].map((file) => path.normalize(file)));

/** The files of the record that no page writes, and what a look finds of each. It writes nothing. */
async function foundLeft(place: WrittenPlace, pages: CompiledPages, names: Set<string>) {
  const before = await readWritten(place);
  const files = await unwritten(place, before, names, pages);
  const first = await looks(place, before, files, { files: names, items: pages.named.items });
  return { before, files, first };
}

/** Keeps what a compile wrote in the record, and gives the files that no page writes. */
async function keepCompiled(place: WrittenPlace, pages: CompiledPages, names: Set<string>) {
  const { written, kept = [] } = pages;
  const { before, files, first } = await foundLeft(place, pages, names);
  const record = await recordAfter(place, before, first, pages);
  const isAll = kept.length === 0 && ![...written].some((each) => isEdited(each, pages));
  const state = pages.state ?? (await projectState(place));
  // The pages that a compile leaves out stay whole while the project is as it was.
  const isKept = isAll && (await readState(place)) === state;
  const whole = isKept || (isAll && (await isWhole(place, pages, pages.taken, isRenamed(pages))));
  const had = await readTexts(place);
  const { all } = await withTexts(place, had, await blocksOf(had, written));
  // A file that the record lets go is none of the project's any more.
  const texts = new Map([...all].filter(([file]) => record.has(file) || !before.has(file)));
  await writeWritten(place, record, { ...(whole ? { state } : { isPart: true }), texts });
  return { files, first };
}

/**
 * Removes the files that the person agreed to, by one more look at each. Another compile can have
 * written one while the question showed, and such a file stays.
 */
async function removeLeft(place: WrittenPlace, offered: readonly string[], named: NamedFiles) {
  const record = await readWritten(place);
  const still = offered.filter((file) => record.get(file)?.left);
  const now = await looks(place, record, still, named);
  const left = still.filter((file) => now.get(file) === 'left');
  return { now, ...(await removeFiles(place, record, left)) };
}

/**
 * Keeps what a compile to files wrote, and removes each file that no page writes any more, where the
 * person agrees. Call it once every file is written, so that no file goes where a write failed. It
 * looks at each file again right before it goes. With no record, it finds no such file.
 *
 * @param place - The folder that the compile wrote to, and where the record is. With `dryRun`, it
 *   changes nothing.
 * @param pages - What the compile wrote, and what the project names.
 * @param choose - Whether these files go, with each plain link of the pages to one. It is not called
 *   for none.
 * @returns What became of each file.
 */
export async function settleLeft(
  place: WrittenPlace & { dryRun?: boolean | undefined },
  pages: CompiledPages,
  choose: (files: readonly string[], links: readonly PlainLink[]) => Promise<boolean>,
): Promise<SettledFiles> {
  const { written } = pages;
  const names = pagesOf(pages);
  const { files, first } = await (place.dryRun
    ? foundLeft(place, pages, names)
    : withRecord(place, () => keepCompiled(place, pages, names)));
  const which = (found: ReadonlyMap<string, Look>, wanted: Look) =>
    files.filter((file) => found.get(file) === wanted);
  const offered = which(first, 'left');
  const changed = which(first, 'changed');
  const links = plainLinksTo(written, offered);
  if (place.isTracked) {
    return { removed: [], stay: [], tracked: offered, changed, failed: [], broken: [] };
  }
  if (offered.length === 0 || !(await choose(offered, links))) {
    return { removed: [], stay: offered, tracked: [], changed, failed: [], broken: [] };
  }
  if (place.dryRun) {
    return { removed: offered, stay: [], tracked: [], changed, failed: [], broken: links };
  }
  const { now, removed, failed } = await withRecord(place, () =>
    removeLeft(place, offered, { files: names, items: pages.named.items }),
  );
  const broken = links.filter(({ file }) => removed.includes(file));
  return {
    removed,
    stay: [],
    tracked: [],
    changed: [...changed, ...which(now, 'changed')].toSorted(),
    failed,
    broken,
  };
}

/**
 * Keeps what a compile wrote, and offers to remove nothing: a compile to one file, or one that failed
 * after its write. The next one then knows the files as its own. A file that has other bytes than the
 * compile wrote keeps what the record has of it, unless `known` has it.
 *
 * @param place - The folder that the compile wrote to, and where the record is.
 * @param pages - What the compile wrote to each file, and what the items of the project name.
 * @param oneFile - Whether it is a compile to one file.
 */
export const keepWritten = (
  place: WrittenPlace,
  pages: Pick<CompiledPages, 'written' | 'known' | 'named'>,
  oneFile = false,
): Promise<void> => withRecord(place, () => addWritten(place, pages, oneFile));

/** Does what {@link keepWritten} does, while no other process writes the record. */
async function addWritten(
  place: WrittenPlace,
  pages: Pick<CompiledPages, 'written' | 'known' | 'named'>,
  oneFile = false,
): Promise<void> {
  const record = await readWritten(place);
  let isAsBefore = (await readState(place)) === (await projectState(place));
  const kept: [string, string | Uint8Array][] = [];
  for (const [file, content] of pages.written) {
    const bytes = bytesOf(content);
    const now = await bytesIfThere(place.fileSystem, path.join(place.folder, file));
    if (pages.known?.has(file) || (now !== undefined && sameBytes(now, bytes))) {
      const entry = await entryOf(file, content, pages);
      record.set(file, oneFile ? { ...entry, oneFile } : entry);
      kept.push([file, content]);
    } else {
      isAsBefore = false;
    }
  }
  const had = await readTexts(place);
  const { all: texts } = await withTexts(place, had, await blocksOf(had, kept));
  await writeWritten(place, record, oneFile ? { last: 'stays' } : { isPart: !isAsBefore, texts });
}

/** What a look finds of a file that is no old one. */
const NOT_OLD: ReadonlySet<Look> = new Set(['gone', 'unsure']);

/**
 * The old files that an ingest and an uncompile leave out: each that a compile found that no page
 * writes, and that is still there, also where someone changed it since.
 *
 * @param place - The folder, and where the record is.
 * @param namedNow - Gives what the items of the project name now, as `namedFiles` does. It is not called
 *   where the record has no old file.
 */
export async function oldFiles(
  place: WrittenPlace,
  namedNow: () => Promise<NamedFiles>,
): Promise<string[]> {
  const record = await readWritten(place);
  const left = [...record.keys()].filter((file) => record.get(file)!.left).toSorted();
  if (left.length === 0) {
    return [];
  }
  const named = await namedNow();
  const old = left.filter((file) => !named.files.has(file));
  const found = await looks(place, record, old, named);
  return [...found].flatMap(([file, look]) => (NOT_OLD.has(look) ? [] : [file]));
}
