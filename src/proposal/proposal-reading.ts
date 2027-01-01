/**
 * A proposal's files in the `proposals/` folder of the project's `.grimspec`: its patch, which the open project reads and
 * refuses in plain words, the marks kept beside it, and the files that it starts from.
 */
import {
  adaptiveTitleAsync,
  bytesIfThere,
  CHECKSUMS,
  flatten,
  isFailedRead,
  openInMemory,
  textBytes,
} from 'scriv-tools';
import type { ProjectVersion } from 'scriv-tools';
import type { Patch } from './patch-types.ts';
import { keptFor } from './open-project.ts';
import type { OpenProject } from './open-project.ts';
import type { FileWords } from './words.ts';
import { namesIn, removeIn, writeIn } from '../grimspec/file-steps.ts';
import { MARKS_EXTENSION, PROPOSAL_EXTENSION } from '../grimspec/grimspec-format.ts';
import { inWindow, PROPOSALS } from '../grimspec/kept-files.ts';
import { PatchError } from './patch-types.ts';
import { blobName } from './patch-write.ts';
import { inProject, readPatch } from './project-patch.ts';

/** What the person said of a change: made, or dropped. */
export type Mark = 'approved' | 'denied';

/**
 * A change's mark as the project keeps it beside the patch: the person's decision, if any, and
 * whether they typed over it in Edit mode. The project holds a change typed over as the person
 * left it. So Apply Decided never makes the proposal's own text of it, whichever way the person
 * decides it. A change settled with another proposal's change to the same paragraph is `shared`
 * too, with the ID of its document: it is decided once the project holds the paragraph, though it
 * shows no more. On disk, the mark is the decision alone, or `{ "typed": true, "mark": … }` for a
 * change typed over, with `"shared": "<ID>"` for one settled with another proposal's. Where the
 * person typed over some of the paragraphs of a change, `typed` lists those by their places in it,
 * from 0, and the others stay the proposal's.
 */
export interface KeptMark {
  /** The person's decision. None where they typed over the change and decided nothing. */
  mark?: Mark;
  /** What they typed over: all of the change, or its paragraphs at these places, from 0. */
  typed?: true | number[];
  /** The ID of the document of a change settled with another proposal's change. */
  shared?: string;
}

export const nameOf = (file: string) => file.slice(0, -PROPOSAL_EXTENSION.length);
export const placeOf = ({ project }: OpenProject, name: string, ending: string) =>
  inWindow(project.dir, `${PROPOSALS}/${name}${ending}`);
/** The project's folder's name, which a patch's paths go through. */
export const folderOf = ({ project }: OpenProject) => project.dir.split('/').at(-1)!;

/** The patch of a proposal, read. */
export const patchOf = async (open: OpenProject, name: string): Promise<Patch> =>
  readPatch(await open.files.promises.readFile(placeOf(open, name, PROPOSAL_EXTENSION)));

/** A file of the project as it stands, by its path inside it, or nothing where it isn't there. */
export const current = ({ project, files }: OpenProject, inside: string) =>
  bytesIfThere(files.promises, `${project.dir}/${inside}`);

/**
 * Where a path the patch names is inside the project. `patchedFiles` has refused any path outside
 * it.
 */
const insideOf = (open: OpenProject, path: string) => inProject(path, folderOf(open))!;

/**
 * The first part of the patch for each file it changes, which names the file's base. A patch of
 * several commits changes a file again in a later part, whose base is the part before.
 */
function firstParts(open: OpenProject, patch: Patch) {
  const seen = new Set<string>();
  return patch.files.flatMap(({ was, now, wasBlob }) => {
    const inside = insideOf(open, (was ?? now)!);
    const first = !seen.has(inside);
    seen.add(inside);
    // A file a part adds is the patch's own from then on, and no later part's base.
    return first && was !== undefined ? [{ inside, wasBlob }] : [];
  });
}

/** The base blobs of the files the patch changes, that the project no longer holds. */
export async function needsOf(open: OpenProject, patch: Patch): Promise<string[]> {
  const needs: string[] = [];
  for (const { inside, wasBlob } of firstParts(open, patch)) {
    if (wasBlob === undefined) {
      continue;
    }
    const held = await current(open, inside);
    if (!held || !blobName(held).startsWith(wasBlob)) {
      needs.push(wasBlob);
    }
  }
  return needs;
}

/** Refuses a patch that changes a file outside the project. */
export function outsideOf(open: OpenProject, patch: Patch) {
  for (const { was, now } of patch.files) {
    for (const path of [was, now]) {
      if (path !== undefined && inProject(path, folderOf(open)) === undefined) {
        throw new PatchError(open.proposals.words.patch.outside({ path, folder: folderOf(open) }), {
          kind: 'outside',
          file: path,
        });
      }
    }
  }
}

/** An item's own files, under `Files/Data`, by its ID and the file's name. */
export const ITEM_FILE = /^Files\/Data\/([^/]+)\/(.+)$/;

/** What a file of the project is to the person, by its path as a patch names it. */
async function fileWords(open: OpenProject, path: string): Promise<FileWords> {
  const { words } = open.proposals;
  const { patch } = words;
  const inside = insideOf(open, path);
  const item = ITEM_FILE.exec(inside);
  // The binder's own record of its documents' checksums changes with the binder, never as a setting.
  if (!item) {
    return inside.endsWith('.scrivx') || inside === CHECKSUMS
      ? { file: patch.binder, plural: false }
      : { file: patch.settings, plural: true };
  }
  const found = flatten(open.project.binder).find(({ id }) => id === item[1]);
  const title = found && (await adaptiveTitleAsync(found, open.documents.promises));
  const named = title === undefined ? patch.aDocument : words.quoted({ title });
  if (item[2] === 'notes.rtf') {
    return { file: patch.notesOf({ named }), plural: true };
  }
  if (item[2] === 'synopsis.txt') {
    return { file: patch.synopsisOf({ named }), plural: false };
  }
  return { file: named, plural: false };
}

/**
 * Why the open project can't read or make a patch, in plain words: what it doesn't fit, never a path or
 * a line. An item with no title of its own goes by its text, so the words can wait for a read.
 */
export async function plainReason(open: OpenProject, { trouble }: PatchError): Promise<string> {
  const { patch } = open.proposals.words;
  switch (trouble.kind) {
    case 'changed':
      return patch.changed(await fileWords(open, trouble.file));
    case 'missing':
      return patch.missing(await fileWords(open, trouble.file));
    case 'binary':
      return patch.binary;
    case 'outside':
      return patch.outsideFiles;
    case 'damaged':
      return patch.damaged;
    default:
      return patch.notAPatch;
  }
}

/** Reads or makes a patch, saying in plain words why it can't. */
export async function plainly<T>(open: OpenProject, make: () => T | Promise<T>): Promise<T> {
  try {
    return await make();
  } catch (failed) {
    if (!(failed instanceof PatchError)) {
      throw failed;
    }
    throw new PatchError(await plainReason(open, failed), failed.trouble);
  }
}

const isMark = (mark: unknown): mark is Mark => mark === 'approved' || mark === 'denied';

/** What a mark says that the person typed over: all of a change, or some of its paragraphs. */
function typedOver(held: unknown): KeptMark['typed'] {
  if (held === true) {
    return true;
  }
  const places = Array.isArray(held) ? held.filter((each) => Number.isInteger(each)) : [];
  return places.length > 0 ? places : undefined;
}

/** A mark as the file holds it, or nothing where it isn't one. */
function keptMark(held: unknown): KeptMark | undefined {
  if (isMark(held)) {
    return { mark: held };
  }
  const { typed: kept, mark, shared } = Object(held);
  const typed = typedOver(kept);
  if (!typed) {
    return undefined;
  }
  if (!isMark(mark)) {
    return { typed };
  }
  return typeof shared === 'string' ? { mark, typed, shared } : { mark, typed };
}

/** A change's kept mark, by its key, if it means something. */
function keptMarkEntry([key, held]: [string, unknown]): [string, KeptMark][] {
  const mark = keptMark(held);
  return mark ? [[key, mark]] : [];
}

/**
 * The marks kept beside a proposal, as kept. A file that makes no sense counts as none. A read that
 * fails stops the call: as none, the next write would drop each decision that the person made.
 */
export async function keptMarks(
  open: OpenProject,
  name: string,
): Promise<Record<string, KeptMark>> {
  const bytes = await bytesIfThere(open.files.promises, placeOf(open, name, MARKS_EXTENSION));
  if (!bytes) {
    return {};
  }
  try {
    const kept: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return Object.fromEntries(Object.entries(Object(kept)).flatMap(keptMarkEntry));
  } catch {
    return {};
  }
}

/** The person's decision on each change of a proposal, as the window shows them. */
export async function marksOf(open: OpenProject, name: string): Promise<Record<string, Mark>> {
  const marks = await keptMarks(open, name);
  return Object.fromEntries(
    Object.entries(marks).flatMap(([key, { mark }]) => (mark ? [[key, mark]] : [])),
  );
}

/** Keeps a proposal's marks beside its patch, or takes them away once there are none. */
export async function writeMarks(
  open: OpenProject,
  name: string,
  marks: Record<string, KeptMark>,
): Promise<void> {
  const { promises } = open.files;
  const file = placeOf(open, name, MARKS_EXTENSION);
  const written = Object.fromEntries(
    Object.entries(marks).map(([key, { mark, typed, shared }]) => [
      key,
      typed ? { typed, mark, ...(shared ? { shared } : {}) } : mark,
    ]),
  );
  if (Object.keys(written).length === 0) {
    await open.proposals.removeFile(promises, file);
  } else {
    await open.proposals.writeFile(
      promises,
      file,
      textBytes(`${JSON.stringify(written, undefined, 2)}\n`),
    );
  }
}

/**
 * A version of the project with some of its files changed, each by its path inside it, on a copy of
 * its files. The version reads them as the open project reads its own. `files` is the copy as it is, for
 * what outlives the call. It shares each document that the changed files are not of with the open
 * project, so a call reads again only what changed.
 */
export async function versionWith(
  open: OpenProject,
  changed: ReadonlyMap<string, Uint8Array | undefined>,
) {
  const { dir } = open.project;
  const files = open.files.copy();
  for (const [inside, bytes] of changed) {
    if (bytes) {
      await writeIn(files.promises, `${dir}/${inside}`, bytes);
    } else {
      await removeIn(files.promises, `${dir}/${inside}`);
    }
  }
  const reading = open.proposals.readable(open, files);
  const version: ProjectVersion = {
    project: await openInMemory(dir, reading),
    documents: open.proposals.documentsOf(open, files),
  };
  await open.proposals.pause(open);
  return { version, files };
}

/**
 * The project as a proposal's files make it. Where they can't make one project, it refuses them as
 * damaged. A read of the project's own files that fails says nothing of the proposal, so it stops
 * with what stopped the read.
 */
export async function versionMade(
  open: OpenProject,
  made: ReadonlyMap<string, Uint8Array | undefined>,
): Promise<ProjectVersion> {
  try {
    return (await versionWith(open, made)).version;
  } catch (failed) {
    if (isFailedRead(failed)) {
      throw failed;
    }
    throw new PatchError(String(failed), { kind: 'damaged' });
  }
}

/**
 * The files each proposal changes as they stood at its first reading, by the open project and the
 * proposal's name. They are its base where git can't give one, so the proposal can still merge
 * after the person applies another one.
 */
const firstRead = new WeakMap<OpenProject, Map<string, Map<string, Uint8Array | undefined>>>();

/**
 * Keeps the files a proposal changes as they stand, the first time the open project reads it and it
 * fits. It keeps them once it has read each one, so a read that fails keeps none of them. Of two
 * calls at one time, the first to end keeps its files. A call on a copy keeps them for the open project,
 * unless the open project has another patch by that name since, or none.
 */
export async function keepFirstRead(open: OpenProject, name: string, patch: Patch): Promise<void> {
  const owner = keptFor(open);
  const kept = firstRead.get(owner) ?? new Map<string, Map<string, Uint8Array | undefined>>();
  firstRead.set(owner, kept);
  if (kept.has(name)) {
    return;
  }
  const files = new Map<string, Uint8Array | undefined>();
  for (const { inside } of firstParts(open, patch)) {
    files.set(inside, await current(open, inside));
  }
  const stampIn = (of: OpenProject) => of.files.stamps().get(placeOf(of, name, PROPOSAL_EXTENSION));
  if (!kept.has(name) && stampIn(owner) === stampIn(open)) {
    kept.set(name, files);
  }
}

/**
 * Keeps the files that a proposal starts from as its first reading, as after Apply Decided writes
 * what remains of it against them. The project no longer holds them, and git may not either. The
 * open project read the proposal before, so it keeps first readings.
 */
export const keepBase = (
  open: OpenProject,
  name: string,
  base: ReadonlyMap<string, Uint8Array | undefined>,
) => firstRead.get(open)!.set(name, new Map(base));

/**
 * Lets go of a proposal's first reading, as when the open project makes its patch again or its patch
 * changes on disk.
 */
export const forgetFirstRead = (open: OpenProject, name: string) =>
  firstRead.get(open)?.delete(name);

/**
 * The files that the patch starts from, each as its first part names it. They come from git where
 * it gave them, else as they stood at the proposal's first reading, else as they stand. A merge by
 * structure joins each one with the project as it stands. So a proposal still applies after
 * another that changed the same binder applies.
 */
export async function baseFiles(
  open: OpenProject,
  name: string,
  patch: Patch,
  blobs: ReadonlyMap<string, Uint8Array>,
): Promise<Map<string, Uint8Array | undefined>> {
  const first = firstRead.get(keptFor(open))?.get(name);
  const base = new Map<string, Uint8Array | undefined>();
  for (const { inside, wasBlob } of firstParts(open, patch)) {
    const given = wasBlob === undefined ? undefined : blobs.get(wasBlob);
    if (given) {
      base.set(inside, given);
    } else if (first?.has(inside)) {
      base.set(inside, first.get(inside));
    } else {
      base.set(inside, await current(open, inside));
    }
  }
  return base;
}

/**
 * Keeps a proposal in the open project, under its own name where no proposal has it, and otherwise under the
 * first free name after it, such as "fix 2". A name whose marks are still there is not free. A save
 * writes it out with the project, but for a project with no `.grimspec` around it.
 *
 * @returns The proposal's name.
 */
export async function keepProposalIn(
  open: OpenProject,
  name: string,
  bytes: Uint8Array,
): Promise<string> {
  const { project, files } = open;
  const folder = inWindow(project.dir, PROPOSALS);
  const taken = new Set(await namesIn(files.promises, folder));
  let free = name;
  for (
    let count = 2;
    taken.has(`${free}${PROPOSAL_EXTENSION}`) || taken.has(`${free}${MARKS_EXTENSION}`);
    count += 1
  ) {
    free = `${name} ${count}`;
  }
  await open.proposals.writeFile(files.promises, `${folder}/${free}${PROPOSAL_EXTENSION}`, bytes);
  return free;
}
