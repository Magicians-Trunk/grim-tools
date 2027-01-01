/**
 * The lines of a comparison that go into the project together once the person types in one of them.
 * Most go alone. The parts of one paragraph that a proposal splits or joins hold its words between
 * them, so one of them alone would take words out of the project, or write them twice. So do the two
 * places of a paragraph that it moves. A table whose shape a proposal changes goes only whole, as a
 * merge can't put the rest of that change in later.
 */
import { plainText, wordRuns } from 'scriv-tools';
import type { DocumentLine, ReadParagraph } from 'scriv-tools';

/** The least words that say that a paragraph took them from another one, where they are not all it has. */
const TAKEN_WORDS = 2;

/** Where a line is in a table, if it is in one. */
const cellOf = (line: DocumentLine) => ('now' in line ? line.now.cell : line.was.cell);

/** Whether a line gives a table another shape. */
function reshapes(line: DocumentLine): boolean {
  if (line.kind === 'added' || line.kind === 'removed') {
    return true;
  }
  const [was, now] = [line.was.cell, line.now.cell];
  return was?.row !== now?.row || was?.column !== now?.column || was?.part !== now?.part;
}

/** The lines of each table whose shape the proposal changes, by each of those lines. */
function tablesIn(lines: DocumentLine[]): Map<number, Set<number>> {
  const tables = new Map<number, Set<number>>();
  let table: number[] = [];
  for (let at = 0; at <= lines.length; at += 1) {
    const line = lines[at];
    if (line && cellOf(line)) {
      table.push(at);
      continue;
    }
    if (table.some((each) => reshapes(lines[each]!))) {
      const whole = new Set(table);
      table.forEach((each) => tables.set(each, whole));
    }
    table = [];
  }
  return tables;
}

/** A paragraph of one side of a comparison: its line, and its words that no other one took yet. */
interface Side {
  at: number;
  paired: boolean;
  letters: number;
  left: Map<string, number>;
}

/** How many letters, and how many words, one paragraph has of another one. */
interface Shared {
  letters: number;
  words: number;
}

function sideOf(read: ReadParagraph, at: number, paired: boolean): Side {
  const { was: words } = wordRuns(plainText(read.text), '');
  const left = new Map<string, number>();
  for (const word of words) {
    left.set(word, (left.get(word) ?? 0) + 1);
  }
  return { at, paired, letters: words.join('').length, left };
}

/** The words that two paragraphs both have left. With `take`, neither has them left after. */
function sharedBy(was: Side, now: Side, take = false): Shared {
  const shared: Shared = { letters: 0, words: 0 };
  for (const [word, count] of now.left) {
    const held = Math.min(count, was.left.get(word) ?? 0);
    shared.letters += held * word.length;
    shared.words += held;
    if (take && held > 0) {
      now.left.set(word, count - held);
      was.left.set(word, was.left.get(word)! - held);
    }
  }
  return shared;
}

const lettersLeft = ({ left }: Side) =>
  [...left].reduce((sum, [word, count]) => sum + word.length * count, 0);

/** Each pair of a project's paragraph and a proposal's that share words, the most first. */
function pairsOf(was: Side[], now: Side[]) {
  const holding = Map.groupBy(
    was.flatMap((old) => [...old.left.keys()].map((word) => ({ word, old }))),
    ({ word }) => word,
  );
  return now
    .flatMap((next) => {
      const olds = new Set(
        [...next.left.keys()].flatMap((word) => (holding.get(word) ?? []).map(({ old }) => old)),
      );
      return [...olds]
        .filter((old) => !old.paired || !next.paired)
        .map((old) => ({ old, next, letters: sharedBy(old, next).letters }));
    })
    .toSorted(
      (one, other) =>
        other.letters - one.letters ||
        Math.abs(one.old.at - one.next.at) - Math.abs(other.old.at - other.next.at),
    );
}

/**
 * The lines that share the words of one paragraph of the project, by each of those lines. The words
 * of each paragraph go to another one once, to the one that has most of them first. A paragraph of the
 * proposal is a part of one of the project's where it has most of its words from that, or most of those
 * that its other parts lack. One of the project's is a part of one that the proposal joins where most
 * of its words are there.
 */
function partsIn(lines: DocumentLine[]): Map<number, Set<number>> {
  const was: Side[] = [];
  const now: Side[] = [];
  for (const [at, line] of lines.entries()) {
    if (line.kind === 'same' || cellOf(line)) {
      continue;
    }
    const paired = line.kind === 'changed';
    const [old, next] = [
      'was' in line ? sideOf(line.was, at, paired) : undefined,
      'now' in line ? sideOf(line.now, at, paired) : undefined,
    ];
    if (old && next) {
      sharedBy(old, next, true);
    }
    was.push(...(old ? [old] : []));
    now.push(...(next ? [next] : []));
  }
  const links = new Map<Side, { next: Side; letters: number }[]>();
  for (const { old, next } of pairsOf(was, now)) {
    const { letters, words } = sharedBy(old, next);
    const isMost = [next.letters, old.letters, lettersLeft(old)].some((all) => letters * 2 >= all);
    const isAll = letters > 0 && (letters === next.letters || letters === old.letters);
    if (isAll || (words >= TAKEN_WORDS && isMost)) {
      sharedBy(old, next, true);
      links.set(old, [...(links.get(old) ?? []), { next, letters }]);
    }
  }
  const parts = new Map<number, Set<number>>();
  for (const [old, linked] of links) {
    const held = linked.reduce((sum, { letters }) => sum + letters, 0);
    // A few words of a paragraph that goes are no part of it.
    if (!old.paired && held * 2 < old.letters) {
      continue;
    }
    const together = new Set([old, ...linked.map(({ next }) => next)].map(({ at }) => at));
    for (const at of together) {
      parts.get(at)?.forEach((each) => together.add(each));
    }
    together.forEach((at) => parts.set(at, together));
  }
  return parts;
}

/** What `make` makes of the lines of a comparison, which every key typed asks for. */
function keptBy<Made>(make: (lines: DocumentLine[]) => Made) {
  const kept = new WeakMap<DocumentLine[], Made>();
  return (lines: DocumentLine[]): Made => {
    const made = kept.get(lines) ?? make(lines);
    kept.set(lines, made);
    return made;
  };
}

/** The lines of each table whose shape the proposal changes, by each of those lines. */
export const reshapedTables = keptBy(tablesIn);

const sharedParts = keptBy(partsIn);

/** The lines of a comparison that go into the project with those that the person typed in. */
export const linesWith = (lines: DocumentLine[], typed: Iterable<number>): Set<number> =>
  new Set(
    [...typed].flatMap((at) => {
      const line = lines[at]!;
      const parts = line.kind === 'same' ? undefined : sharedParts(lines).get(at);
      return [at, ...((cellOf(line) ? reshapedTables(lines).get(at) : parts) ?? [])];
    }),
  );
