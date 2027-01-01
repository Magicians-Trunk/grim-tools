/**
 * The text of a proposal over a document in which the person typed. A paragraph that they typed in is
 * theirs, so it shows as they left it, alone, and never with the proposal's own text of it beside
 * it. Its change stays, for the person to approve or deny.
 */
import type { DocumentLine, WrittenParagraph } from 'scriv-tools';
import type { ProposalChange } from './proposal-changes.ts';
import { mergedLines } from './proposal-own.ts';
import type { OwnChanges } from './proposal-own.ts';
import { isAsLeft, isOfMine, isTypedOver, regionOf } from './proposal-parts.ts';
import type { KeptMark } from './proposal-reading.ts';

/** A paragraph's words, without its notes. */
export const wordsOf = ({ text }: WrittenParagraph) =>
  text.flatMap((piece) => (piece.note ? [] : [piece.text])).join('');

/** A document's text over a proposal, as a person reads it. */
export interface ShownText {
  /** The document's paragraphs with the proposal's changes in them. */
  proposed: WrittenParagraph[];
  /** The comparison of the document with that text. */
  lines: DocumentLine[];
  /** The proposal's changes to its text, by their places in `lines`. */
  changes: ProposalChange[];
}

/**
 * The lines of a comparison that show, with their paragraphs, in the order given, which line each
 * was, and where each place of that order went.
 */
function linesLeft(
  ours: WrittenParagraph[],
  { proposed, lines }: Pick<ShownText, 'proposed' | 'lines'>,
  order: number[],
  isTyped: (at: number) => boolean,
) {
  const shown: Pick<ShownText, 'proposed' | 'lines'> = { proposed: [], lines: [] };
  const places: number[] = [];
  const from: number[] = [];
  for (const at of order) {
    const line = lines[at]!;
    places.push(shown.lines.length);
    const paragraph = shown.proposed.length;
    if (isTyped(at)) {
      if ('was' in line) {
        shown.proposed.push(ours[line.was.paragraph]!);
        shown.lines.push({ kind: 'same', was: line.was, now: { ...line.was, paragraph } });
      }
    } else if ('now' in line) {
      shown.proposed.push(proposed[line.now.paragraph]!);
      shown.lines.push({ ...line, now: { ...line.now, paragraph } });
    } else {
      shown.lines.push(line);
    }
    if (shown.lines.length > from.length) {
      from.push(at);
    }
  }
  return { shown, from, places: [...places, shown.lines.length] };
}

/** Which of a change's own paragraphs a line of the comparison is. */
const placeOf = ({ lines, places }: ProposalChange, at: number) => places?.[at - lines!.from];

/** Whether a change covers a line of the comparison. */
const inChange = ({ lines }: ProposalChange, at: number) => lines!.from <= at && at < lines!.to;

/**
 * The text of a proposal with each paragraph that the person typed in as they left it, and the others
 * as the proposal makes them. `marks` says what they typed over, and `own` is the proposal's own
 * changes to the document. A change that adds a paragraph goes to those that the person made
 * of it.
 */
function typedAlone(
  ours: WrittenParagraph[],
  text: ShownText,
  marks: Record<string, KeptMark>,
  own: OwnChanges[number] | undefined,
): ShownText {
  // The document is as the proposal starts from it where the person took a new paragraph out.
  const merged = mergedLines(own, text.lines);
  const { mine } = merged;
  const order = [...text.lines.keys()];
  const typed = typedKeys(marks);
  const over = text.changes.filter(({ key }) => typed.has(key));
  /** Where the lines of each change are, with the person's own beside them. */
  const regions = new Map<string, { from: number; to: number }>();
  for (const { key, lines, places } of over) {
    const typedHere = marks[key]!.typed;
    if (!places || !Array.isArray(typedHere)) {
      continue;
    }
    const region = regionOf({ lines: text.lines, places, mine }, lines!.from, typedHere);
    const to = region.from + region.order.length;
    // The person's own paragraphs between two changes stand once, with the first of them.
    if (![...regions.values()].some((each) => region.from < each.to && each.from < to)) {
      order.splice(region.from, region.order.length, ...region.order);
      regions.set(key, { from: region.from, to });
    }
  }
  const isTyped = (at: number) =>
    isAsLeft(merged, marks, at) ||
    over.some(
      (change) =>
        inChange(change, at) &&
        (!change.places ||
          isOfMine(text.lines[at], mine) ||
          isTypedOver(marks[change.key]!.typed, placeOf(change, at))),
    );
  const { shown, from: lineOf, places } = linesLeft(ours, text, order, isTyped);
  const isMine = (line: DocumentLine | undefined) =>
    line?.kind === 'same' && mine.has(line.was.paragraph);
  const changes = text.changes.map((change) => {
    const { part } = change.lines!;
    const { from: first, to: last } = regions.get(change.key) ?? change.lines!;
    let from = places[first]!;
    let to = places[last]!;
    while (typed.has(change.key) && isMine(shown.lines[from - 1])) {
      from -= 1;
    }
    while (typed.has(change.key) && isMine(shown.lines[to])) {
      to += 1;
    }
    const here = lineOf.slice(from, to).map((at) => placeOf(change, at));
    return { ...change, lines: { part, from, to }, ...(change.places ? { places: here } : {}) };
  });
  return { ...shown, changes };
}

/** Whether a change is to a document's text. */
export const isOfText = ({ lines }: ProposalChange) => lines?.part === 'content';

/** The changes that the person typed over, by their keys. */
export const typedKeys = (marks: Record<string, KeptMark>): ReadonlySet<string> =>
  new Set(Object.keys(marks).filter((key) => marks[key]!.typed));

/**
 * The text of each document in which the person typed over a proposal, with each paragraph that they
 * typed in as they left it, by the document's ID. `read` gives a document's text on both sides, with
 * the lines of their comparison.
 */
export async function typedTexts(
  changes: ProposalChange[],
  marks: Record<string, KeptMark>,
  own: OwnChanges,
  read: (
    id: string,
  ) => Promise<Pick<ShownText, 'proposed' | 'lines'> & { ours: WrittenParagraph[] }>,
): Promise<Map<string, ShownText>> {
  const typed = typedKeys(marks);
  const texts = new Map<string, ShownText>();
  const showing = changes.filter((change) => isOfText(change) && typed.has(change.key));
  // A change typed over that shows no more can still have left words of it in the merge.
  const typedIn = own.filter(
    ({ part, changes: made }) => part === 'content' && made.some(({ key }) => typed.has(key)),
  );
  for (const item of new Set([
    ...showing.map(({ section }) => section),
    ...typedIn.map((each) => each.item),
  ])) {
    const here = changes.filter((change) => change.section === item && isOfText(change));
    const { ours, ...text } = await read(item);
    const ownHere = own.find((each) => each.item === item && each.part === 'content');
    texts.set(item, typedAlone(ours, { ...text, changes: here }, marks, ownHere));
  }
  return texts;
}
