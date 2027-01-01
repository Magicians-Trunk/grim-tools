/**
 * Deny of a change that the person typed in. The project holds their paragraph, with words of the
 * proposal in it, so a plain denial would keep those. The person chooses instead: Remove entirely
 * puts the old text back, and Keep only current edits keeps the words that they typed, on the old
 * text, and takes out the rest of the change.
 */
import { alignWords, mergeDocument } from 'scriv-tools';
import type { DocumentLine, DocumentText, Inline, WordHunk, WrittenParagraph } from 'scriv-tools';
import { pairedInRun } from './typed-pairs.ts';
import { proposed, readable } from './proposal-merge.ts';
import { keptMarks, writeMarks } from './proposal-reading.ts';
import { wordsOf } from './proposal-typed.ts';
import { summaryOf, writtenOf } from './proposal-view.ts';
import type { ShownText } from './proposal-typed.ts';
import type { ProposalChange } from './proposal-changes.ts';
import type { OwnChanges } from './proposal-own.ts';
import type { OpenProject } from './open-project.ts';

/** A change of a proposal by itself, from the files that it starts from. */
type OwnChange = OwnChanges[number]['changes'][number];

/** The lines of a comparison that a change covers. */
type ChangeLines = NonNullable<ProposalChange['lines']>;

/** What Deny does with a change that the person typed in: all of it goes, or all but their words. */
export type TypedDenial = 'remove' | 'keep';

/** The changes of some that the person typed in, by their keys. */
export async function typedOf(open: OpenProject, name: string, keys: string[]): Promise<string[]> {
  const marks = await keptMarks(open, name);
  return keys.filter((key) => marks[key]?.typed);
}

/** The paragraphs that some lines of a comparison had, from the text before. */
const wasOf = (lines: DocumentLine[], text: WrittenParagraph[]) =>
  lines.flatMap((line) => ('was' in line ? [text[line.was.paragraph]!] : []));

/** How many paragraphs of the text before some lines of a comparison hold. */
const oursIn = (lines: DocumentLine[]) => lines.filter((line) => 'was' in line).length;

/** The paragraphs that some lines of a comparison make, from the text after. */
const nowOf = (lines: DocumentLine[], text: WrittenParagraph[]) =>
  lines.flatMap((line) => ('now' in line ? [text[line.now.paragraph]!] : []));

/** A stretch of a paragraph's words, by its characters. */
interface Stretch {
  start: number;
  end: number;
}

/** A stretch that differs between two texts, without the spaces at its edges, or none if all are spaces. */
function wordsIn({ nowStart, nowEnd }: WordHunk, words: string): Stretch[] {
  const part = words.slice(nowStart, nowEnd);
  const start = nowStart + part.length - part.trimStart().length;
  const end = nowEnd - (part.length - part.trimEnd().length);
  return start < end ? [{ start, end }] : [];
}

/** The pieces of a stretch of words that one piece holds, which starts at a place in them. */
function piecesIn(piece: Inline, at: number, stretches: Stretch[]): Inline[] {
  const end = at + piece.text.length;
  const pieces: Inline[] = [];
  for (const [place, { start, end: stop }] of stretches.entries()) {
    const from = Math.max(start, at);
    const to = Math.min(stop, end);
    if (from >= to) {
      continue;
    }
    // Each stretch after the first is words of its own, so a space parts it from those before.
    if (from === start && place > 0) {
      pieces.push({ text: ' ' });
    }
    pieces.push({ ...piece, text: piece.text.slice(from - at, to - at) });
  }
  return pieces;
}

/** Whether two notes are the same: of one kind, with the same words. */
const sameNote = (one: Inline, other: Inline) => one.note === other.note && one.text === other.text;

/**
 * The words that the person typed in a paragraph the proposal adds, as a paragraph, or none. It
 * works on the typed model: each piece keeps its formatting and link, and each note that the
 * proposal didn't make stays.
 */
function typedWords(made: WrittenParagraph, typed: WrittenParagraph): WrittenParagraph[] {
  const words = wordsOf(typed);
  const stretches = alignWords(wordsOf(made), words).flatMap((hunk) => wordsIn(hunk, words));
  const notes = made.text.filter((piece) => piece.note);
  const text: Inline[] = [];
  let at = 0;
  for (const piece of typed.text) {
    if (!piece.note) {
      text.push(...piecesIn(piece, at, stretches));
      at += piece.text.length;
      continue;
    }
    const known = notes.findIndex((note) => sameNote(note, piece));
    if (known === -1) {
      text.push(piece);
    } else {
      notes.splice(known, 1);
    }
  }
  return text.length === 0 ? [] : [{ ...typed, text }];
}

/**
 * A paragraph of the old text that the proposal changed and the person typed in: what the proposal
 * made of it, what the person left, and its place in the change as Deny leaves it.
 */
interface Slot {
  made: WrittenParagraph;
  typed: WrittenParagraph;
  at: number;
}

/**
 * What Keep only current edits leaves of a change: the old text, with each paragraph that the person
 * typed in, or added, as they left it but without the proposal's words. `typed` is the change's
 * paragraphs as the editor shows them, the person's own among them.
 */
function keptParagraphs(
  lines: DocumentLine[],
  { base, theirs }: Record<'base' | 'theirs', WrittenParagraph[]>,
  typed: WrittenParagraph[],
) {
  const made = nowOf(lines, theirs);
  const became = pairedInRun(made.map(wordsOf), typed.map(wordsOf));
  const kept: WrittenParagraph[] = [];
  const slots: Slot[] = [];
  let next = 0;
  let place = 0;
  for (const line of lines) {
    const paragraph = 'now' in line ? place++ : undefined;
    const at = paragraph === undefined ? undefined : became[paragraph];
    // The person's own paragraphs before this one stay as they left them.
    if (at !== undefined) {
      kept.push(...typed.slice(next, at));
      next = at + 1;
    }
    if (line.kind === 'removed') {
      kept.push(base[line.was.paragraph]!);
      continue;
    }
    // A paragraph that the person took out leaves none of their words.
    const madeHere = made[paragraph!]!;
    const left = at === undefined ? madeHere : typed[at]!;
    if (line.kind === 'changed') {
      slots.push({ made: madeHere, typed: left, at: kept.length });
      kept.push(base[line.was.paragraph]!);
    } else {
      kept.push(...typedWords(madeHere, left));
    }
  }
  kept.push(...typed.slice(next));
  return { kept, slots };
}

/**
 * Why Deny left a change typed in undecided: the person's words touch the change's own, or none of
 * the change's paragraphs is where Deny can find it in the document.
 */
export type HeldReason = 'touching' | 'missing';

/** A change typed in that Deny left undecided, why, and the words of the paragraph that holds it. */
export interface HeldDenial {
  /** The key of the change, which each call on the proposal takes. */
  key: string;
  /** The words of that paragraph, to show to the person. */
  words: string;
  /** Why Deny left the change. */
  reason: HeldReason;
}

/** The paragraphs of a change that Deny keeps, or why it left the change. */
type Merged = { paragraphs: WrittenParagraph[] } | { held: Omit<HeldDenial, 'key'> };

/**
 * The document with each paragraph that the person typed in merged word by word: the words that they
 * typed go in on the old text. Where they typed over the very words that the proposal changed, or
 * beside them, the merge can't tell theirs apart, so it gives the paragraph that they typed in. It
 * does so too where the old text refuses their words.
 */
async function mergedSlots(
  open: OpenProject,
  id: string,
  around: (middle: WrittenParagraph[]) => WrittenParagraph[],
  { kept, slots }: ReturnType<typeof keptParagraphs>,
): Promise<Merged> {
  if (slots.length === 0) {
    return { paragraphs: around(kept) };
  }
  const each = (side: 'made' | 'typed') =>
    open.proposals.textWith(
      open,
      id,
      around(slots.reduce((all, slot) => all.with(slot.at, slot[side]), kept)),
    );
  const ours: DocumentText = await each('typed');
  const made = await each('made');
  const old = await open.proposals.textWith(open, id, around(kept));
  const { document, conflicts, refused } = await mergeDocument(open.project, made, ours, old);
  if (refused !== undefined || conflicts.length > 0) {
    const typedIn = slots.find((slot) => wordsOf(slot.typed) !== wordsOf(slot.made))!;
    return { held: { words: wordsOf(typedIn.typed), reason: 'touching' } };
  }
  return { paragraphs: open.proposals.paragraphsOf(open.project, document) };
}

/** Where a change's paragraphs are in the project's text, from `from` to `to`, and as the editor shows them. */
interface Region {
  from: number;
  to: number;
  typed: WrittenParagraph[];
}

/**
 * Where a change that shows is in the project's text: the lines that it covers in the comparison,
 * the person's own paragraphs beside it among them.
 */
function shownRegion({ lines, proposed: shown }: ShownText, covered: ChangeLines): Region {
  const inside = lines.slice(covered.from, covered.to);
  const from = oursIn(lines.slice(0, covered.from));
  return { from, to: from + oursIn(inside), typed: nowOf(inside, shown) };
}

/**
 * Where a change that shows no more is in the project's text: the paragraphs that the person made of
 * those that it changes, which hold all of its words. None where no paragraph of the project's is of
 * it: one that it adds has none, and the person may have deleted those that it changes.
 */
function ownRegion(ours: WrittenParagraph[], change: OwnChange): Region | undefined {
  if (change.ours.size === 0) {
    return undefined;
  }
  const places = [...change.ours.keys()];
  const from = Math.min(...places);
  const to = Math.max(...places) + 1;
  return { from, to, typed: ours.slice(from, to) };
}

/**
 * The document of a change that the person typed in, once Deny takes the change out as chosen, by its
 * ID. None where the proposal no longer makes the change. Where Deny can't find the change in the
 * document, or Keep only current edits can't merge their words on the old text, it gives why.
 */
async function deniedText(
  open: OpenProject,
  name: string,
  key: string,
  choice: TypedDenial,
  blobs: [string, Uint8Array][],
) {
  const merge = readable(open, await proposed(open, name, new Map(blobs)));
  const part = merge.own.find(
    ({ part: of, changes }) => of === 'content' && changes.some((each) => each.key === key),
  );
  if (!part) {
    return undefined;
  }
  const change = part.changes.find((each) => each.key === key)!;
  const ours = await writtenOf(open, part.item);
  // The person typed the change over, so the document has a text over the proposal.
  const document = (await summaryOf(open, name, merge)).texts.get(part.item)!;
  const covered = document.changes.find((each) => each.key === key)?.lines;
  const region = covered ? shownRegion(document, covered) : ownRegion(ours, change);
  if (!region) {
    return { id: part.item, held: { words: change.text, reason: 'missing' as const } };
  }
  const { from, to, typed } = region;
  const around = (middle: WrittenParagraph[]) => [
    ...ours.slice(0, from),
    ...middle,
    ...ours.slice(to),
  ];
  const base = open.proposals.paragraphsOf(open.project, part.texts.base);
  if (choice === 'remove') {
    return { id: part.item, paragraphs: around(wasOf(change.lines, base)) };
  }
  const theirs = open.proposals.paragraphsOf(open.project, part.texts.theirs);
  const kept = keptParagraphs(change.lines, { base, theirs }, typed);
  return { id: part.item, ...(await mergedSlots(open, part.item, around, kept)) };
}

/** What a Deny of changes typed in did: the documents that it saved, and the changes it left. */
export interface TypedDenied {
  /** The IDs of the documents that Deny saved. */
  saved: string[];
  /** The changes that wait for the person. */
  undecided: HeldDenial[];
}

/**
 * Denies some changes of a proposal. Each one that the person typed in comes out of the project as
 * chosen, and stays denied, no longer typed over, so the proposal's text of it shows again. One that
 * Deny can't find in the document, or whose typed words Keep only current edits can't merge on the
 * old text, saves nothing, and stays undecided and typed over. It gives the documents that it saved,
 * and the changes that it left.
 */
export async function denyTyped(
  open: OpenProject,
  name: string,
  keys: string[],
  choice: TypedDenial,
  blobs: [string, Uint8Array][] = [],
): Promise<TypedDenied> {
  const typed = await typedOf(open, name, keys);
  const saved = new Set<string>();
  const undecided: HeldDenial[] = [];
  for (const key of typed) {
    const denied = await deniedText(open, name, key, choice, blobs);
    if (denied && 'held' in denied) {
      undecided.push({ key, ...denied.held });
    } else if (denied) {
      await open.proposals.saveParagraphs(open, denied.id, denied.paragraphs);
      saved.add(denied.id);
    }
  }
  const marks = await keptMarks(open, name);
  const left = new Set(undecided.map(({ key }) => key));
  for (const key of keys.filter((each) => !left.has(each))) {
    marks[key] = { mark: 'denied' };
  }
  await writeMarks(open, name, marks);
  return { saved: [...saved], undecided };
}
