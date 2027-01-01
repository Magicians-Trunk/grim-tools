/** What a proposed change's row says: its item's title, its opening words, or each value it sets. */
import {
  adaptiveTitleAsync,
  binderPlaces,
  flatten,
  inAnyCase,
  labelName,
  plainText,
  sectionTypeName,
  statusName,
} from 'scriv-tools';
import type {
  BinderItem,
  DocumentLine,
  ItemPlace,
  Project,
  ProjectEdit,
  ProjectVersion,
} from 'scriv-tools';
import type { ChangeWords } from './words.ts';
import type { OpenProject } from './open-project.ts';

/**
 * The title each item a proposal touches goes by, as the binder shows it now: the project's own,
 * and the merge's for an item only the proposal holds. A synopsis the proposal sets never renames
 * an untitled item's rows. An untitled item goes by the title that its synopsis or text gives it,
 * never its ID.
 */
export async function shownTitles(
  open: OpenProject,
  merged: ProjectVersion,
): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  for (const { project, documents } of [open, merged]) {
    for (const item of flatten(project.binder)) {
      if (!titles.has(item.id)) {
        titles.set(item.id, await adaptiveTitleAsync(item, documents.promises));
      }
    }
  }
  return titles;
}

/** How many words of a change's text its row shows. */
const OPENING_WORDS = 8;

/** A paragraph's words, as the row reads them. */
const wordsIn = (text: string) =>
  text
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '');

/**
 * The opening words of the text a change's lines hold: the new text, or what went. The row passes
 * over a heading that only says the item's title again, as the row names the item already.
 */
export function openingWords(
  lines: DocumentLine[],
  from: number,
  to: number,
  title: string,
): string | undefined {
  const named = wordsIn(title).join(' ');
  let first = true;
  for (const line of lines.slice(from, to)) {
    const read = 'now' in line ? line.now : line.was;
    const words = wordsIn(plainText(read.text));
    if (words.length === 0) {
      continue;
    }
    const heading = first && inAnyCase(words.join(' '), named);
    first = false;
    if (heading) {
      continue;
    }
    const shown = words.slice(0, OPENING_WORDS).join(' ');
    return words.length > OPENING_WORDS ? `${shown}…` : shown;
  }
  return undefined;
}

/** How many characters of a value before and after its row shows. */
const SHOWN_VALUE = 40;

/** A value as a row shows it: shortened, or the word for one that is empty. */
function shownValue(value: string | undefined, none: string) {
  const text = value?.replaceAll(/\s+/g, ' ').trim() ?? '';
  if (text === '') {
    return none;
  }
  return text.length > SHOWN_VALUE ? `${text.slice(0, SHOWN_VALUE).trimEnd()}…` : text;
}

/** A value before and after, as a row shows it: "Label: No Label → Blue". */
const beforeAfter = (
  name: string,
  was: string | undefined,
  now: string | undefined,
  { none }: ChangeWords,
) => `${name}: ${shownValue(was, none)} → ${shownValue(now, none)}`;

/** The text of one side of a comparison's lines, from one line to another, as one value. */
function sideText(lines: DocumentLine[], from: number, to: number, side: 'was' | 'now') {
  return lines
    .slice(from, to)
    .flatMap((line) => {
      const read = side === 'was' ? 'was' in line && line.was : 'now' in line && line.now;
      return read ? [plainText(read.text)] : [];
    })
    .join(' ');
}

/** A change to an item's notes, as its row says it: "Notes: (none) → Check the list items…". */
export const notesWords = (lines: DocumentLine[], from: number, to: number, words: ChangeWords) =>
  beforeAfter(
    words.notes,
    sideText(lines, from, to, 'was'),
    sideText(lines, from, to, 'now'),
    words,
  );

/** The details of an item a change sets, as the inspector names them, each as the inspector shows it. */
const detailsIn = (
  words: ChangeWords,
): [string, (project: Project, item: BinderItem) => string | undefined][] => [
  [words.title, (_project, item) => item.title],
  [words.label, (project, item) => labelName(project, item) ?? words.noLabel],
  [words.status, (project, item) => statusName(project, item) ?? words.noStatus],
  [
    words.includeInCompile,
    (_project, item) => (item.metadata?.includeInCompile ? words.yes : words.no),
  ],
  [
    words.sectionType,
    (project, item) =>
      sectionTypeName(project, item.metadata?.sectionType?.id) ?? words.byStructure,
  ],
  [
    words.customMetadata,
    (_project, item) =>
      Object.values(item.metadata?.custom ?? {})
        .filter((value) => value !== '')
        .join(', '),
  ],
  [words.keywords, (_project, item) => `${item.keywords.length}`],
];

/** Every item of a binder by ID, with where it is. */
type Places = Map<string, ItemPlace>;

/** Whether an item is anywhere inside the Trash folder. */
function trashed(places: Places, id: string) {
  for (let at = places.get(id)!.parent; at !== undefined; at = places.get(at)!.parent) {
    if (places.get(at)!.item.type === 'TrashFolder') {
      return true;
    }
  }
  return false;
}

/** The path of the folder an item is in, from its own path, as a move's row shows it. */
const folderOf = (path: string[], { top }: ChangeWords) => path.slice(0, -1).join(' / ') || top;

/**
 * Where an item moved, as the Diff says it, each path in full: "Moved to the Trash: Draft / Skills
 * → Trash", or "Moved among the items beside it: Place 1 → Place 3" in the same folder.
 */
function movedWords(before: Places, after: Places, id: string, words: ChangeWords) {
  const was = before.get(id)!;
  const now = after.get(id)!;
  if (was.parent === now.parent) {
    return words.reordered({ was: was.index + 1, now: now.index + 1 });
  }
  const what = trashed(after, id) ? words.movedToTrash : words.moved;
  return `${what}: ${folderOf(was.path, words)} → ${folderOf(now.path, words)}`;
}

/**
 * What a change to an item that isn't to its text does, in the words its row shows, each detail
 * before and after: "Label: No Label → Blue · Status: No Status → First Draft", or "Synopsis:
 * (none) → The opening…". A move says where from and where to. The row names a change to the project's own settings by its section
 * alone.
 */
export async function whatChanges(
  open: OpenProject,
  merged: ProjectVersion,
  edits: ProjectEdit[],
): Promise<string | undefined> {
  const words = open.proposals.words.change;
  const said: string[] = [];
  let places: [Places, Places] | undefined;
  for (const edit of edits) {
    if (edit.kind === 'synopsis') {
      const was = await open.documents.promises.synopsis(edit.item);
      const now = await merged.documents.promises.synopsis(edit.item);
      said.push(beforeAfter(words.synopsis, was, now, words));
    } else if (edit.kind === 'move-item') {
      places ??= [await binderPlaces(open), await binderPlaces(merged)];
      said.push(movedWords(...places, edit.item, words));
    } else if (edit.kind === 'remove-item') {
      said.push(words.removed);
    } else if (edit.kind === 'set-item') {
      for (const [name, read] of detailsIn(words)) {
        const was = read(open.project, edit.was);
        const now = read(merged.project, edit.item);
        if (was !== now) {
          said.push(beforeAfter(name, was, now, words));
        }
      }
    }
  }
  return said.length === 0 ? undefined : [...new Set(said)].join(' · ');
}
