/**
 * Whether the project has every change of a proposal already: in each part that the proposal changes, the
 * project reads the same as the project that the proposal makes. It goes by the proposal's own result and
 * never by its merge, which leaves out a change that has no place in the project any more. Where it can't
 * tell, the project does not have the change.
 */
import {
  flatten,
  isDocumentFile,
  isProjectFile,
  projectEdits,
  readDocumentText,
  RECORD_FILES,
  sameBytes,
  UnsupportedError,
} from 'scriv-tools';
import type { ProjectEdit, ProjectVersion } from 'scriv-tools';
import { placesIn } from './binder-places.ts';
import type { OpenProject } from './open-project.ts';
import { startRead, versionsOf } from './proposal-merge.ts';
import type { Start } from './proposal-merge.ts';
import { current, ITEM_FILE } from './proposal-reading.ts';

/** The parts of a project that hold a value each, which an edit sets or a file holds, by their names. */
const STYLES = 'styles';
const COMPILE = 'compile';
const formatPart = (name: string) => `format/${name}`;
const itemPart = (id: string, part: string) => `${part}/${id}`;

/** The files of the project's own settings that the model reads, by the part that each holds. */
const SETTINGS_FILES: ReadonlyMap<string, string> = new Map([
  ['Files/styles.xml', STYLES],
  ['Settings/compile.xml', COMPILE],
]);

/** A compile format of the project's, by its file. */
const FORMAT_FILE = /^Settings\/Compile Formats\/(.+)\.scrformat$/;

/** The parts of the project that an edit sets. An edit of where an item stands sets none. */
function partsSet(edit: ProjectEdit): string[] {
  switch (edit.kind) {
    case 'set-item':
      return [itemPart(edit.item.id, 'item')];
    case 'document':
      return [itemPart(edit.item, edit.part)];
    case 'synopsis':
      return [itemPart(edit.item, 'synopsis')];
    case 'settings':
      return Object.keys(edit.settings).map((key) => `settings/${key}`);
    case 'styles':
      return [STYLES];
    case 'compile':
      return [COMPILE];
    case 'format':
    case 'remove-format':
      return [formatPart(edit.format.name)];
    default:
      return [];
  }
}

/** The part of the project that a file holds, where the model reads the file. */
function partOfFile(file: string): string | undefined {
  if (isDocumentFile(file)) {
    const [, id, name] = ITEM_FILE.exec(file)!;
    return itemPart(id!, name!.split('.')[0]!);
  }
  const format = FORMAT_FILE.exec(file)?.[1];
  return format === undefined ? SETTINGS_FILES.get(file) : formatPart(format);
}

/** A document of no text, in place of each one that the proposal does not change. */
const UNREAD = readDocumentText('');

/** A version of the project that reads only the documents in these parts. */
function readingOnly(
  { project, documents: { promises } }: ProjectVersion,
  parts: ReadonlySet<string | undefined>,
): ProjectVersion {
  return {
    project,
    documents: {
      promises: {
        text: async (id, part = 'content') =>
          parts.has(itemPart(id, part)) ? await promises.text(id, part) : UNREAD,
        synopsis: async (id) =>
          parts.has(itemPart(id, 'synopsis')) ? await promises.synopsis(id) : '',
      },
    },
  };
}

/** Where the items of a binder stand: the item that each is under, and the items under each, in order. */
interface Places {
  parents: ReadonlyMap<string, string | undefined>;
  under: ReadonlyMap<string | undefined, string[]>;
}

/** Where the items of a version's binder stand. */
function placesOf({ project }: ProjectVersion): Places {
  const placed = [...placesIn(project.binder)];
  const under = Map.groupBy(placed, ([, { parent }]) => parent);
  return {
    parents: new Map(placed.map(([id, { parent }]) => [id, parent])),
    under: new Map([...under].map(([parent, items]) => [parent, items.map(([id]) => id)])),
  };
}

/**
 * Whether an item stands in the same place in two binders: under the same item, and on the same side of
 * each item that stands beside it in both.
 */
function standsAsIn(id: string, one: Places, other: Places): boolean {
  const parent = one.parents.get(id);
  if (!one.parents.has(id) || !other.parents.has(id) || other.parents.get(id) !== parent) {
    return false;
  }
  const [here, there] = [one.under.get(parent)!, other.under.get(parent)!];
  const isThere = new Set(there);
  const before = new Set(there.slice(0, there.indexOf(id)));
  const at = here.indexOf(id);
  return here.every((each, index) => !isThere.has(each) || index < at === before.has(each));
}

/** The item that an edit changes a part of, which the project has to hold to have the change. */
function itemOf(edit: ProjectEdit): string | undefined {
  switch (edit.kind) {
    case 'set-item':
      return edit.item.id;
    case 'document':
    case 'synopsis':
      return edit.item;
    default:
      return undefined;
  }
}

/** What the project is compared with: the versions that a proposal is read from. */
type Versions = Awaited<ReturnType<typeof versionsOf>>;

/** Whether the binder of the project has each change that the proposal makes to where items stand. */
function hasPlaces({ ours, made, start }: Versions): boolean {
  const [here, there, before] = [placesOf(ours), placesOf(made), placesOf(start)];
  const gone = [...before.parents.keys()].filter((id) => !there.parents.has(id));
  // An edit names one item of a swap, and the project can lack the change of the other.
  const placed = [...there.parents.keys()].filter((id) => !standsAsIn(id, before, there));
  return (
    gone.every((id) => !here.parents.has(id)) && placed.every((id) => standsAsIn(id, here, there))
  );
}

/** Whether the project holds each item that these edits change a part of. */
function holdsItems({ project }: ProjectVersion, edits: ProjectEdit[]): boolean {
  const held = new Set(flatten(project.binder).map(({ id }) => id));
  return edits.map(itemOf).every((id) => id === undefined || held.has(id));
}

/** Whether the project has every change of a proposal, from the versions that the proposal is read from. */
async function hasChanges(open: OpenProject, versions: Versions): Promise<boolean> {
  const { theirs, ours, made, started, shared } = versions;
  const parts = new Set([...theirs.keys()].map(partOfFile));
  const changed = await projectEdits(readingOnly(started, parts), readingOnly(made, parts));
  if (!hasPlaces(versions) || !holdsItems(ours, changed)) {
    return false;
  }
  const differing = await projectEdits(readingOnly(ours, parts), readingOnly(made, parts));
  const lacks = new Set(differing.flatMap(partsSet));
  const has = new Set(changed.flatMap(partsSet));
  if ([...has].some((part) => lacks.has(part))) {
    return false;
  }
  const isShared = new Set(shared);
  let compared = changed.length + shared.length;
  for (const [file, bytes] of theirs) {
    // A save writes these from what the project holds, so they say nothing of the proposal.
    if (isProjectFile(file) || RECORD_FILES.includes(file)) {
      continue;
    }
    compared += 1;
    const part = partOfFile(file);
    // A new item that the project has too starts as the project has it, so it has no edit where it reads
    // the same.
    const reads =
      part !== undefined &&
      (has.has(part) || (isShared.has(ITEM_FILE.exec(file)?.[1] ?? '') && !lacks.has(part)));
    if (!reads && !sameBytes(await current(open, file), bytes)) {
      return false;
    }
  }
  return compared > 0;
}

/** Whether the project has a proposal already, from what a merge of the proposal starts from. */
async function readHeld(open: OpenProject, name: string, { patch, base }: Start) {
  try {
    return await hasChanges(open, await versionsOf(open, name, patch, base));
  } catch (failed) {
    // A synopsis that does not read whole can't be compared.
    if (failed instanceof UnsupportedError) {
      return false;
    }
    throw failed;
  }
}

/**
 * Whether the project has every change of a proposal already, which the open project keeps while the
 * project's files and the files the patch starts from are as they were. It makes no merge and compiles
 * nothing.
 */
export const heldAlready = startRead(readHeld);
