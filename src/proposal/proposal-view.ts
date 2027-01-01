/**
 * A proposal over the project as it stands: each change to mark, the marks so far, the items that it
 * adds, and the text of each document that the person typed over it in.
 */
import { flatten, projectStructureAsync } from 'scriv-tools';
import type { MergeConflict, StructureItem, WrittenParagraph } from 'scriv-tools';
import type { OpenProject } from './open-project.ts';
import { changesOf, documentChanges } from './proposal-changes.ts';
import type { Marked, ProposalChange } from './proposal-changes.ts';
import type { ReadMerge } from './proposal-merge.ts';
import { keptMarks, marksOf } from './proposal-reading.ts';
import type { Mark } from './proposal-reading.ts';
import { typedTexts } from './proposal-typed.ts';
import type { ShownText } from './proposal-typed.ts';
import { shownTitles } from './proposal-words.ts';

/**
 * A proposal in the project: its name, what it says it does, and why the open project can't read it, if
 * it can't.
 */
export interface ProposalListing {
  /** The name of its patch file, without the extension. */
  name: string;
  /** One line that says what the proposal does. */
  subject: string;
  /** Why the open project can't read or make the patch, which leaves it as it is. */
  reason?: string;
  /** How many changes it makes, where the open project can tell without git. */
  count?: number;
  /** Its date, as its patch's `Date:` says, where it says. */
  dated?: number;
  /** The base blobs of its files that git must give, as the project no longer holds them. */
  needs: string[];
}

/** A proposal by its name, with the subject that a person reads. */
export interface NamedProposal {
  /** Its name. */
  name: string;
  /** One line that says what it does. */
  subject: string;
}

/**
 * How much of a proposal Apply Decided decided: the changes approved and those denied, of all that
 * it had then, and whether some of it stays to decide.
 */
export interface AppliedPart extends NamedProposal {
  /** How many changes were approved. */
  approved: number;
  /** How many changes were denied. */
  denied: number;
  /** How many changes it had then. */
  changes: number;
  /** Whether some of it stays to decide. */
  left: boolean;
}

/** An item the proposal adds, and its place, as the binder shows it there. */
export interface AddedItem {
  /** The item it goes under. None for the top of the binder. */
  parent: string | undefined;
  /** Its place among the items there, from 0. */
  index: number;
  /** The new item, as the binder shows it. */
  item: StructureItem;
}

/** What a proposal changes, each change to mark, and the marks so far. */
export interface ProposalSummary {
  /** Each change that the person decides, in the order of the binder. */
  changes: ProposalChange[];
  /** What the person decided so far, by the change's key. */
  marks: Record<string, Mark>;
  /** The items whose paragraphs the person edited where the proposal changes them too, kept as they are. */
  edited: string[];
  /** Each item the proposal adds, in binder order. */
  items: AddedItem[];
  /**
   * The titles of the new items that the project has already, just as the proposal makes them. None
   * where there are none.
   */
  already?: string[];
}

/** A version's document as a person edits it. It is empty where the version has no such item. */
export async function writtenOf(
  open: Pick<OpenProject, 'project' | 'documents' | 'proposals'>,
  id: string,
): Promise<WrittenParagraph[]> {
  const { project, documents } = open;
  return flatten(project.binder).some((item) => item.id === id)
    ? open.proposals.paragraphsOf(project, await documents.promises.text(id))
    : [];
}

/** The items whose documents both the person and the proposal changed in one place. */
const editedItems = (conflicts: MergeConflict[]) => [
  ...new Set(
    conflicts.flatMap((conflict) => (conflict.kind === 'document' ? [conflict.item] : [])),
  ),
];

/** Each item the changes add, in the merge's binder order, with its place there. */
async function addedItems({ project, documents }: OpenProject, changes: Marked[]) {
  const added = new Set(changes.filter((change) => change.added).map(({ section }) => section));
  const found: AddedItem[] = [];
  const walk = (items: StructureItem[], parent: string | undefined) => {
    for (const [index, item] of items.entries()) {
      if (added.has(item.id)) {
        found.push({ parent, index, item });
      }
      walk(item.children, item.id);
    }
  };
  walk(await projectStructureAsync(project, documents.promises), undefined);
  return found;
}

/** A proposal over the project, from its merge, with the text of each document typed over by its ID. */
export async function summaryOf(
  open: OpenProject,
  name: string,
  merge: ReadMerge,
): Promise<{ summary: ProposalSummary; texts: Map<string, ShownText> }> {
  const { merged, conflicts, own, shared } = merge;
  const changes = await changesOf(open, merge);
  const changed = new Set(changes.map(({ section }) => section));
  const same = shared.filter((id) => !changed.has(id));
  const titles = await shownTitles(open, merged);
  const summary: ProposalSummary = {
    changes: changes.map(({ edits: _edits, parts: _parts, ...change }) => ({
      ...change,
      title: titles.get(change.section) ?? change.section,
    })),
    marks: await marksOf(open, name),
    edited: editedItems(conflicts),
    items: await addedItems(merged, changes),
    ...(same.length > 0 ? { already: same.map((id) => titles.get(id)!) } : {}),
  };
  const texts = await typedTexts(summary.changes, await keptMarks(open, name), own, async (id) => ({
    ours: await writtenOf(open, id),
    proposed: await writtenOf(merged, id),
    lines: (await documentChanges(open, merged, id, 'content')).lines,
  }));
  const moved = new Map(
    [...texts.values()].flatMap((text) => text.changes.map((change) => [change.key, change])),
  );
  return {
    summary: { ...summary, changes: summary.changes.map((each) => moved.get(each.key) ?? each) },
    texts,
  };
}
