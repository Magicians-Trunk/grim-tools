/**
 * Proposed changes: git patches of the project kept in its `.grimspec`'s `proposals/`, each with the
 * person's marks on its changes beside it. The open project makes a patch three ways: on its base, the
 * files that it starts from, and merged over the project as it stands. So the person's own edits
 * since stay as they left them. What shows is the project as it stands against that merge. Apply
 * makes, drops or keeps for later each change, as the person marks it.
 */
import { applyProjectEdits } from 'scriv-tools';
import type { WrittenParagraph } from 'scriv-tools';
import { changesOf, documentChanges, editsTaken, itemsOf } from './proposal-changes.ts';
import type { Marked } from './proposal-changes.ts';
import { mergeRead, proposed, readable, readOfMerge } from './proposal-merge.ts';
import { decisions, remaining } from './proposal-moves.ts';
import {
  forgetFirstRead,
  keepBase,
  keepFirstRead,
  keptMarks,
  nameOf,
  needsOf,
  outsideOf,
  patchOf,
  placeOf,
  plainReason,
  writeMarks,
} from './proposal-reading.ts';
import { documentOf } from './proposal-own.ts';
import { heldAlready } from './proposal-held.ts';
import { changesLeft } from './proposal-parts.ts';
import { filesChangedBy, leftPatch, typedFiles } from './proposal-left.ts';
import { checkedProposal } from './proposal-check.ts';
import type { ProposalCheck } from './proposal-check.ts';
import { isOfText } from './proposal-typed.ts';
import type { ShownText } from './proposal-typed.ts';
import { summaryOf, writtenOf } from './proposal-view.ts';
import type {
  AppliedPart,
  NamedProposal,
  ProposalListing,
  ProposalSummary,
} from './proposal-view.ts';
import type { Merged, OpenProject } from './open-project.ts';
import { namesIn } from '../grimspec/file-steps.ts';
import { PROPOSAL_EXTENSION } from '../grimspec/grimspec-format.ts';
import { inWindow, PROPOSALS } from '../grimspec/kept-files.ts';
import { PatchError } from './patch-types.ts';
import { writePatch } from './patch-write.ts';

/** How many changes each proposal makes, and what it breaks, while its merge would be the same. */
const counts = mergeRead(async (open, _name, merge) => (await changesOf(open, merge)).length);
const checks = mergeRead((open, _name, { merged, edits }) => checkedProposal(open, merged, edits));

/** How many changes a proposal makes, from the files git gives where the project no longer holds its base. */
export async function countProposal(
  open: OpenProject,
  name: string,
  blobs: [string, Uint8Array][] = [],
): Promise<number> {
  return readOfMerge(open, counts, name, new Map(blobs));
}

/**
 * Whether the project has every change of a proposal already, from the files git gives where the project
 * no longer holds its base. Apply Decided takes out such a proposal.
 */
export async function isAlreadyHeld(
  open: OpenProject,
  name: string,
  blobs: [string, Uint8Array][] = [],
): Promise<boolean> {
  return heldAlready(open, name, new Map(blobs));
}

/** How many changes a proposal makes, where the project holds its base. */
async function countOf(
  open: OpenProject,
  name: string,
  needs: string[],
): Promise<{ count?: number }> {
  if (needs.length > 0) {
    return {};
  }
  try {
    return { count: await countProposal(open, name) };
  } catch (failed) {
    if (failed instanceof PatchError && failed.trouble.kind !== 'damaged') {
      return {};
    }
    throw failed;
  }
}

/** The proposals in the project, by name. */
export async function listProposals(open: OpenProject): Promise<ProposalListing[]> {
  const folder = inWindow(open.project.dir, PROPOSALS);
  const names = (await namesIn(open.files.promises, folder))
    .filter((file) => file.endsWith(PROPOSAL_EXTENSION))
    .map(nameOf)
    .toSorted();
  const listed: ProposalListing[] = [];
  for (const name of names) {
    listed.push(await listingOf(open, name));
  }
  return listed;
}

/** One proposal in the project, as the list shows it. */
async function listingOf(open: OpenProject, name: string): Promise<ProposalListing> {
  try {
    const patch = await patchOf(open, name);
    if (patch.files.length === 0) {
      throw new PatchError(`${name} changes no file.`);
    }
    outsideOf(open, patch);
    const needs = await needsOf(open, patch);
    if (needs.length === 0) {
      await keepFirstRead(open, name, patch);
    }
    const dated = patch.date === undefined ? Number.NaN : Date.parse(patch.date);
    return {
      name,
      subject: patch.subject ?? name,
      needs,
      ...(Number.isNaN(dated) ? {} : { dated }),
      ...(await countOf(open, name, needs)),
    };
  } catch (failed) {
    if (!(failed instanceof PatchError)) {
      throw failed;
    }
    return { name, subject: name, reason: await plainReason(open, failed), needs: [] };
  }
}

/**
 * Takes the files of proposals written or removed on disk, by their paths inside the project, as
 * they are there. They are no change of the window's to save.
 */
export function takeProposals(
  open: OpenProject,
  written: [string, Uint8Array][],
  removed: string[],
): void {
  const { project, files } = open;
  for (const [file, bytes] of written) {
    files.takeIn(inWindow(project.dir, file), bytes);
  }
  for (const file of removed) {
    files.takeIn(inWindow(project.dir, file), undefined);
  }
  for (const file of [...written.map(([each]) => each), ...removed]) {
    if (file.endsWith(PROPOSAL_EXTENSION)) {
      forgetFirstRead(open, nameOf(file.split('/').at(-1)!));
    }
  }
}

/** A proposal over the project, and the version that it makes, both of one state. */
export interface ProposalOver {
  /** The project as the proposal would leave it, for reading only. */
  merged: Merged;
  /** Each change to mark, the marks so far, and the items that the proposal adds. */
  summary: ProposalSummary;
  /** The text of each document that the person typed over the proposal in, by its item. */
  texts: ReadonlyMap<string, ShownText>;
}

/**
 * What a proposal makes of the project as it stands: each change to mark, the marks so far, and the
 * items that it adds. Where the person typed over it, it has their text alone.
 */
export async function proposalOver(
  open: OpenProject,
  name: string,
  blobs: [string, Uint8Array][] = [],
): Promise<ProposalOver> {
  const merge = await proposed(open, name, new Map(blobs));
  return { merged: merge.merged, ...(await summaryOf(open, name, readable(open, merge))) };
}

/** A document as the project has it, with its text over a proposal. */
export interface TextOver extends ShownText {
  /** The document's paragraphs as the project has them. */
  ours: WrittenParagraph[];
}

/**
 * A document as the project has it, and as the proposal would make it, with the proposal's changes to
 * it. A paragraph that the person typed in is as they left it.
 *
 * @param over - What the proposal makes of the project, as {@link proposalOver} gives it.
 */
export async function textOver(
  open: OpenProject,
  id: string,
  { merged, summary, texts }: ProposalOver,
): Promise<TextOver> {
  const ours = await writtenOf(open, id);
  const typed = texts.get(id);
  if (typed) {
    return { ours, ...typed };
  }
  const { lines } = await documentChanges(open, merged, id, 'content');
  return {
    ours,
    proposed: await writtenOf({ ...open, ...merged }, id),
    lines,
    changes: summary.changes.filter((each) => each.section === id && isOfText(each)),
  };
}

/**
 * What a proposal breaks, in plain words, each once: the project as it would leave it does not
 * compile as it does now, a link or a bookmark goes to nothing, or the text it changes loses a
 * placeholder. No problem when it breaks nothing. Where the compile group is the current selection,
 * it compares no compile, and says why.
 */
export async function checkProposal(
  open: OpenProject,
  name: string,
  blobs: [string, Uint8Array][] = [],
): Promise<ProposalCheck> {
  return readOfMerge(open, checks, name, new Map(blobs));
}

/** What `applyDecided` did. */
export interface Decided {
  /** The IDs of the items whose documents changed. */
  made: string[];
  /** Whether any of the proposals still has a change to decide. */
  left: boolean;
  /** The subject of each proposal that it applied or took out. */
  subjects: string[];
  /** How much of each proposal with a change made or denied it decided. */
  parts: AppliedPart[];
  /** Each proposal that it took out because the project had its changes. */
  already: NamedProposal[];
  /** The files of the project that it changed, by their paths in the `.scriv`, for its commit. */
  files: string[];
}

/** Whether a change is to one of these items. */
const isOf = ({ edits }: Marked, items: ReadonlySet<string | undefined>) =>
  edits.some((edit) => items.has(itemsOf(edit)[0]));

/**
 * One proposal decided: what it made, its subject, and the files it changed, or nothing where the
 * person marked none of it.
 */
async function applyOne(open: OpenProject, name: string, blobs: ReadonlyMap<string, Uint8Array>) {
  const merge = await proposed(open, name, blobs);
  const { patch, base, edits, own } = merge;
  const marks = await keptMarks(open, name);
  const changes = await changesOf(open, merge);
  const showing = new Set(changes.map(({ key }) => key));
  // A change typed over, or settled with another proposal's change to the same paragraph, shows no more
  // once the project holds the paragraph as the person left it. With a mark, it is decided, and leaves
  // the patch.
  const settled = Object.entries(marks).flatMap(([key, { mark, typed: over, shared }]) => {
    const item = shared ?? (over && documentOf(own, key));
    return item !== undefined && mark && !showing.has(key) ? [{ item, mark }] : [];
  });
  if (settled.length === 0 && !changes.some(({ key }) => marks[key]?.mark !== undefined)) {
    return undefined;
  }
  const decided = decisions(changes, (key) => marks[key]?.mark);
  const markOf = (key: string) => decided.get(key);
  // Of a change typed over, only the paragraphs that the person left alone are still to make.
  const toMake = changesLeft(changes, marks);
  const approved = editsTaken(edits, toMake, (key) => markOf(key) === 'approved');
  const waits = remaining(changes, decided);
  const unmarked = editsTaken(edits, changes, (key) => waits.has(key));
  const still = changes.filter(({ key }) => waits.has(key));
  const toApprove = toMake.filter(({ key }) => markOf(key) === 'approved');
  const withDecided = (items: ReadonlySet<string>) =>
    editsTaken(edits, [...still, ...toApprove.filter((each) => isOf(each, items))], () => true);
  const smaller =
    unmarked.length > 0 ? await leftPatch(open, patch, base, unmarked, withDecided) : undefined;
  const decidedTyped = changes.filter(({ key }) => marks[key]?.typed && markOf(key));
  const typed = new Set([
    ...decidedTyped.map(({ section }) => section),
    ...settled.map(({ item }) => item),
  ]);
  // A change typed over and left undecided is still the person's to decide in what remains.
  const waiting = Object.fromEntries(
    changes.flatMap(({ key }) =>
      (marks[key]?.typed || marks[key]?.mark) && !markOf(key) ? [[key, marks[key]]] : [],
    ),
  );
  const { project, documents } = open;
  const trial = { ...project, binder: structuredClone(project.binder) };
  const made = await applyProjectEdits({ project: trial, documents }, approved);
  const at = placeOf(open, name, PROPOSAL_EXTENSION);
  const { files } = await filesChangedBy(open, async () => {
    await open.proposals.save(open, trial, made);
    if (smaller) {
      await open.proposals.writeFile(open.files.promises, at, writePatch(smaller));
    } else {
      await open.proposals.removeFile(open.files.promises, at);
    }
    await writeMarks(open, name, waiting);
  });
  if (smaller) {
    keepBase(open, name, base);
  } else {
    forgetFirstRead(open, name);
  }
  const subject = patch.subject ?? name;
  const given = [...changes.map(({ key }) => markOf(key)), ...settled.map(({ mark }) => mark)];
  return {
    made: [...made.documents!.keys()],
    left: smaller !== undefined,
    subject,
    part: {
      name,
      subject,
      approved: given.filter((mark) => mark === 'approved').length,
      denied: given.filter((mark) => mark === 'denied').length,
      changes: given.length,
      left: smaller !== undefined,
    },
    files: [...files, ...typedFiles(open, patch, typed)],
  };
}

/** Whether the project has a proposal already. It has not one that can't be read, which stays in the list. */
async function isHeld(open: OpenProject, name: string, blobs: ReadonlyMap<string, Uint8Array>) {
  try {
    return await heldAlready(open, name, blobs);
  } catch (failed) {
    if (failed instanceof PatchError) {
      return false;
    }
    throw failed;
  }
}

/** Whether the person marked a change of a proposal. */
const isMarked = async (open: OpenProject, name: string) =>
  Object.values(await keptMarks(open, name)).some(({ mark }) => mark !== undefined);

/**
 * Reads each of these proposals once, before any applies. So a marked one that no longer fits stops Apply
 * before it writes. It gives the marked ones, and those that the project has already.
 */
async function readBefore(
  open: OpenProject,
  names: string[],
  blobs: ReadonlyMap<string, Uint8Array>,
) {
  const marked = new Set<string>();
  const held = new Set<string>();
  for (const name of names) {
    if (await isMarked(open, name)) {
      // The first to apply reads in full, so its merge is the one the open project keeps for its apply.
      if (marked.size === 0) {
        await proposed(open, name, blobs);
      }
      marked.add(name);
      if ((await readOfMerge(open, counts, name, blobs, [])) > 0) {
        continue;
      }
    }
    if (await isHeld(open, name, blobs)) {
      held.add(name);
    }
  }
  return { marked, held };
}

/** Takes a proposal that the project has already out of it, with its marks, and changes nothing else. */
async function takeOut(open: OpenProject, name: string) {
  const { subject = name } = await patchOf(open, name);
  const { files } = await filesChangedBy(open, async () => {
    await open.proposals.removeFile(open.files.promises, placeOf(open, name, PROPOSAL_EXTENSION));
    await writeMarks(open, name, {});
  });
  forgetFirstRead(open, name);
  return { made: [], left: false, subject, files };
}

/**
 * Makes the approved changes of each named proposal and drops the denied ones, in one save, one
 * proposal after another. So it makes each one once, over those before it. The unmarked changes of a
 * marked one stay as a smaller patch under the same name, on the files that the proposal starts from.
 * The patch and its marks go once nothing remains. Then it takes out each proposal that the project had
 * already as the call came, and leaves any other with nothing marked as it is.
 */
export async function applyDecided(
  open: OpenProject,
  names: string[],
  blobs: [string, Uint8Array][] = [],
): Promise<Decided> {
  const given = new Map(blobs);
  const { marked, held } = await readBefore(open, names, given);
  const done = new Map<string, Pick<Decided, 'made' | 'left' | 'files'> & { subject: string }>();
  const parts: AppliedPart[] = [];
  for (const name of marked) {
    const one = await applyOne(open, name, given);
    if (one) {
      done.set(name, one);
      parts.push(one.part);
    }
  }
  const already: NamedProposal[] = [];
  for (const name of held) {
    if (!done.has(name)) {
      const out = await takeOut(open, name);
      done.set(name, out);
      already.push({ name, subject: out.subject });
    }
  }
  const each = [...done.values()];
  return {
    made: [...new Set(each.flatMap(({ made }) => made))],
    left: each.some(({ left }) => left),
    subjects: names.flatMap((name) => done.get(name)?.subject ?? []),
    parts,
    already,
    files: [...new Set(each.flatMap(({ files }) => files))].toSorted(),
  };
}
