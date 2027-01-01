/**
 * What a proposal makes: the merge of its patch over the project as it stands, from the files that
 * it starts from, and the edits between the two. A merge holds a whole project, so the open project keeps
 * one: that of the proposal the window last asked about in full, for its comparison, document and
 * preview in turn. Of every other proposal it keeps only what the window reads of its merge: the
 * count of its changes, what it breaks, and the paragraphs it changes.
 */
import { applyProjectEdits, flatten, mergeProjects, projectEdits, saveProject } from 'scriv-tools';
import { MARKS_EXTENSION } from '../grimspec/grimspec-format.ts';
import { PatchError } from './patch-types.ts';
import { blobName } from './patch-write.ts';
import { patchedFiles } from './project-patch.ts';
import type {
  BinderItem,
  MemoryFiles,
  MergeConflict,
  Project,
  ProjectEdit,
  ProjectVersion,
} from 'scriv-tools';
import type { Patch } from './patch-types.ts';
import {
  baseFiles,
  folderOf,
  ITEM_FILE,
  keepFirstRead,
  patchOf,
  plainly,
  versionMade,
  versionWith,
} from './proposal-reading.ts';
import { placesIn } from './binder-places.ts';
import { ownChanges } from './proposal-own.ts';
import type { Proposed } from './proposed.ts';
import { keptFor } from './open-project.ts';
import type { Merged, OpenProject } from './open-project.ts';
import { sameFiles } from './same-files.ts';

/**
 * What the open project keeps of a proposal's last merge, with the project's files it was made from, and
 * the blob of each file the patch starts from, or none where the patch makes the file.
 */
interface Kept<What> {
  files: Map<string, number>;
  base: Map<string, string | undefined>;
  what: What;
}

/** A merge that runs now, for one call. */
interface Running extends Kept<Promise<Proposed>> {
  /** Whether nobody waits for that call any more, which stops its merge. */
  isStopped: () => boolean;
}

/**
 * Each merge that runs now, by its proposal's name, for every call on the open project or on a copy of it
 * that needs the merge meanwhile.
 */
const runningMerges = new WeakMap<OpenProject, Map<string, Running>>();

/** The open project's one kept merge, of the proposal the window last asked about in full, by its name. */
const lastMerge = new WeakMap<OpenProject, Kept<Proposed> & { name: string }>();

/**
 * The stamp of each of the open project's files as they stand, read or not. A proposal's marks are left
 * out, as no merge reads them.
 */
const filesNow = ({ files }: OpenProject) =>
  new Map([...files.stamps()].filter(([file]) => !file.endsWith(MARKS_EXTENSION)));

/**
 * The blob of each file the patch starts from. Git's blobs come in a copy with each call, so the
 * base goes by what its files hold.
 */
function blobsOfBase(base: Map<string, Uint8Array | undefined>) {
  return new Map([...base].map(([inside, bytes]) => [inside, bytes && blobName(bytes)]));
}

/** Whether something kept was made from the same files, each with the same stamp, and the same base. */
function stillHolds<What>(
  kept: Kept<What> | undefined,
  { files, blobs }: Start,
): kept is Kept<What> {
  return (
    kept !== undefined &&
    sameFiles(kept.files, files) &&
    [...blobs].every(([inside, blob]) => kept.base.get(inside) === blob)
  );
}

/** Takes out what was made from files other than the project's as they stand. */
function dropStale(kept: Map<string, Kept<unknown>>, files: Map<string, number>) {
  for (const [name, each] of kept) {
    if (!sameFiles(each.files, files)) {
      kept.delete(name);
    }
  }
}

/** What a proposal's merge starts from: its patch, the files the patch starts from, and the project's. */
export interface Start {
  patch: Patch;
  base: Map<string, Uint8Array | undefined>;
  blobs: Map<string, string | undefined>;
  files: Map<string, number>;
}

/**
 * What a proposal's merge would start from now. It takes the stamps before it reads any file, so a
 * change that comes while it reads makes what the open project keeps stale.
 */
async function startOf(
  open: OpenProject,
  name: string,
  given: ReadonlyMap<string, Uint8Array>,
): Promise<Start> {
  const files = filesNow(open);
  const patch = await plainly(open, () => patchOf(open, name));
  const base = await baseFiles(open, name, patch, given);
  return { patch, base, blobs: blobsOfBase(base), files };
}

/** The open project's kept merge of the proposal, while it still holds. */
function keptMerge(open: OpenProject, name: string, start: Start) {
  const last = lastMerge.get(keptFor(open));
  return last?.name === name && stillHolds(last, start) ? last.what : undefined;
}

/**
 * The proposal's merge from this start: the open project's kept one, or the one that runs now, or else a
 * new one. Calls that need one merge at the same time share it. A merge that fails keeps nothing, so
 * the next call merges again. So does each call that shared a merge which stopped with its own call.
 */
async function mergeFrom(open: OpenProject, name: string, start: Start): Promise<Proposed> {
  const kept = keptMerge(open, name, start);
  if (kept) {
    return kept;
  }
  const owner = keptFor(open);
  const running = runningMerges.get(owner) ?? new Map<string, Running>();
  runningMerges.set(owner, running);
  const other = running.get(name);
  if (other && stillHolds(other, start)) {
    try {
      return await other.what;
    } catch (failed) {
      if (!other.isStopped()) {
        throw failed;
      }
      return await mergeFrom(open, name, start);
    }
  }
  const { files, blobs: base } = start;
  const own: Running = {
    files,
    base,
    what: merging(open, name, start.patch, start.base),
    isStopped: () => open.proposals.isStopped(open),
  };
  running.set(name, own);
  try {
    return await own.what;
  } finally {
    if (running.get(name) === own) {
      running.delete(name);
    }
  }
}

/**
 * What the proposal makes: ours, the merge of the patch over it, and the edits between them, for a
 * question about this proposal in full. It gives the open project's kept merge again while it is this
 * proposal's, and the project's files and the files the patch starts from are as they were.
 * Otherwise it merges again, and keeps that merge in place of the last. A call on a copy keeps it for
 * the open project, and only while the open project still stands as the copy does.
 */
export async function proposed(
  open: OpenProject,
  name: string,
  blobs: ReadonlyMap<string, Uint8Array>,
): Promise<Proposed> {
  const start = await startOf(open, name, blobs);
  const merge = await mergeFrom(open, name, start);
  const owner = keptFor(open);
  if (sameFiles(start.files, filesNow(owner))) {
    lastMerge.set(owner, { name, files: start.files, base: start.blobs, what: merge });
  }
  return merge;
}

/** What a proposal makes, with the project that its merge made as a call reads it. */
export type ReadMerge = Omit<Proposed, 'merged'> & { merged: OpenProject };

/**
 * A merge for a call to read. A call on a copy of the open project pauses as it reads the project that the
 * merge made, as it does for the open project's own files, and stops there once nobody waits for it.
 */
export const readable = (open: OpenProject, merge: Proposed): ReadMerge => ({
  ...merge,
  merged: open.proposals.versionOpen(open, merge.merged),
});

/** What the open project keeps of one kind of read of each proposal, by the proposal's name. */
type KeptReads<What> = WeakMap<OpenProject, Map<string, Kept<What>>>;

/** The read that the open project keeps, while it still holds. */
function keptRead<What>(kept: KeptReads<What>, open: OpenProject, name: string, start: Start) {
  const last = kept.get(keptFor(open))?.get(name);
  return stillHolds(last, start) ? last : undefined;
}

/**
 * Keeps a read in place of the reads made from files other than these. A call on a copy keeps it for the
 * open project, and only while the open project still stands as the copy does.
 */
function keep<What>(
  kept: KeptReads<What>,
  open: OpenProject,
  name: string,
  { files, blobs }: Start,
  what: What,
): What {
  const owner = keptFor(open);
  if (sameFiles(files, filesNow(owner))) {
    const reads = kept.get(owner) ?? new Map<string, Kept<What>>();
    kept.set(owner, reads);
    dropStale(reads, files);
    reads.set(name, { files, base: blobs, what });
  }
  return what;
}

/**
 * One kind of read of a proposal's merge, which the open project keeps for each proposal by its name, as
 * the window asks for it of every proposal.
 */
export interface MergeRead<What> {
  read: (open: OpenProject, name: string, merge: ReadMerge) => What | Promise<What>;
  kept: KeptReads<What>;
}

/** Every kind of read of a merge, each made from the one merge on a miss. */
const everyRead: MergeRead<unknown>[] = [];

/** A kind of read of a proposal's merge, made from the same merge as every other kind. */
export function mergeRead<What>(read: MergeRead<What>['read']): MergeRead<What> {
  const kind: MergeRead<What> = { read, kept: new WeakMap() };
  everyRead.push(kind);
  return kind;
}

/** Makes a read of the merge, and keeps it. */
const makeRead = async <What>(
  open: OpenProject,
  { read, kept }: MergeRead<What>,
  name: string,
  start: Start,
  merge: ReadMerge,
): Promise<What> => keep(kept, open, name, start, await read(open, name, merge));

/**
 * The proposal's read of this kind, which the open project keeps while the project's files and the files
 * the patch starts from are as they were. Where it has none, it makes every kind of read from one
 * merge: the open project's kept merge where that is this proposal's, and otherwise one it does not keep.
 *
 * @param others - The other kinds of read to make from that merge. Every one by default.
 */
export async function readOfMerge<What>(
  open: OpenProject,
  kind: MergeRead<What>,
  name: string,
  blobs: ReadonlyMap<string, Uint8Array>,
  others: readonly MergeRead<unknown>[] = everyRead,
): Promise<What> {
  const start = await startOf(open, name, blobs);
  const last = keptRead(kind.kept, open, name, start);
  if (last) {
    return last.what;
  }
  const merge = readable(open, await mergeFrom(open, name, start));
  for (const other of others) {
    if (other !== kind) {
      await makeRead(open, other, name, start, merge);
    }
  }
  return await makeRead(open, kind, name, start, merge);
}

/**
 * A read of a proposal that needs no merge, only what a merge starts from. The open project keeps it as
 * it keeps a read of a merge.
 */
export function startRead<What>(
  read: (open: OpenProject, name: string, start: Start) => Promise<What>,
) {
  const kept: KeptReads<What> = new WeakMap();
  return async (
    open: OpenProject,
    name: string,
    blobs: ReadonlyMap<string, Uint8Array>,
  ): Promise<What> => {
    const start = await startOf(open, name, blobs);
    const last = keptRead(kept, open, name, start);
    return last ? last.what : keep(kept, open, name, start, await read(open, name, start));
  };
}

/**
 * A project saved in files of its own. It keeps the place of GrimSpec's own files, so that it compiles
 * by the project's compile graph.
 */
function mergedIn(
  { project: { grimspec }, documentsOver }: OpenProject,
  project: Project,
  files: MemoryFiles,
) {
  const merged: Merged = {
    project: { ...project, files, grimspec },
    files,
    documents: documentsOver(files),
  };
  return merged;
}

/** The project as it stands with edits made, in files of its own. */
export async function madeWith(open: OpenProject, edits: ProjectEdit[]): Promise<Merged> {
  const { version, files } = await versionWith(open, new Map());
  const made = await applyProjectEdits(version, edits);
  await open.proposals.pause(open);
  await saveProject(version.project, { ...made, ...open.proposals.linkedImages(open) });
  return mergedIn(open, version.project, files);
}

/** Refuses a proposal that changes a synopsis whose file, there or in the project, is not UTF-8. */
function refuseSynopsisBytes(open: OpenProject, conflicts: MergeConflict[]): void {
  const found = conflicts.find((conflict) => conflict.kind === 'synopsis bytes');
  if (found) {
    throw new PatchError(`${found.file} is not UTF-8 text`, {
      kind: 'binary',
      file: `${folderOf(open)}/${found.file}`,
    });
  }
}

/** The ID of the item that a file of the project is of, if it is of one. */
const itemOfFile = (file: string) => ITEM_FILE.exec(file)?.[1] ?? '';

/**
 * The project that a proposal starts from. An item that the proposal adds can be in the project already,
 * as another proposal of the same change adds the same one. The start then has it as the project does,
 * so the merge shows what the proposal would change in it, and adds no second one.
 */
async function startWith(
  open: OpenProject,
  base: Map<string, Uint8Array | undefined>,
  ours: ProjectVersion,
  made: ProjectVersion,
) {
  const { version: start } = await versionWith(open, base);
  const [before, now] = [placesIn(start.project.binder), placesIn(ours.project.binder)];
  const shared = flatten(made.project.binder)
    .map(({ id }) => id)
    .filter((id) => now.has(id) && !before.has(id));
  if (shared.length === 0) {
    return { start, started: start, shared };
  }
  const isShared = new Set(shared);
  const own = new Map([...base].filter(([file]) => !isShared.has(itemOfFile(file))));
  const { version } = await versionWith(open, own);
  const comes = [...now.values()].filter(({ item }) => isShared.has(item.id));
  const { binder } = version.project;
  const inside = new Map([...placesIn(binder)].map(([id, { item }]) => [id, item.children]));
  for (const { item, parent = '', index } of comes) {
    const copy: BinderItem = { ...item, children: [] };
    // The person can have put it in an item of their own, which the start has not.
    (inside.get(parent) ?? binder).splice(index, 0, copy);
    inside.set(item.id, copy.children);
  }
  return { start, started: version, shared };
}

/**
 * What a proposal is read from: the files that it makes, and versions of the project. They are the
 * project as it stands, the one that the proposal makes, and the one that it starts from. `start` is that
 * one as it was, and `started` has the new items that the project has too, which `shared` lists.
 */
export async function versionsOf(
  open: OpenProject,
  name: string,
  patch: Patch,
  base: Map<string, Uint8Array | undefined>,
) {
  const theirs = await plainly(open, () =>
    patchedFiles(patch, folderOf(open), (inside) => base.get(inside)),
  );
  await keepFirstRead(open, name, patch);
  const { version: ours, files } = await versionWith(open, new Map());
  const made = await plainly(open, () => versionMade(open, theirs));
  return { theirs, ours, files, made, ...(await startWith(open, base, ours, made)) };
}

/**
 * The merge of a proposal over the project as it stands, from the files the patch starts from, with
 * the proposal's own changes to the text. A paragraph that the person typed in and the proposal adds is
 * there both ways, so that its change stays for the person to decide.
 */
async function merging(
  open: OpenProject,
  name: string,
  patch: Patch,
  base: Map<string, Uint8Array | undefined>,
): Promise<Proposed> {
  const { ours, files, made, started, shared } = await versionsOf(open, name, patch, base);
  const merged = await mergeProjects(started, ours, made, { choose: () => 'both' });
  await plainly(open, () => refuseSynopsisBytes(open, merged.conflicts));
  await open.proposals.pause(open);
  await saveProject(merged.project, { ...merged.changes, ...open.proposals.linkedImages(open) });
  await open.proposals.pause(open);
  const version = mergedIn(open, merged.project, files);
  const edits = await projectEdits(open, version);
  const own = await ownChanges(open, patch, { base: started, theirs: made, merged: version });
  return { patch, base, merged: version, conflicts: merged.conflicts, edits, own, shared };
}
