/**
 * Two proposals that change the same paragraph. The change row of the proposal chosen
 * shows each proposal's version of the paragraph, and the person uses one, or edits the paragraph
 * in place to join them. Either way the project holds the paragraph as they left it, and each
 * proposal's change to it is settled: decided, and typed over, so Apply Decided makes neither
 * again, and takes both out of their patches.
 */
import { applyProjectEdits, plainText } from 'scriv-tools';
import { PatchError } from './patch-types.ts';
import type { DocumentLine, ProjectVersion, WrittenParagraph } from 'scriv-tools';
import { changesOf, documentChanges, editsTaken } from './proposal-changes.ts';
import type { Marked } from './proposal-changes.ts';
import { keptMarks, writeMarks } from './proposal-reading.ts';
import type { KeptMark, Mark } from './proposal-reading.ts';
import { changing, typedWith } from './proposal-marks.ts';
import type { TypedStep } from './proposal-marks.ts';
import { mergeRead, proposed, readable, readOfMerge } from './proposal-merge.ts';
import type { ReadMerge } from './proposal-merge.ts';
import type { OpenProject } from './open-project.ts';

/** One proposal's version of a paragraph that another proposal changes too. */
export interface SharedVersion {
  /** The name of the proposal. */
  proposal: string;
  /** The proposal's subject, or its name where it has none. */
  subject: string;
  /** Its change's key, in its own proposal. */
  key: string;
  /** The text its change makes of the paragraph, empty where it leaves no words there. */
  text: string;
  /** The other changes of its proposal that go in only with it, by their keys. */
  together?: string[];
}

/** A change of a proposal to the project's text, with the stretch of the project's paragraphs it covers. */
interface Covering {
  version: SharedVersion;
  item: string;
  from: number;
  to: number;
}

/** How many of a comparison's lines, before a place, hold one of the project's paragraphs. */
function oursBefore(lines: DocumentLine[], at: number) {
  return lines.slice(0, at).filter((line) => 'was' in line).length;
}

/** A change to the project's text, with the paragraphs it covers. None for any other change. */
async function covering(
  open: OpenProject,
  merged: ProjectVersion,
  { proposal, subject }: Pick<SharedVersion, 'proposal' | 'subject'>,
  change: Marked,
): Promise<Covering[]> {
  if (change.lines?.part !== 'content' || change.added) {
    return [];
  }
  const { from, to } = change.lines;
  const { lines } = await documentChanges(open, merged, change.section, 'content');
  const made = lines
    .slice(from, to)
    .flatMap((line) => ('now' in line ? [plainText(line.now.text)] : []));
  return [
    {
      version: {
        proposal,
        subject,
        key: change.key,
        text: made.join('\n'),
        ...(change.together ? { together: change.together } : {}),
      },
      item: change.section,
      from: oursBefore(lines, from),
      to: oursBefore(lines, to),
    },
  ];
}

/** The changes a proposal's merge makes to the project's text, each with the paragraphs it covers. */
async function coveringsOf(open: OpenProject, name: string, merge: ReadMerge) {
  const shown = { proposal: name, subject: merge.patch.subject ?? name };
  const covered: Covering[] = [];
  for (const change of await changesOf(open, merge)) {
    covered.push(...(await covering(open, merge.merged, shown, change)));
  }
  return covered;
}

/** The changes each proposal makes to the text, while its merge would be the same. */
const coverings = mergeRead(coveringsOf);

/**
 * The changes another proposal makes to the text, which the open project keeps in place of its merge,
 * or none for a proposal that can't be read.
 */
async function readableCoverings(
  open: OpenProject,
  name: string,
  blobs: ReadonlyMap<string, Uint8Array>,
) {
  try {
    return await readOfMerge(open, coverings, name, blobs);
  } catch (failed) {
    if (failed instanceof PatchError) {
      return [];
    }
    throw failed;
  }
}

/**
 * Whether two changes cover the same paragraphs of one document: they share one, or both put
 * paragraphs in at the same place.
 */
function overlap(one: Covering, other: Covering) {
  return (
    one.item === other.item &&
    ((one.from < other.to && other.from < one.to) ||
      (one.from === one.to && other.from === other.to && one.from === other.from))
  );
}

/** A change's versions where others change its paragraphs too, its own first. None otherwise. */
function versionsOf(own: Covering, theirs: Covering[]): [string, SharedVersion[]][] {
  const versions = theirs.filter((other) => overlap(own, other)).map(({ version }) => version);
  return versions.length === 0 ? [] : [[own.version.key, [own.version, ...versions]]];
}

/**
 * Each change of a proposal to a paragraph that one of the others changes too, by its key: its
 * own version first, then each other's. A proposal that can't be read shares nothing.
 */
export async function sharedVersions(
  open: OpenProject,
  name: string,
  others: string[],
  blobs: [string, Uint8Array][] = [],
): Promise<Record<string, SharedVersion[]>> {
  const given = new Map(blobs);
  const theirs: Awaited<ReturnType<typeof readableCoverings>> = [];
  for (const other of others) {
    theirs.push(...(await readableCoverings(open, other, given)));
  }
  const made = readable(open, await proposed(open, name, given));
  const own = await coveringsOf(open, name, made);
  return Object.fromEntries(own.flatMap((each) => versionsOf(each, theirs)));
}

/**
 * A document's text as the project has it with one change of a proposal made, and no other: the
 * text that using that proposal's version of a paragraph saves.
 */
export async function versionText(
  open: OpenProject,
  name: string,
  key: string,
  id: string,
  blobs: [string, Uint8Array][] = [],
): Promise<WrittenParagraph[]> {
  const merge = await proposed(open, name, new Map(blobs));
  const changes = await changesOf(open, merge);
  const { project, documents } = open;
  const trial = { ...project, binder: structuredClone(project.binder) };
  const made = await applyProjectEdits(
    { project: trial, documents },
    editsTaken(merge.edits, changes, (k) => k === key),
  );
  const changed = made.documents!.get(id)?.content;
  return open.proposals.paragraphsOf(trial, changed ?? (await documents.promises.text(id)));
}

/** A change of a proposal to a paragraph another proposal changes too, and how it is settled. */
export interface Settled {
  /** The name of the proposal. */
  proposal: string;
  /** The key of the change, which each call on the proposal takes. */
  key: string;
  /** The mark that settles the change. */
  mark: Mark;
  /** The document the paragraph is in. None for a change that only goes in with one to a paragraph. */
  item?: string;
  /** The paragraphs of the change that the person typed over, where it has others too. */
  places?: number[];
}

/**
 * Settles the changes of several proposals to one paragraph, which the project now holds as the
 * person left it: each is decided as given, typed over and shared, so Apply Decided makes none of
 * them again, and takes each out of its patch. A change that goes in only with one of those has the
 * same mark, and is still to make. It gives the steps that take the marks back.
 */
export async function settleShared(open: OpenProject, settled: Settled[]): Promise<TypedStep[]> {
  const { marked, steps } = await settledMarks(open, settled);
  await writeSettled(open, marked);
  return steps;
}

/**
 * The marks of each proposal that the changes settled are of, with those changes settled. It writes
 * nothing, so a read that fails settles none of them. With them come the steps that take them back.
 */
async function settledMarks(open: OpenProject, settled: Settled[]) {
  const marked = new Map<string, Record<string, KeptMark>>();
  const steps: TypedStep[] = [];
  for (const { proposal, key, mark, item, places } of settled) {
    const marks = marked.get(proposal) ?? (await keptMarks(open, proposal));
    const typed = typedWith(marks[key]?.typed, places) ?? true;
    const is: KeptMark =
      item === undefined ? { ...marks[key], mark } : { mark, typed, shared: item };
    steps.push({ proposal, key, is, to: marks[key] });
    marks[key] = is;
    marked.set(proposal, marks);
  }
  return { marked, steps: changing(steps) };
}

/** Keeps the marks of each proposal. */
async function writeSettled(
  open: OpenProject,
  marked: ReadonlyMap<string, Record<string, KeptMark>>,
): Promise<void> {
  for (const [proposal, marks] of marked) {
    await writeMarks(open, proposal, marks);
  }
}

/**
 * Uses one proposal's version of a paragraph others change too: saves the document with its change
 * made, and settles every proposal's change to the paragraph, in one call, so neither happens
 * without the other. It reads the marks before it saves, so a read that fails changes nothing.
 */
export async function takeVersion(
  open: OpenProject,
  used: Pick<SharedVersion, 'proposal' | 'key'>,
  id: string,
  settled: Settled[],
  blobs: [string, Uint8Array][] = [],
) {
  const text = await versionText(open, used.proposal, used.key, id, blobs);
  const { marked } = await settledMarks(open, settled);
  await open.proposals.saveParagraphs(open, id, text);
  await writeSettled(open, marked);
}
