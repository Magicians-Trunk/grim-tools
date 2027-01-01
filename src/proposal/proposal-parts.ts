/**
 * A change of several paragraphs, some of which the person typed over. Those are theirs, and the
 * others are still the proposal's: they show as the proposal makes them, in their places among what
 * the person typed, and an approval makes them alone.
 */
import { partOfStretch } from 'scriv-tools';
import type { DocumentEdit, DocumentLine, EditGroup, ProjectEdit } from 'scriv-tools';
import type { Marked } from './proposal-changes.ts';
import type { OwnLine } from './proposal-own.ts';
import type { KeptMark } from './proposal-reading.ts';

/** A group of edits by the lines that it covers. */
export type LineGroup = Extract<
  EditGroup,
  {
    /** The first line of the group. */
    from: number;
  }
>;

/** The comparison of a document with a merge, and what its lines are of. */
export interface MergedLines {
  /** The lines of the comparison of the document with the merge. */
  lines: DocumentLine[];
  /** The paragraphs of the project's text that the person added, by their places. */
  mine: ReadonlySet<number>;
  /** The lines that are no change of the proposal (`strayLines`). */
  stray: ReadonlySet<number>;
  /** The line of the proposal's own changes that each line is, by the line's place. */
  own: ReadonlyMap<number, OwnLine>;
  /** The keys of the proposal's own changes to the document. */
  keys: string[];
}

/** A change to a document's text, with what it takes to make some of its paragraphs alone. */
export interface ChangeParts extends MergedLines {
  /** The groups of edits that make the change, in order. */
  groups: LineGroup[];
  /** Which of the change's own paragraphs each line from its first group to its last is. */
  places: (number | undefined)[];
  /** How many paragraphs the change has of its own. */
  count: number;
}

/** Which paragraphs of a change the person typed over: all of them, or some by their places. */
type TypedPlaces = KeptMark['typed'];

/** Whether a line is of a paragraph that the person added, also where a merge takes words out of it. */
export const isOfMine = (line: DocumentLine | undefined, mine: ReadonlySet<number>) =>
  line !== undefined && 'was' in line && mine.has(line.was.paragraph);

/** Whether the person typed over the paragraph at a place of a change. */
export const isTypedOver = (typed: TypedPlaces, place: number | undefined) =>
  typed === true || (typed !== undefined && place !== undefined && typed.includes(place));

/**
 * Whether a line stays as the person left it, whichever change it shows in: they typed over it, or it
 * is a paragraph that they added while they typed over the proposal, which no change of its own is of.
 */
export function isAsLeft(
  { lines, mine, stray, own, keys }: MergedLines,
  marks: Record<string, KeptMark>,
  at: number,
): boolean {
  const line = own.get(at);
  return (
    stray.has(at) ||
    (line
      ? isTypedOver(marks[line.key]?.typed, line.place)
      : isOfMine(lines[at], mine) && keys.some((key) => marks[key]?.typed))
  );
}

/** The lines of a change with those beside it that the person added, by their places. */
interface Region {
  from: number;
  /** The lines in the order that they stand in, with the person's among them. */
  order: number[];
}

/**
 * The lines of a change that the person typed over in part. A merge knows no place for a paragraph
 * beside one that the person wrote anew, so each goes on the side that the proposal has it on. None
 * goes past a paragraph that stays.
 */
export function regionOf(
  { lines, places, mine }: Pick<ChangeParts, 'lines' | 'places' | 'mine'>,
  start: number,
  typed: number[],
): Region {
  let from = start;
  let to = start + places.length;
  while (isOfMine(lines[from - 1], mine)) {
    from -= 1;
  }
  while (isOfMine(lines[to], mine)) {
    to += 1;
  }
  const all = Array.from({ length: to - from }, (_, at) => from + at);
  const own = all.filter((at) => isOfMine(lines[at], mine));
  if (own.length === 0) {
    return { from, order: all };
  }
  const stays = all.filter(
    (at) => !isOfMine(lines[at], mine) && ['same', 'changed'].includes(lines[at]!.kind),
  );
  /** Whether no paragraph that stays, such as a row of a table, is between a line and the person's. */
  const isBeside = (at: number) =>
    own.some(
      (each) => !stays.some((still) => Math.min(at, each) < still && still < Math.max(at, each)),
    );
  const slots = new Map<number, number>();
  for (const at of all) {
    const place = places[at - start];
    const isOpen = lines[at]!.kind === 'added' && place !== undefined && isBeside(at);
    if (!isOpen || typed.includes(place)) {
      continue;
    }
    const before = typed.filter((each) => each < place).length;
    if (before === 0) {
      slots.set(at, 0);
    } else if (before === typed.length || own.length === typed.length) {
      slots.set(at, before === typed.length ? own.length : before);
    } else {
      slots.set(at, own.filter((each) => each < at).length);
    }
  }
  const inSlot = (slot: number) => all.filter((at) => slots.get(at) === slot);
  const order = all.flatMap((at) => {
    const place = own.indexOf(at);
    if (slots.has(at)) {
      return [];
    }
    return place === -1 ? [at] : [...(place === 0 ? inSlot(0) : []), at, ...inSlot(place + 1)];
  });
  return { from, order };
}

/** A run of a change's lines that one edit makes. */
interface Run {
  group: LineGroup;
  from: number;
  to: number;
  /** How many of the project's paragraphs come before it. */
  first: number;
}

/** The runs of lines of a change that the person did not type over, in the order they stand in. */
function runsLeft(parts: ChangeParts, typed: number[], marks: Record<string, KeptMark>): Run[] {
  const { lines, groups, places, mine } = parts;
  const start = groups[0]!.from;
  const { from, order } = regionOf({ lines, places, mine }, start, typed);
  const isKept = (at: number) =>
    isAsLeft(parts, marks, at) ||
    isTypedOver(typed, places[at - start]) ||
    (typed.length > 0 && isOfMine(lines[at], mine));
  let first = lines.slice(0, from).filter((line) => 'was' in line).length;
  const runs: Run[] = [];
  let last: number | undefined;
  for (const at of order) {
    const group = groups.find((each) => each.from <= at && at < each.to);
    if (group && !isKept(at)) {
      const run = runs.at(-1);
      if (run && run.group === group && last === at - 1) {
        run.to = at + 1;
      } else {
        runs.push({ group, from: at, to: at + 1, first });
      }
      last = at;
    }
    first += 'was' in lines[at]! ? 1 : 0;
  }
  return runs;
}

/** The edits that make some lines of a group as they now stand. */
function editsOfRun(lines: DocumentLine[], { group, from, to, first }: Run): DocumentEdit[] {
  if (from === group.from && to === group.to && from + 1 === to) {
    return group.edits;
  }
  const count = lines.slice(from, to).filter((line) => 'was' in line).length;
  const nowIn = (start: number, end: number) =>
    lines.slice(start, end).filter((line) => 'now' in line).length;
  const made = nowIn(from, to);
  return group.edits.map((edit) =>
    edit.kind === 'paragraphs' && made > 0
      ? {
          ...edit,
          first,
          count,
          stretch: partOfStretch(edit.stretch, nowIn(group.from, from), made),
        }
      : { kind: 'remove', first, count },
  );
}

/**
 * The edits of a change that are left to make: those of its paragraphs that the person did not type
 * over, as the marks say.
 */
export function editsLeft(
  { key, edits, parts }: Marked,
  marks: Record<string, KeptMark>,
): ProjectEdit[] {
  const typed = marks[key]?.typed;
  const [edit] = edits;
  if (typed === true || (typed && typed.length === parts?.count)) {
    return [];
  }
  const isAll = !parts?.groups.some(({ from, to }) =>
    Array.from({ length: to - from }, (_, at) => from + at).some((at) =>
      isAsLeft(parts, marks, at),
    ),
  );
  if (!parts || edit?.kind !== 'document' || (!typed && isAll)) {
    return edits;
  }
  // Of two edits at one place, the later one puts its paragraphs before those of the other.
  const runs = runsLeft(parts, typed ?? [], marks).toReversed();
  const left = runs.flatMap((run) => editsOfRun(parts.lines, run));
  return left.length > 0 ? [{ ...edit, edits: left }] : [];
}

/** The changes of a proposal, each with the edits of only the paragraphs that the person did not type over. */
export const changesLeft = (changes: Marked[], marks: Record<string, KeptMark>): Marked[] =>
  changes.map((change) => ({ ...change, edits: editsLeft(change, marks) }));
