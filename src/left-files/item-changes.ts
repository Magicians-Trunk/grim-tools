/**
 * What the changes of a file did to a project, part by part: each paragraph, each run of a few words, the
 * title and each value of the metadata. The parts tell whether a project still holds the changes. The
 * project's files alone can't: once git took the project back, a later change of the same page gives them
 * other bytes too.
 */
import { flatten, markupText, projectDocuments, textBytes } from 'scriv-tools';
import type { BinderItem, DocumentReads, DocumentText, Project } from 'scriv-tools';
import { hashOf } from '../run/hash-of.ts';
import type { ItemChanges, SideChanges } from './written-record.ts';

/** How often something is there, by its hash. */
export type PartCounts = Record<string, number>;

/** How often one side of a project holds each part of it. */
export interface SideParts {
  /** Its parts, such as the paragraphs with text, or each value of the metadata. */
  parts: PartCounts;
  /** The runs of words. */
  runs: PartCounts;
  /** The words of its text, each run of letters or digits by itself. */
  words: PartCounts;
  /** Its text as a whole. */
  texts: PartCounts;
}

/**
 * What a project holds that a file can change, by side: for each item its place and metadata, its text,
 * its notes, its comments and its synopsis, and then what belongs to no item. The project keeps the sides
 * in files of their own, so git can take one back alone.
 */
export type ItemParts = Record<string, SideParts>;

/** A project, as far as its parts go. */
export type ReadProject = Pick<
  Project,
  'dir' | 'files' | 'binder' | 'styles' | 'customFields' | 'compileSettings'
>;

/** An item, with the IDs of the item that it is under and of the one before it. */
interface PlacedItem {
  item: BinderItem;
  parent: string;
  after: string;
}

/** The items under one, each by its ID with its place. */
const under = (parent: string, held: readonly BinderItem[]): [string, PlacedItem][] =>
  held.map((item, at) => [item.id, { item, parent, after: held[at - 1]?.id ?? '' }]);

/** Each item of a binder by its ID, with its place. */
const placedItems = (binder: BinderItem[]): Map<string, PlacedItem> =>
  new Map([
    ...under('', binder),
    ...flatten(binder).flatMap(({ id, children }) => under(id, children)),
  ]);

/** The parts of an item that the binder holds. A selection of its text is none, since no file has it. */
function binderParts(item: BinderItem): unknown[] {
  const { custom = {}, notesTextSelection: _selection, ...metadata } = item.metadata ?? {};
  return [
    ['title', item.title],
    ['keywords', item.keywords],
    ...Object.entries(metadata),
    ...Object.entries(custom).map(([field, value]) => ['custom', field, value]),
  ];
}

/** A side that holds nothing. */
const NO_PARTS: SideParts = { parts: {}, runs: {}, words: {}, texts: {} };

/** How many words a run has: enough that two texts seldom share one by chance. */
const RUN_WORDS = 3;

/** How many digits of its hash name a part, so that the record stays small. */
const NAME_DIGITS = 16;

/** What stands before the first word of a text, and after the last. */
const EDGE = Array.from({ length: RUN_WORDS - 1 }, () => '');

const WORD = /[\p{L}\p{N}]+/gu;

/** Each run of words next to each other, with the edges of the text. */
function wordRuns(words: readonly string[]): string[] {
  const all = [...EDGE, ...words, ...EDGE];
  return all.slice(EDGE.length).map((_, at) => all.slice(at, at + RUN_WORDS).join(' '));
}

/** Counts how often each is there, by its name. */
async function counted(held: readonly unknown[]): Promise<PartCounts> {
  const hashes = await Promise.all(held.map((each) => hashOf(textBytes(JSON.stringify(each)))));
  const counts: PartCounts = {};
  for (const name of hashes.map((hash) => hash.slice(0, NAME_DIGITS))) {
    counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
}

/** The words of a text. */
const wordsIn = (text: string): string[] => text.match(WORD) ?? [];

/** The words of a document's paragraphs. */
const wordsOf = ({ paragraphs }: DocumentText): string[] =>
  paragraphs.flatMap(({ content }) => wordsIn(markupText(content)));

/** The side of a project that holds parts, with the words of them, and no runs of words. */
const partsSide = async (
  parts: readonly unknown[],
  words: readonly string[] = [],
): Promise<SideParts> => ({
  ...NO_PARTS,
  parts: await counted(parts),
  words: await counted(words),
});

/** The side of the paragraphs of a document. */
async function textSide(document: DocumentText): Promise<SideParts> {
  const { paragraphs } = document;
  const words = wordsOf(document);
  const written = paragraphs.map(({ content }) => content).filter(({ length }) => length > 0);
  return {
    parts: await counted(written),
    runs: await counted(wordRuns(words)),
    words: await counted(words),
    texts: await counted([paragraphs]),
  };
}

/** The sides of an item, each by its name. */
async function itemSides(
  { item, parent, after }: PlacedItem,
  documents: DocumentReads,
): Promise<[string, SideParts][]> {
  const { id } = item;
  const text = await documents.text(id);
  const notes = await documents.text(id, 'notes');
  const synopsis = await documents.synopsis(id);
  const comments = [...text.comments, ...notes.comments];
  const said = comments.flatMap((comment) => wordsOf(comment.text));
  const binder = [['place', parent, after], ...binderParts(item)];
  return [
    [`${id}/binder`, await partsSide(binder, wordsIn(item.title ?? ''))],
    [`${id}/text`, await textSide(text)],
    [`${id}/notes`, await textSide(notes)],
    [`${id}/comments`, await partsSide(comments, said)],
    [`${id}/synopsis`, await partsSide([synopsis], wordsIn(synopsis))],
  ];
}

/** The sides of what belongs to no item: the rows of the project's metadata, its styles and its fields. */
async function projectSides({
  styles,
  customFields,
  compileSettings,
}: ReadProject): Promise<[string, SideParts][]> {
  const metadata = Object.entries(compileSettings?.projectSettings.metadata ?? {});
  const rows = metadata.flatMap(([key, value]) =>
    Array.isArray(value) ? value.map((row) => [key, row]) : [[key, value]],
  );
  return [
    ['project/metadata', await partsSide(rows)],
    ['project/styles', await partsSide(styles)],
    ['project/fields', await partsSide(customFields)],
  ];
}

/** What a project holds now of some items, and of what belongs to no item. An item that is gone has no side. */
export async function itemParts(
  project: ReadProject,
  items: readonly string[],
): Promise<ItemParts> {
  const { promises } = projectDocuments(project.dir, project.files);
  const placed = placedItems(project.binder);
  const sides = await projectSides(project);
  for (const id of items) {
    const found = placed.get(id);
    if (found !== undefined) {
      sides.push(...(await itemSides(found, promises)));
    }
  }
  return Object.fromEntries(sides);
}

/** What is there more often in `more` than in `less`, with how often it is in `less`. */
const moreIn = (more: PartCounts, less: PartCounts): PartCounts =>
  Object.fromEntries(
    Object.entries(more).flatMap(([name, count]) => {
      const other = less[name] ?? 0;
      return count > other ? [[name, other]] : [];
    }),
  );

/** What changed on one side. */
function sideChanges(before: SideParts, after: SideParts): SideChanges {
  const gone = { ...moreIn(before.parts, after.parts), ...moreIn(before.runs, after.runs) };
  const brought = moreIn(after.parts, before.parts);
  if (Object.keys(gone).length + Object.keys(brought).length === 0) {
    // A change of the empty lines or of a paragraph's style changes the text as a whole alone.
    return {
      gone: moreIn(before.texts, after.texts),
      brought: moreIn(after.texts, before.texts),
      words: {},
    };
  }
  return { gone, brought, words: moreIn(after.words, before.words) };
}

/** What changed between what a project held before and what it holds after, by each side that changed. */
export function changesOf(before: ItemParts, after: ItemParts): ItemChanges {
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const sides = names.map((name): [string, SideChanges] => [
    name,
    sideChanges(before[name] ?? NO_PARTS, after[name] ?? NO_PARTS),
  ]);
  return Object.fromEntries(
    sides.filter(([, { gone, brought }]) => Object.keys({ ...gone, ...brought }).length > 0),
  );
}

/**
 * Whether a side holds its changes: nothing that they took away is back, and a part that they brought is
 * there, or each word of them.
 */
function sideHolds({ gone, brought, words }: SideChanges, now: SideParts): boolean {
  const all: PartCounts = { ...now.parts, ...now.runs, ...now.texts };
  const isMore = (counts: PartCounts) => (entry: [string, number]) =>
    (counts[entry[0]] ?? 0) > entry[1];
  const parts = Object.entries(brought);
  const said = Object.entries(words);
  return (
    !Object.entries(gone).some(isMore(all)) &&
    (parts.length === 0 ||
      parts.some(isMore(all)) ||
      (said.length > 0 && said.every(isMore(now.words))))
  );
}

/**
 * Whether a project holds changes: each side that they changed does. A side with neither can be either,
 * such as a line that somebody wrote anew, so it counts as without the changes. So does a change that no
 * side counted. A write then asks, and nothing goes with no word.
 */
export function holdChanges(changes: ItemChanges, now: ItemParts): boolean {
  const sides = Object.entries(changes);
  return sides.length > 0 && sides.every(([name, side]) => sideHolds(side, now[name] ?? NO_PARTS));
}
