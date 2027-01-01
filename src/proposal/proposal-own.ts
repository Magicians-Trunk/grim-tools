/**
 * The changes that a proposal makes to a document's text by itself: from the files that it starts
 * from to its own, with none of the person's edits. Each change that shows takes its key from them,
 * so its mark stays on it while the person types in the paragraph that it changes.
 */
import { alignWords, compareDocument, editGroups, plainText, textBytes } from 'scriv-tools';
import { blobName } from './patch-write.ts';
import { inProject } from './project-patch.ts';
import type {
  DocumentLine,
  DocumentPart,
  DocumentText,
  EditGroup,
  ProjectVersion,
} from 'scriv-tools';
import type { Patch } from './patch-types.ts';
import type { MergedLines } from './proposal-parts.ts';
import { folderOf, ITEM_FILE } from './proposal-reading.ts';
import type { OpenProject } from './open-project.ts';

/** The words of a line a group of edits changes: its kind, and its text before and after. */
function lineMade(line: DocumentLine): string {
  const was = 'was' in line ? plainText(line.was.text) : '';
  const now = 'now' in line ? plainText(line.now.text) : '';
  return `${line.kind}\u0000${was}\u0000${now}`;
}

/** Whether a line has no words on either side. */
const isEmptyLine = (line: DocumentLine) =>
  !('was' in line && plainText(line.was.text)) && !('now' in line && plainText(line.now.text));

/**
 * What a group of a document's edits makes, never where. That is the words of each line it
 * changes, before and after, or the edits of a comment, which name places only inside the comment. An
 * empty line counts only where no line of the group has words.
 * So its key stays the same while the person edits elsewhere and applies other proposals.
 */
export function madeBy(lines: DocumentLine[], group: EditGroup) {
  if (!('from' in group)) {
    return `${group.comment}\u0000${JSON.stringify(group.edits)}`;
  }
  const covered = lines.slice(group.from, group.to);
  // A paragraph goes with the empty one before it or after it, by what else of the document changes.
  const withWords = covered.filter((line) => !isEmptyLine(line));
  return (withWords.length > 0 ? withWords : covered).map(lineMade).join('\u0000');
}

/** How many characters of the hash of what a change makes start its key. */
const KEY_HASH_LENGTH = 16;

/** A key that stays the change's own while the change is the same: what it makes, and its count. */
export function keyed(seen: Map<string, number>, ...parts: string[]) {
  const base = parts.join('\u0000');
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return `${blobName(textBytes(base)).slice(0, KEY_HASH_LENGTH)}-${count}`;
}

/** The edits from one text to another, by the lines that each changes, with those lines. */
export async function changesBetween(
  { project }: OpenProject,
  was: DocumentText,
  now: DocumentText,
) {
  return {
    groups: await editGroups(project, was, now),
    lines: compareDocument(project, was, now).lines,
  };
}

/** A change that a proposal makes to a document's text by itself. */
export interface OwnChange {
  /** The key of the change, which each call on the proposal takes. */
  key: string;
  /** How many lines it has in the comparison of the proposal with what it starts from. */
  count: number;
  /** Which of its lines each paragraph of the project's text that it changes is of. */
  ours: Map<number, number>;
  /** Which of its lines each paragraph of the merged text that it puts there is of. */
  merged: Map<number, number>;
  /** The text of the paragraphs that it makes. */
  text: string;
  /** The comment it changes, for a change to a comment. */
  comment?: string;
  /** Its lines in the comparison of the proposal with what it starts from. */
  lines: DocumentLine[];
}

/** A proposal's own changes to one part of a document, and the keys that they take. */
export interface OwnPart {
  /** The ID of the document. */
  item: string;
  /** The part of the document: its text or its notes. */
  part: DocumentPart;
  /** The proposal's changes to that part, in the order of the text. */
  changes: OwnChange[];
  /** The paragraphs of the project's text that the person added, by their places. */
  mine: Set<number>;
  /** The paragraphs of the project's text that the person added or changed, by their places. */
  edited: Set<number>;
  /** How many changes make each thing, as `keyed` counts them. */
  seen: ReadonlyMap<string, number>;
  /** The part's text as the proposal starts from it, and as the proposal makes it. */
  texts: Record<'base' | 'theirs', DocumentText>;
}

/** A proposal's own changes to the text of the documents that the person changed since. */
export type OwnChanges = OwnPart[];

/**
 * Where each paragraph of one text stands in another, by their lines. One that changed places stands
 * where its very words do. One that went has no place.
 */
function placesIn(lines: DocumentLine[]) {
  const places = new Map(
    lines.flatMap((line): [number, number][] =>
      'was' in line && 'now' in line ? [[line.was.paragraph, line.now.paragraph]] : [],
    ),
  );
  const came = Map.groupBy(
    lines.flatMap((line) => (line.kind === 'added' ? [line.now] : [])),
    ({ text }) => plainText(text),
  );
  for (const line of lines) {
    const words = line.kind === 'removed' ? plainText(line.was.text) : '';
    const there = words === '' ? undefined : came.get(words)?.shift();
    if (line.kind === 'removed' && there) {
      places.set(line.was.paragraph, there.paragraph);
    }
  }
  return places;
}

/** The text of the paragraphs that some lines of a comparison make. */
const madeIn = (lines: DocumentLine[]) =>
  lines.map((line) => ('now' in line ? plainText(line.now.text) : '')).join('');

/** A proposal's own changes to one part of a document. */
async function ownPart(
  open: OpenProject,
  item: string,
  part: DocumentPart,
  { base, theirs, ours, merged }: Record<'base' | 'theirs' | 'ours' | 'merged', DocumentText>,
): Promise<OwnPart> {
  const { groups, lines } = await changesBetween(open, base, theirs);
  const edited = compareDocument(open.project, base, ours).lines;
  const inOurs = placesIn(edited);
  const inMerged = placesIn(compareDocument(open.project, theirs, merged).lines);
  const seen = new Map<string, number>();
  const changes = groups.map((group): OwnChange => {
    const covered = 'from' in group ? lines.slice(group.from, group.to) : [];
    return {
      key: keyed(seen, item, part, madeBy(lines, group)),
      count: covered.length,
      ours: new Map(
        covered.flatMap((line, place): [number, number][] => {
          const there = 'was' in line ? inOurs.get(line.was.paragraph) : undefined;
          return there === undefined ? [] : [[there, place]];
        }),
      ),
      merged: new Map(
        covered.flatMap((line, place): [number, number][] => {
          const there = 'now' in line ? inMerged.get(line.now.paragraph) : undefined;
          return there === undefined ? [] : [[there, place]];
        }),
      ),
      text: madeIn(covered),
      lines: covered,
      ...('comment' in group ? { comment: group.comment } : {}),
    };
  });
  const mine = edited.flatMap((line) => (line.kind === 'added' ? [line.now.paragraph] : []));
  const changed = edited.flatMap((line) => (line.kind === 'changed' ? [line.now.paragraph] : []));
  return {
    item,
    part,
    changes,
    mine: new Set(mine),
    edited: new Set([...mine, ...changed]),
    seen,
    texts: { base, theirs },
  };
}

/** Whether two texts are the same as written. */
const sameText = (one: DocumentText, other: DocumentText) =>
  one.source === other.source && JSON.stringify(one.comments) === JSON.stringify(other.comments);

/**
 * A proposal's own changes to each document that its patch changes and the person changed since. In any
 * other document, the changes that show are the proposal's own already.
 */
export async function ownChanges(
  open: OpenProject,
  patch: Patch,
  versions: Record<'base' | 'theirs' | 'merged', ProjectVersion>,
): Promise<OwnChanges> {
  const inside = patch.files.map(({ was, now }) => inProject((was ?? now)!, folderOf(open))!);
  const items = new Set(inside.flatMap((file) => ITEM_FILE.exec(file)?.[1] ?? []));
  const own: OwnChanges = [];
  for (const item of items) {
    for (const part of ['content', 'notes'] as const) {
      const text = ({ documents }: Pick<ProjectVersion, 'documents'>) =>
        documents.promises.text(item, part);
      const base = await text(versions.base);
      const ours = await text(open);
      if (!sameText(base, ours)) {
        const theirs = await text(versions.theirs);
        const merged = await text(versions.merged);
        own.push(await ownPart(open, item, part, { base, theirs, ours, merged }));
      }
    }
  }
  return own;
}

/** The place of a line's paragraph on either side of a change is one that the change covers. */
const reaches = ({ ours, merged }: OwnChange, line: DocumentLine) =>
  ('was' in line && ours.has(line.was.paragraph)) ||
  ('now' in line && merged.has(line.now.paragraph));

/** How many characters of a text another one does not have. */
const newIn = (whole: string, text: string) =>
  alignWords(whole, text).reduce((sum, { nowStart, nowEnd }) => sum + nowEnd - nowStart, 0);

/**
 * The nearest paragraphs of the project's text on either side of one that the person added, which
 * Return splits from one of them.
 */
function besideMine(mine: ReadonlySet<number>, at: number): number[] {
  let [before, after] = [at, at];
  while (mine.has(before)) {
    before -= 1;
  }
  while (mine.has(after)) {
    after += 1;
  }
  return [before, after];
}

/**
 * The lines of a comparison that are no change of the proposal, by their places, though a merge has
 * them. A paragraph that the person edited stays where it is, so the merge does not move it. Nor does
 * it move one that no change of the proposal is of. What only
 * puts words of it there once more is none either, as where they typed in a part of a paragraph that
 * the proposal splits.
 */
function strayLines({ changes, edited }: OwnPart, lines: DocumentLine[]): ReadonlySet<number> {
  const textsOf = (kinds: DocumentLine['kind'][]) =>
    lines.flatMap((line, at) =>
      'was' in line && kinds.includes(line.kind) && edited.has(line.was.paragraph)
        ? [{ at, text: plainText(line.was.text) }]
        : [],
    );
  const isOwn = (line: DocumentLine) => changes.some((change) => reaches(change, line));
  const taken = textsOf(['removed']);
  const still = lines.flatMap((line, at) =>
    line.kind === 'removed' && !isOwn(line) ? [{ at, text: plainText(line.was.text) }] : [],
  );
  const own = textsOf(['same', 'changed', 'removed']);
  const stray = new Set<number>();
  for (const [at, line] of lines.entries()) {
    const text = line.kind === 'added' ? plainText(line.now.text) : '';
    if (text === '') {
      continue;
    }
    const isNew = isOwn(line);
    const from = (isNew ? taken : [...taken, ...still]).find(
      (each) => each.text === text && !stray.has(each.at),
    );
    if (from) {
      stray.add(from.at).add(at);
    } else if (!isNew && own.some((whole) => newIn(whole.text, text) === 0)) {
      stray.add(at);
    }
  }
  return stray;
}

/** Which line of a proposal's own change a line of the comparison with the merge is. */
export const placeIn = ({ ours, merged }: OwnChange, line: DocumentLine): number | undefined =>
  ('now' in line ? merged.get(line.now.paragraph) : undefined) ??
  ('was' in line ? ours.get(line.was.paragraph) : undefined);

/** A line of a proposal's own change: the change's key, and the line's place in it. */
export interface OwnLine {
  /** The key of the change that the line is of. */
  key: string;
  /** The place of the line in that change, from 0. */
  place: number;
}

/** The line of the proposal's own changes that each line of a comparison with the merge is, if any. */
const ownLines = ({ changes }: OwnPart, lines: DocumentLine[]): ReadonlyMap<number, OwnLine> =>
  new Map(
    lines.flatMap((line, at): [number, OwnLine][] => {
      const own = line.kind === 'same' ? undefined : changes.find((each) => reaches(each, line));
      const place = own && placeIn(own, line);
      return place === undefined ? [] : [[at, { key: own!.key, place }]];
    }),
  );

/**
 * The proposal's own change that a group of edits to the project's text makes. None where the group
 * makes more than one of them, so that no mark goes on to a change that it was not given to.
 */
export function ownChange(
  { changes, mine }: OwnPart,
  lines: DocumentLine[],
  group: EditGroup,
): OwnChange | undefined {
  if (!('from' in group)) {
    return changes.find(({ comment }) => comment === group.comment);
  }
  const covered = lines.slice(group.from, group.to);
  const made = changes.filter((change) => covered.some((line) => reaches(change, line)));
  if (made.length > 0) {
    return made.length === 1 ? made[0] : undefined;
  }
  // The group changes a part that Return split from a paragraph that the proposal changes. Where it
  // stands between two of those, it is of the one that has more of its words.
  const beside = new Set(
    covered.flatMap((line) => ('was' in line ? besideMine(mine, line.was.paragraph) : [])),
  );
  const text = madeIn(covered);
  const [whole] = changes
    .filter(({ ours }) => [...ours.keys()].some((line) => beside.has(line)))
    .toSorted((one, other) => newIn(one.text, text) - newIn(other.text, text));
  return whole;
}

/** The document that a proposal's own change is to, by the change's key. */
export const documentOf = (own: OwnChanges, key: string) =>
  own.find(({ changes }) => changes.some((change) => change.key === key))?.item;

/** The comparison of a document with a merge, and what its lines are of. */
export const mergedLines = (own: OwnPart | undefined, lines: DocumentLine[]): MergedLines => ({
  lines,
  mine: own?.mine ?? new Set(),
  stray: own ? strayLines(own, lines) : new Set(),
  own: own ? ownLines(own, lines) : new Map(),
  keys: own?.changes.map(({ key }) => key) ?? [],
});
