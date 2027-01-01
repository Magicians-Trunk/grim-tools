/**
 * The changes of a proposal that go in only together: the parts of a paragraph that it splits or joins,
 * and the two halves of a move, such as a new item and the text that it takes. The proposal keeps the
 * halves that the program that made it knows of. In any proposal, the library's rule for moved words
 * finds those that are sure.
 */
import {
  flatten,
  mayShareMove,
  movingPhrases,
  plainText,
  readParagraphs,
  sureMoves,
} from 'scriv-tools';
import type {
  BinderItem,
  DocumentLine,
  ItemsOfMove,
  ProjectEdit,
  ProjectVersion,
  TextChange,
} from 'scriv-tools';
import type { Marked } from './proposal-changes.ts';
import type { OpenProject } from './open-project.ts';

/** Two changes that go in only together, by their keys. */
export type TiedPair = readonly [string, string];

/** The items of a binder that are not in its Trash, by their IDs. */
const outOfTrash = (binder: BinderItem[]) =>
  new Map(
    flatten(binder.filter(({ type }) => type !== 'TrashFolder')).map((item) => [item.id, item]),
  );

/** The words of an item's text or notes, a line for each paragraph. */
async function partWords(
  { project, documents }: ProjectVersion,
  id: string,
  part: 'content' | 'notes',
): Promise<string> {
  const paragraphs = readParagraphs(project, await documents.promises.text(id, part));
  return paragraphs.map(({ text }) => plainText(text)).join('\n');
}

/** All the words of an item: its title, its text, its notes and its synopsis. */
const wordsOf = async (version: ProjectVersion, { id, title = '' }: BinderItem): Promise<string> =>
  [
    title,
    await partWords(version, id, 'content'),
    await partWords(version, id, 'notes'),
    await version.documents.promises.synopsis(id),
  ].join('\n');

/** The words of a comparison's lines on one side. */
const sideWords = (lines: DocumentLine[], side: 'was' | 'now') =>
  lines
    .flatMap((line) => {
      const read = side === 'was' ? 'was' in line && line.was : 'now' in line && line.now;
      return read ? [plainText(read.text)] : [];
    })
    .join('\n');

/**
 * The words of an item, and of those in it, that one side has and the other has not, as where the item
 * goes to the Trash. None where both sides have it.
 */
async function wordsOnlyIn(
  version: ProjectVersion,
  held: ReadonlyMap<string, BinderItem>,
  other: ReadonlyMap<string, BinderItem>,
  id: string,
): Promise<string> {
  const item = other.has(id) ? undefined : held.get(id);
  const own = item === undefined ? [] : flatten([item]).filter((each) => !other.has(each.id));
  return (await Promise.all(own.map((each) => wordsOf(version, each)))).join('\n');
}

/** The words that an edit of an item changes, beside those of its text and its notes. */
async function editWords(
  ours: ProjectVersion,
  merged: ProjectVersion,
  held: Record<'was' | 'now', Map<string, BinderItem>>,
  edit: ProjectEdit,
): Promise<TextChange> {
  if (edit.kind === 'synopsis') {
    return {
      before: await ours.documents.promises.synopsis(edit.item),
      after: await merged.documents.promises.synopsis(edit.item),
    };
  }
  if (edit.kind === 'set-item') {
    return { before: edit.was.title, after: edit.item.title };
  }
  if (edit.kind !== 'remove-item' && edit.kind !== 'move-item') {
    return {};
  }
  return {
    before: await wordsOnlyIn(ours, held.was, held.now, edit.item),
    after: await wordsOnlyIn(merged, held.now, held.was, edit.item),
  };
}

/**
 * The words that each change takes out and puts in.
 *
 * @param compared - The comparison's lines of each document that a change is in, by `linesKey`.
 */
export async function changedWords(
  ours: OpenProject,
  merged: ProjectVersion,
  changes: readonly Marked[],
  compared: ReadonlyMap<string, DocumentLine[]>,
): Promise<TextChange[]> {
  const held = { was: outOfTrash(ours.project.binder), now: outOfTrash(merged.project.binder) };
  const all: TextChange[] = [];
  for (const { section, lines, edits } of changes) {
    const first = edits[0]!;
    if (first.kind === 'add-item') {
      all.push({ after: await wordsOf(merged, first.item) });
      continue;
    }
    if (lines) {
      const own = compared.get(linesKey(section, lines.part))!.slice(lines.from, lines.to);
      all.push({ before: sideWords(own, 'was'), after: sideWords(own, 'now') });
      continue;
    }
    const words = await Promise.all(edits.map((edit) => editWords(ours, merged, held, edit)));
    const side = (which: keyof TextChange) => words.flatMap((each) => each[which] ?? []).join('\n');
    all.push({ before: side('before'), after: side('after') });
  }
  return all;
}

/** The key of a document's comparison: its item, and its part. */
export const linesKey = (item: string, part: string) => `${item}/${part}`;

/** The changes that hold the two halves of a move for sure, by the words that each one changes. */
export const sureTies = (changes: readonly Marked[], words: readonly TextChange[]): TiedPair[] =>
  sureMoves(words).map(([one, other]) => [changes[one]!.key, changes[other]!.key]);

/** The changes that a proposal keeps together, as pairs. */
export const keptTies = (together: readonly string[][] = []): TiedPair[] =>
  together.flatMap(([first, ...rest]) => rest.map((key): TiedPair => [first!, key]));

/**
 * The changes that hold the two halves of the moves that a look names, by the items that share each.
 * Where the words don't say which changes of the two items those are, it is all of them.
 */
export function tiesOfMoves(
  changes: readonly Marked[],
  words: readonly TextChange[],
  moves: readonly ItemsOfMove[],
): TiedPair[] {
  const moving = changes.map(({ key, section }, at) => ({
    key,
    section,
    phrases: movingPhrases(words[at]!),
  }));
  return moves.flatMap(([one, other]) => {
    const pairs = moving
      .filter(({ section }) => section === one)
      .flatMap((from) =>
        moving
          .filter(({ section, key }) => section === other && key !== from.key)
          .map((to) => ({ keys: [from.key, to.key] as const, from, to })),
      );
    const shared = pairs.filter(({ from, to }) => mayShareMove(from.phrases, to.phrases));
    const tied = shared.length > 0 || one === other ? shared : pairs;
    return tied.map(({ keys }) => keys);
  });
}

/** The changes, each with those that go in only with it, and with those that go in only with those. */
export function joined(changes: readonly Marked[], pairs: readonly TiedPair[]): Marked[] {
  const sets = new Map(changes.map(({ key }) => [key, new Set([key])]));
  // A kept pair can name a change that the project has already.
  for (const pair of pairs.filter((each) => each.every((key) => sets.has(key)))) {
    const both = new Set(pair.flatMap((key) => [...sets.get(key)!]));
    both.forEach((key) => sets.set(key, both));
  }
  return changes.map((change) => {
    const tied = sets.get(change.key)!;
    const keys = changes.map(({ key }) => key).filter((key) => key !== change.key && tied.has(key));
    return keys.length > 0 ? { ...change, together: keys } : change;
  });
}

/** What the person decided of a change: made, dropped, or neither yet. */
type Decision = 'approved' | 'denied' | undefined;

/** The new item that a new item goes in, for each that goes in one, by the keys of their changes. */
function holdersOf(changes: readonly Marked[]): Map<string, string> {
  const adding = new Map(
    changes.flatMap(({ added, section, key }) => (added ? [[section, key]] : [])),
  );
  return new Map(
    changes.flatMap(({ key, edits }) =>
      edits.flatMap((edit) => {
        const holder =
          edit.kind === 'add-item' && edit.parent !== undefined
            ? adding.get(edit.parent)
            : undefined;
        return holder === undefined ? [] : [[key, holder] as const];
      }),
    ),
  );
}

/**
 * What the person decided of each change, for all that goes in only with it. Changes that go together
 * wait while the marks on them differ, so that no words go or come twice. A new item goes in only with
 * the new item that holds it: it waits for that one, and is dropped with it.
 *
 * @param markOf - The mark on a change, by its key.
 */
export function decisions(
  changes: readonly Marked[],
  markOf: (key: string) => Decision,
): Map<string, Decision> {
  const decided = new Map<string, Decision>(
    changes.map(({ key, together = [] }) => {
      const mark = markOf(key);
      return [key, together.every((other) => markOf(other) === mark) ? mark : undefined];
    }),
  );
  const holders = holdersOf(changes);
  const settle = ({ key, together = [] }: Marked): boolean => {
    const own = decided.get(key);
    const holding = [key, ...together].flatMap((each) => {
      const holder = holders.get(each);
      return holder === undefined ? [] : [decided.get(holder)];
    });
    const next = holding.includes('denied')
      ? 'denied'
      : own === 'approved' && holding.includes(undefined)
        ? undefined
        : own;
    decided.set(key, next);
    return next !== own;
  };
  // What holds a new item can wait for another one, so this looks at each change until none differs.
  let isSettled = false;
  while (!isSettled) {
    isSettled = !changes.map(settle).includes(true);
  }
  return decided;
}

/**
 * The changes that a proposal still makes once the decided ones are out of it, by their keys: those that
 * wait, and each new item that one of those goes in.
 */
export function remaining(
  changes: readonly Marked[],
  decided: ReadonlyMap<string, Decision>,
): Set<string> {
  const holders = holdersOf(changes);
  const left = new Set<string>();
  for (const { key } of changes.filter((change) => decided.get(change.key) === undefined)) {
    let at: string | undefined = key;
    while (at !== undefined) {
      left.add(at);
      at = holders.get(at);
    }
  }
  return left;
}
