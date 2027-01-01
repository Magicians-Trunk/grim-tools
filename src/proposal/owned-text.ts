/**
 * A proposal reviewed in Edit mode, like track changes: the editor holds the text as the proposal
 * would make it, with what it adds marked and what it takes away struck through where it stood.
 * What the person types there is theirs: the window saves a paragraph they touch as they left it, and
 * no other one. Every paragraph they leave alone keeps the project's own text until Apply Decided. The comparison of the project's text with the proposal's ties each line to a paragraph
 * of either, and each change of the proposal to its lines.
 */
import { plainText } from 'scriv-tools';
import type { DocumentLine, WrittenParagraph } from 'scriv-tools';
import type { ProposalChange } from './proposal-changes.ts';
import { linesWith, reshapedTables } from './paragraph-parts.ts';
import { wordsOf } from './proposal-typed.ts';
import { pairedInRun } from './typed-pairs.ts';

/** A comparison line, with its paragraph in the project's text and in the proposal's. */
interface Placed {
  line: DocumentLine;
  ours?: number;
  proposed?: number;
}

/** Each line of a comparison, with where its paragraphs are on either side. */
function placedLines(lines: DocumentLine[]): Placed[] {
  let ours = 0;
  let proposed = 0;
  return lines.map((line) => ({
    line,
    ...('was' in line ? { ours: ours++ } : {}),
    ...('now' in line ? { proposed: proposed++ } : {}),
  }));
}

/** Words the proposal puts in, by their paragraph in its text and their offsets in its words. */
export interface AddedWords {
  /** The paragraph's place in the proposal's text, from 0. */
  paragraph: number;
  /** The offset in the paragraph where the words start. */
  start: number;
  /** The offset just past the words. */
  end: number;
}

/** Words the proposal takes away, where they stood in its text, or a whole paragraph of them. */
export interface RemovedWords {
  /** The paragraph's place in the proposal's text, from 0. */
  paragraph: number;
  /** The offset in the paragraph where the words stood. */
  offset: number;
  /** The words. */
  text: string;
  /** Whether they are a whole paragraph, which the proposal takes out. */
  whole: boolean;
}

/** A change of the proposal as Edit mode shows it over the proposal's text. */
export interface ShownChange {
  /** The key of the change, which each call on the proposal takes. */
  key: string;
  /**
   * The proposal's paragraphs it covers, and the last one past it. The same holds where it only
   * takes away.
   */
  from: number;
  /** The place just past the last of those paragraphs. */
  to: number;
  /** The words that the change puts in, to mark as new. */
  added: AddedWords[];
  /** The words that the change takes out, to show struck through. */
  removed: RemovedWords[];
}

/** How many of the proposal's paragraphs come before a line. */
const proposedBefore = (placed: Placed[], at: number) =>
  placed.slice(0, at).filter(({ proposed }) => proposed !== undefined).length;

/**
 * A line a change covers: one the proposal adds, takes away or changes, never one left the same.
 */
type CoveredLine = Exclude<DocumentLine, { kind: 'same' }>;

/**
 * Whether a line is one a change covers. A change's lines are a run its group made of lines that
 * differ, so none stays the same. This only tells the type so.
 */
const covers = (one: {
  line: DocumentLine;
  at: number;
}): one is { line: CoveredLine; at: number } => one.line.kind !== 'same';

/** What one line adds and takes away, over the proposal's text. */
function lineWords(
  placed: Placed[],
  at: number,
  line: CoveredLine,
): Pick<ShownChange, 'added' | 'removed'> {
  const { proposed } = placed[at]!;
  if (line.kind === 'added') {
    const words = plainText(line.now.text);
    return { added: [{ paragraph: proposed!, start: 0, end: words.length }], removed: [] };
  }
  if (line.kind === 'removed') {
    const text = plainText(line.was.text);
    return {
      added: [],
      removed: [{ paragraph: proposedBefore(placed, at), offset: 0, text, whole: true }],
    };
  }
  const added: AddedWords[] = [];
  const removed: RemovedWords[] = [];
  let shift = 0;
  for (const word of line.words) {
    const offset = word.start + shift;
    if (word.was !== '') {
      removed.push({ paragraph: proposed!, offset, text: word.was, whole: false });
    }
    if (word.now !== '') {
      added.push({ paragraph: proposed!, start: offset, end: offset + word.now.length });
    }
    shift += word.now.length - word.was.length;
  }
  return { added, removed };
}

/** Each change of a document's text, as Edit mode shows it over the proposal's text. */
export function shownChanges(lines: DocumentLine[], changes: ProposalChange[]): ShownChange[] {
  const placed = placedLines(lines);
  return changes.flatMap(({ key, lines: covered }) => {
    if (covered?.part !== 'content') {
      return [];
    }
    const inside = placed.slice(covered.from, covered.to);
    const proposed = inside.flatMap((each) => (each.proposed === undefined ? [] : [each.proposed]));
    const from = proposed[0] ?? proposedBefore(placed, covered.from);
    const to = proposed.length > 0 ? proposed.at(-1)! + 1 : from;
    const words = inside
      .map(({ line }, at) => ({ line, at: covered.from + at }))
      .filter(covers)
      .map(({ line, at }) => lineWords(placed, at, line));
    return [
      {
        key,
        from,
        to,
        added: words.flatMap(({ added }) => added),
        removed: words.flatMap(({ removed }) => removed),
      },
    ];
  });
}

/**
 * A paragraph's identity, to tell one typed in from one left alone. A row that the person adds to a
 * table moves the cells after it, which is no typing in them.
 */
const sameAs = ({ cell, ...paragraph }: WrittenParagraph) =>
  JSON.stringify([paragraph, cell !== undefined]);

/** The pairs of each typed text with the one it was typed from, which one key asks for twice. */
const lastMatched = new WeakMap<
  WrittenParagraph[],
  { from: WrittenParagraph[]; pairs: number[] }
>();

/**
 * Where each paragraph of one list stands in another, as the longest run they share pairs them. One
 * with text counts before any blank ones, which all read the same.
 */
export function matched(from: WrittenParagraph[], to: WrittenParagraph[]): number[] {
  const last = lastMatched.get(to);
  if (last?.from === from) {
    return last.pairs;
  }
  const pairs = from === to ? from.map((_, at) => at) : longestRun(from, to);
  lastMatched.set(to, { from, pairs });
  return pairs;
}

/** The longest run of paragraphs that two lists share, as `matched` gives it. */
function longestRun(from: WrittenParagraph[], to: WrittenParagraph[]): number[] {
  const [a, b] = [from.map(sameAs), to.map(sameAs)];
  const scores = from.map(({ text }) => (text.length > 0 ? a.length + 1 : 1));
  const longest = Array.from({ length: a.length + 1 }, () =>
    Array.from({ length: b.length + 1 }, () => 0),
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      longest[i]![j] =
        a[i] === b[j]
          ? longest[i + 1]![j + 1]! + scores[i]!
          : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!);
    }
  }
  const pairs = a.map(() => -1);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) {
      pairs[i++] = j++;
    } else if (longest[i + 1]![j]! >= longest[i]![j + 1]!) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

/**
 * A run of the proposal's paragraphs, `from` to `to`, that typing changed into the typed ones
 * `typedFrom` to `typedTo`.
 */
export interface TypedRun {
  /** The first of the proposal's paragraphs that the typing changed. */
  from: number;
  /** The place just past the last of them. */
  to: number;
  /** The first of the typed paragraphs in their place. */
  typedFrom: number;
  /** The place just past the last of those. */
  typedTo: number;
}

/** Where the typed text differs from the proposal's, run by run. */
export function typedRuns(pairs: number[], typed: number): TypedRun[] {
  const runs: TypedRun[] = [];
  let i = 0;
  let j = 0;
  while (i < pairs.length || j < typed) {
    if (i < pairs.length && pairs[i] === j) {
      i += 1;
      j += 1;
      continue;
    }
    const from = i;
    while (i < pairs.length && pairs[i] === -1) {
      i += 1;
    }
    const typedTo = i < pairs.length ? pairs[i]! : typed;
    runs.push({ from, to: i, typedFrom: j, typedTo });
    j = typedTo;
  }
  return runs;
}

/** What typing in the proposal's text makes of the document, and the changes that it reached. */
export interface Owned {
  /** The document's paragraphs after the typing, to save. */
  paragraphs: WrittenParagraph[];
  /** The changes typed over, by their keys, each of which counts as approved where Settings says so. */
  approved: string[];
  /**
   * The paragraphs typed over of each of those changes that has more than one, by their places in the
   * change. The change still has its others to decide.
   */
  places: Record<string, number[]>;
}

/** The changes of a document's text whose lines the typing reached, and which paragraphs of each. */
function reachedIn(
  changes: ProposalChange[],
  reached: ReadonlySet<number>,
): Pick<Owned, 'approved' | 'places'> {
  const approved: string[] = [];
  const places: Record<string, number[]> = {};
  for (const { key, lines: covered, places: own } of changes) {
    const lines = covered!;
    const here = [...reached].filter((at) => lines.from <= at && at < lines.to);
    if (here.length === 0) {
      continue;
    }
    approved.push(key);
    if (own || lines.to - lines.from > 1) {
      const typed = here.map((at) => (own ? own[at - lines.from] : at - lines.from));
      places[key] = [...new Set(typed.filter((place) => place !== undefined))].toSorted(
        (a, b) => a - b,
      );
    }
  }
  return { approved, places };
}

/**
 * A run cut before each paragraph that the person typed in and left there, so that what they made of
 * each stands where it does, with the project's own paragraphs between.
 */
function cutRun(
  run: TypedRun,
  proposed: WrittenParagraph[],
  typed: WrittenParagraph[],
): TypedRun[] {
  const { from, to, typedFrom, typedTo } = run;
  const became = pairedInRun(
    proposed.slice(from, to).map(wordsOf),
    typed.slice(typedFrom, typedTo).map(wordsOf),
  );
  const cuts = became
    .flatMap((place, at) =>
      place === undefined ? [] : [{ from: from + at, typedFrom: typedFrom + place }],
    )
    .slice(1);
  const starts = [{ from, typedFrom }, ...cuts];
  return starts.map((start, at) => ({
    ...start,
    to: starts[at + 1]?.from ?? to,
    typedTo: starts[at + 1]?.typedFrom ?? typedTo,
  }));
}

/** Where the typing reached the proposal's text, and the lines that go into the project with it. */
function reachedBy(
  placed: Placed[],
  lines: DocumentLine[],
  runs: TypedRun[],
  typed: WrittenParagraph[],
): Set<number> {
  /** The line of each of the proposal's paragraphs, in their order. */
  const at = placed.flatMap(({ proposed }, line) => (proposed === undefined ? [] : [line]));
  const tables = reshapedTables(lines);
  return linesWith(
    lines,
    runs.flatMap(({ from, to, typedFrom, typedTo }) => {
      if (from < to) {
        return at.slice(from, to);
      }
      // A row that the person adds to a table of another shape goes in with all of the table.
      const isRow = typed.slice(typedFrom, typedTo).some(({ cell }) => cell !== undefined);
      const beside = at.slice(Math.max(from - 1, 0), from + 1);
      return isRow ? beside.filter((line) => tables.has(line)) : [];
    }),
  );
}

/**
 * The place that the file keeps each paragraph at that the proposal only moves, by the line that puts
 * it in its new place, where the typing did not reach it.
 */
function movedFrom(lines: DocumentLine[], reached: ReadonlySet<number>): Map<number, number> {
  const taken = Map.groupBy(
    lines.flatMap((line, at) =>
      line.kind === 'removed' && !reached.has(at) ? [{ at, words: plainText(line.was.text) }] : [],
    ),
    ({ words }) => words,
  );
  return new Map(
    lines.flatMap((line, at): [number, number][] => {
      const words = line.kind === 'added' && !reached.has(at) ? plainText(line.now.text) : '';
      const from = words === '' ? undefined : taken.get(words)?.shift()?.at;
      return from === undefined ? [] : [[at, from]];
    }),
  );
}

/**
 * The document as the project keeps it, from the proposal's text as typed in: each paragraph that the
 * person typed in as they left it, with those that go with it (`linesWith`), and every other as the
 * project has it. The changes over what they typed in count as typed over.
 */
export function ownedText(
  ours: WrittenParagraph[],
  proposed: WrittenParagraph[],
  typed: WrittenParagraph[],
  lines: DocumentLine[],
  changes: ProposalChange[],
): Owned {
  const placed = placedLines(lines);
  const pairs = matched(proposed, typed);
  const runs = typedRuns(pairs, typed.length).flatMap((run) => cutRun(run, proposed, typed));
  const starts = new Map(runs.map((run) => [run.from, run]));
  const reached = reachedBy(placed, lines, runs, typed);
  const tables = reshapedTables(lines);
  const paragraphs: WrittenParagraph[] = [];
  /** Writes what the person typed in one of the proposal's paragraphs, or new before it. */
  const write = (paragraph: number, isNew: boolean, into = paragraphs) => {
    const run = starts.get(paragraph);
    if (run && (run.from === run.to) === isNew) {
      into.push(...typed.slice(run.typedFrom, run.typedTo));
    }
  };
  const moved = movedFrom(lines, reached);
  /** New paragraphs after one that the proposal only moves, which go after it where the file has it. */
  const after = new Map<number, WrittenParagraph[]>();
  /** How many paragraphs the file has once each line is written. */
  const ends = new Map<number, number>();
  write(0, true);
  for (const [at, { ours: own, proposed: paragraph }] of placed.entries()) {
    const stayed = paragraph === undefined ? undefined : typed[pairs[paragraph]!];
    if (paragraph !== undefined) {
      write(paragraph, false);
    }
    if (reached.has(at)) {
      paragraphs.push(...(stayed ? [stayed] : []));
    } else if (own !== undefined) {
      // A row that the person added to a table moves the cells after it.
      const cell = tables.has(at) ? undefined : stayed?.cell;
      paragraphs.push(cell ? { ...ours[own]!, cell } : ours[own]!);
      paragraphs.push(...(after.get(at) ?? []));
    }
    ends.set(at, paragraphs.length);
    if (paragraph !== undefined) {
      const there = moved.get(at);
      const held: WrittenParagraph[] = [];
      write(paragraph + 1, true, there === undefined ? paragraphs : held);
      if (there !== undefined && there < at) {
        paragraphs.splice(ends.get(there)!, 0, ...held);
      } else if (there !== undefined) {
        after.set(there, held);
      }
    }
  }
  return { paragraphs, ...reachedIn(changes, reached) };
}
