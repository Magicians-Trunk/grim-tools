/** A proposal's edits as the changes the person marks, and the edits of the changes taken. */
import type {
  DocumentLine,
  DocumentPart,
  EditGroup,
  ItemsOfMove,
  ProjectEdit,
  ProjectVersion,
} from 'scriv-tools';
import type { Patch } from './patch-types.ts';
import { linesWith } from './paragraph-parts.ts';
import { sectionOf } from './proposal-edits.ts';
import { changesBetween, keyed, madeBy, mergedLines, ownChange, placeIn } from './proposal-own.ts';
import type { OwnChanges } from './proposal-own.ts';
import {
  changedWords,
  joined,
  keptTies,
  linesKey,
  sureTies,
  tiesOfMoves,
} from './proposal-moves.ts';
import type { TiedPair } from './proposal-moves.ts';
import { editsLeft } from './proposal-parts.ts';
import type { ChangeParts, LineGroup, MergedLines } from './proposal-parts.ts';
import { notesWords, openingWords, shownTitles, whatChanges } from './proposal-words.ts';
import type { OpenProject } from './open-project.ts';

/** A change the person marks: its key, and the lines of a document's comparison it covers, if any. */
export interface ProposalChange {
  /**
   * What names the change in each call and mark. It stays the same while the proposal and the
   * project do.
   */
  key: string;
  /** The title of the item it is in, or the name of the project's section. */
  title?: string;
  /** The item's ID, or a section of the project's own. */
  section: string;
  /** The opening words of the text it changes, for a change to a document's text. */
  words?: string;
  /**
   * Whether it makes a new item, which shows as a proposed document until the person applies it.
   */
  added?: true;
  /** The document it is in, and its lines in the comparison, for a change to a document's text. */
  lines?: {
    /** The part of the document that the change is in: its text or its notes. */
    part: DocumentPart;
    /** The first line of the change. */
    from: number;
    /** The line just past the change. */
    to: number;
  };
  /**
   * Which of the change's own paragraphs each of its lines is, for a change of more than one. None for
   * a line of a paragraph that the person added among them.
   */
  places?: (number | undefined)[];
  /**
   * The other changes that only go in with it, by their keys: the parts of a paragraph that the
   * proposal splits or joins, and the two halves of a move, such as a new item and the text that it
   * takes. They are decided together.
   */
  together?: string[];
}

/** Each part of a document, and its edits from ours to the merge, by the lines each changes. */
export async function documentChanges(
  open: OpenProject,
  merged: ProjectVersion,
  item: string,
  part: DocumentPart,
) {
  const ours = await open.documents.promises.text(item, part);
  const theirs = await merged.documents.promises.text(item, part);
  return await changesBetween(open, ours, theirs);
}

/**
 * A change to mark, with the edits it stands for, and what it takes to make some of its paragraphs
 * alone where it has more than one.
 */
export type Marked = ProposalChange & {
  /** The edits that make the change in the project. */
  edits: ProjectEdit[];
  /** What makes some of the paragraphs of the change alone. None for a change of one paragraph. */
  parts?: ChangeParts;
};

/** A change to a part of a document, as the edits of the comparison with the merge make it. */
interface Grouped {
  key: string;
  groups: EditGroup[];
  /** Which of the change's own paragraphs each of its lines is, where it has more than one. */
  places?: (number | undefined)[];
  /** How many paragraphs it has of its own. */
  count: number;
}

/**
 * The changes that groups of edits to a part of a document make. Groups in a row that make one change
 * of the proposal are that one change, as where the person's own paragraph stands among them. A group
 * of stray lines alone is none.
 */
function grouped(
  groups: EditGroup[],
  { lines, stray }: MergedLines,
  ownHere: OwnChanges[number] | undefined,
  keyOf: (group: EditGroup) => string,
): Grouped[] {
  const made: Grouped[] = [];
  const given = new Set<string>();
  for (const group of groups) {
    const covered = 'from' in group ? lines.slice(group.from, group.to) : undefined;
    if (covered && 'from' in group && covered.every((_, at) => stray.has(group.from + at))) {
      continue;
    }
    const own = ownHere && ownChange(ownHere, lines, group);
    const last = made.at(-1);
    const before = last?.groups.at(-1);
    if (last && before && own?.key === last.key && 'from' in before && 'from' in group) {
      last.groups.push(group);
      const more = lines.slice(before.to, group.to).map((line) => placeIn(own, line));
      last.places = [...last.places!, ...more];
      continue;
    }
    const kept = own && !given.has(own.key) ? own : undefined;
    const key = kept?.key ?? keyOf(group);
    given.add(key);
    const places = covered?.map((line, at) => (kept ? placeIn(kept, line) : at));
    made.push({
      key,
      groups: [group],
      ...(places ? { places } : {}),
      count: kept?.count ?? places?.length ?? 0,
    });
  }
  return made;
}

/** The changes of one part of a document that go in only together (`linesWith`), as pairs. */
function tiedByLines(lines: DocumentLine[], changes: Marked[]): TiedPair[] {
  const covering = (at: number) =>
    changes.find(({ lines: covered }) => covered && covered.from <= at && at < covered.to);
  const pairs: TiedPair[] = [];
  for (const { key, lines: covered } of changes) {
    const { from, to } = covered ?? { from: 0, to: 0 };
    const linked = linesWith(
      lines,
      Array.from({ length: to - from }, (_, at) => from + at),
    );
    pairs.push(...[...linked].map((at): TiedPair => [key, covering(at)?.key ?? key]));
  }
  return pairs;
}

/** The lines of a change to a document's text, and what it takes to make some of them alone. */
function partsOf(merged: MergedLines, { groups, places, count }: Grouped): ChangeParts | undefined {
  const inLines = groups.filter((group): group is LineGroup => 'from' in group);
  return places && { ...merged, groups: inLines, places, count };
}

/**
 * The change that makes a new item, which holds every edit of the item too. Its text, notes and
 * synopsis come with it whole, and the person approves or denies them as one, as it is all new.
 * Its lines are the whole of its text.
 */
async function addedChange(
  open: OpenProject,
  merged: ProjectVersion,
  change: Marked,
  edit: ProjectEdit,
  title: string,
) {
  change.edits.push(edit);
  if (edit.kind !== 'document' || edit.part !== 'content') {
    return;
  }
  const { lines } = await documentChanges(open, merged, edit.item, edit.part);
  change.lines = { part: 'content', from: 0, to: lines.length };
  const words = openingWords(lines, 0, lines.length, title);
  if (words !== undefined) {
    change.words = words;
  }
}

/** What a proposal's merge makes of the project, with the proposal's own changes to its text. */
export interface Changing {
  /** The project as the proposal leaves it. */
  merged: ProjectVersion;
  /** The edits that lead from the project to that version. */
  edits: ProjectEdit[];
  /** The proposal's own changes to text that the person changed too. */
  own: OwnChanges;
  /** The proposal's patch, which can say which of its changes go in only together. */
  patch: Pick<Patch, 'together'>;
}

/**
 * Each change of the edits the person marks, in the edits' order: a document's by its lines, the
 * rest by section, and a new item's as one. `moves` names the items that hold the two halves of a
 * move, where a look at the compiled files made the proposal.
 */
export async function changesOf(
  open: OpenProject,
  { merged, edits, own, patch }: Changing,
  moves: readonly ItemsOfMove[] = [],
): Promise<Marked[]> {
  const seen = new Map(own.flatMap((part) => [...part.seen]));
  const changes: Marked[] = [];
  const bySection = new Map<string, Marked>();
  const titles = await shownTitles(open, merged);
  const added = new Map<string, Marked>();
  const compares = new Map<string, DocumentLine[]>();
  const pairs = keptTies(patch.together);
  for (const edit of edits) {
    const making = itemsOf(edit)[0];
    const adding = making === undefined ? undefined : added.get(making);
    if (adding) {
      await addedChange(open, merged, adding, edit, titles.get(making!)!);
      continue;
    }
    if (edit.kind === 'add-item') {
      const change: Marked = {
        key: keyed(seen, edit.item.id, 'item'),
        section: edit.item.id,
        added: true,
        edits: [edit],
      };
      added.set(edit.item.id, change);
      changes.push(change);
      continue;
    }
    if (edit.kind === 'document') {
      const compared = await documentChanges(open, merged, edit.item, edit.part);
      const ownHere = own.find(({ item, part }) => item === edit.item && part === edit.part);
      const keyOf = (group: EditGroup) =>
        keyed(seen, edit.item, edit.part, madeBy(compared.lines, group));
      const ofLines = mergedLines(ownHere, compared.lines);
      const inDocument: Marked[] = [];
      for (const change of grouped(compared.groups, ofLines, ownHere, keyOf)) {
        const { key, groups, count, places } = change;
        const parts = partsOf(ofLines, change);
        const lines = parts && {
          part: edit.part,
          from: parts.groups[0]!.from,
          to: parts.groups.at(-1)!.to,
        };
        const words =
          edit.part === 'notes'
            ? lines && notesWords(compared.lines, lines.from, lines.to, open.proposals.words.change)
            : lines && openingWords(compared.lines, lines.from, lines.to, titles.get(edit.item)!);
        const made: Marked = {
          key,
          section: edit.item,
          ...(lines ? { lines } : {}),
          ...(places && Math.max(count, places.length) > 1 ? { places } : {}),
          ...(words === undefined ? {} : { words }),
          edits: [{ ...edit, edits: groups.flatMap((group) => group.edits) }],
          ...(parts ? { parts } : {}),
        };
        inDocument.push({ ...made, edits: editsLeft(made, {}) });
      }
      changes.push(...inDocument);
      compares.set(linesKey(edit.item, edit.part), compared.lines);
      pairs.push(...tiedByLines(compared.lines, inDocument));
      continue;
    }
    const section = sectionOf(edit, open.proposals.words.section);
    const what = edit.kind === 'synopsis' ? 'synopsis' : 'item';
    const held = bySection.get(`${section}/${what}`);
    if (held) {
      held.edits.push(edit);
      continue;
    }
    const change: Marked = { key: keyed(seen, section, what), section, edits: [edit] };
    bySection.set(`${section}/${what}`, change);
    changes.push(change);
  }
  for (const change of bySection.values()) {
    const words = await whatChanges(open, merged, change.edits);
    if (words !== undefined) {
      change.words = words;
    }
  }
  const words = await changedWords(open, merged, changes, compares);
  pairs.push(...sureTies(changes, words), ...tiesOfMoves(changes, words, moves));
  return joined(changes, pairs);
}

/** The item an edit is of, and the one it goes in, if it places one. */
export function itemsOf(edit: ProjectEdit): (string | undefined)[] {
  if (!('item' in edit)) {
    return [];
  }
  const item = typeof edit.item === 'string' ? edit.item : edit.item.id;
  return 'parent' in edit ? [item, edit.parent] : [item];
}

/**
 * The edits of the changes taken, in the order the proposal makes them, each document's in one
 * edit. A new item comes only with the new item it goes in. When the person leaves out a new
 * item, what goes in it or changes in it stays out too.
 */
export function editsTaken(
  edits: ProjectEdit[],
  changes: Marked[],
  taken: (key: string) => boolean,
): ProjectEdit[] {
  const kept = new Set(changes.filter(({ key }) => taken(key)).flatMap((change) => change.edits));
  const out: ProjectEdit[] = [];
  const left = new Set<string>();
  for (const edit of edits) {
    const inLeft = itemsOf(edit).some((id) => id !== undefined && left.has(id));
    if (edit.kind === 'document') {
      const lines = [...kept].flatMap((each) =>
        each.kind === 'document' && each.item === edit.item && each.part === edit.part
          ? each.edits
          : [],
      );
      if (lines.length > 0 && !inLeft) {
        out.push({ ...edit, edits: lines });
      }
      continue;
    }
    if (kept.has(edit) && !inLeft) {
      out.push(edit);
    } else if (edit.kind === 'add-item') {
      left.add(edit.item.id);
    }
  }
  return out;
}
