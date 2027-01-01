/** The person's marks on a proposal's changes, kept beside its patch. */
import { PROPOSAL_EXTENSION } from '../grimspec/grimspec-format.ts';
import { keptMarks, placeOf, writeMarks } from './proposal-reading.ts';
import type { KeptMark, Mark } from './proposal-reading.ts';
import type { OpenProject } from './open-project.ts';

/**
 * Marks some of a proposal's changes, or takes their marks away, in one step, and keeps the marks
 * beside the patch. A change typed over stays so.
 */
export async function markProposal(
  open: OpenProject,
  name: string,
  keys: string[],
  mark: Mark | undefined,
): Promise<void> {
  const marks = await keptMarks(open, name);
  for (const key of keys) {
    const { typed } = marks[key] ?? {};
    const kept: KeptMark = { ...(mark ? { mark } : {}), ...(typed ? { typed } : {}) };
    if (kept.mark || kept.typed) {
      marks[key] = kept;
    } else {
      delete marks[key];
    }
  }
  await writeMarks(open, name, marks);
}

/**
 * What typing over a proposal made of the mark of one change, for Undo to take back: the mark as it
 * is now, and the one to go to, each none where the change has no mark.
 */
export interface TypedStep {
  /** The name of the proposal. */
  proposal: string;
  /** The key of the change, which each call on the proposal takes. */
  key: string;
  /** The mark after the typing. */
  is: KeptMark | undefined;
  /** The mark that Undo gives back. */
  to: KeptMark | undefined;
}

/** What the person typed over of a change: all of it, or some of its paragraphs. */
type Typed = KeptMark['typed'];

/** Whether two marks say the same. */
const sameMark = (one: KeptMark = {}, other: KeptMark = {}) =>
  one.mark === other.mark &&
  String(one.typed) === String(other.typed) &&
  one.shared === other.shared;

/** What is typed over with more places of a change, in order. Without any given, all of it. */
export function typedWith(typed: Typed, places: number[] | undefined): Typed {
  if (typed === true || !places) {
    return true;
  }
  const all = [...new Set([...(typed ?? []), ...places])].toSorted((a, b) => a - b);
  return all.length > 0 ? all : undefined;
}

/** What is typed over once a step goes from one to another: only the places that it changes. */
function typedStepped(now: Typed, { is, to }: TypedStep): Typed {
  if (!Array.isArray(now) || !Array.isArray(is?.typed) || to?.typed === true) {
    return to?.typed;
  }
  const [was, next] = [new Set(is.typed), new Set(to?.typed)];
  const left = now.filter((place) => !was.has(place) || next.has(place));
  return typedWith(
    left,
    [...next].filter((place) => !was.has(place)),
  );
}

/** The steps that change a mark. */
export const changing = (steps: TypedStep[]) => steps.filter(({ is, to }) => !sameMark(is, to));

/**
 * The mark that a step goes to. Where the person marked the change by hand since, their decision
 * stays, and only whether they typed over it steps.
 */
function steppedMark(now: KeptMark | undefined, step: TypedStep): KeptMark | undefined {
  const { is, to } = step;
  if (sameMark(now, is)) {
    return to;
  }
  const mark = now?.mark;
  const typed = typedStepped(now?.typed, step);
  if (!mark) {
    return typed && { typed };
  }
  return typed
    ? { mark, typed, ...(to?.shared === undefined ? {} : { shared: to.shared }) }
    : { mark };
}

/**
 * Steps the marks of changes typed over, as Undo takes the typing back or Redo gives it again, and
 * gives the steps that go back. It reads every mark before it writes one, so a read that fails
 * changes none. A proposal that is gone has no mark to step.
 */
export async function stepTyped(open: OpenProject, steps: TypedStep[]): Promise<TypedStep[]> {
  const marked = new Map<string, Record<string, KeptMark>>();
  const back: TypedStep[] = [];
  const there = open.files.stamps();
  for (const step of steps.filter(({ proposal }) =>
    there.has(placeOf(open, proposal, PROPOSAL_EXTENSION)),
  )) {
    const { proposal, key } = step;
    const marks = marked.get(proposal) ?? (await keptMarks(open, proposal));
    marked.set(proposal, marks);
    const now = marks[key];
    const to = steppedMark(now, step);
    if (to) {
      marks[key] = to;
    } else {
      delete marks[key];
    }
    back.push({ proposal, key, is: to, to: now });
  }
  for (const [proposal, marks] of marked) {
    await writeMarks(open, proposal, marks);
  }
  return back;
}

/**
 * Keeps the changes the person typed over in Edit mode as typed over, which the project holds as
 * they left them, so that Apply Decided never makes them again. With `approve`, it approves each
 * one too, as the setting to approve a change when the person edits it says. Otherwise its
 * decision stays as it is. `places` gives the paragraphs typed over of each change that has more than
 * one: the others stay the proposal's. `tied` gives the changes that go in only with those, which it
 * approves alone. It gives the steps that take back what it did.
 */
export async function markTyped(
  open: OpenProject,
  name: string,
  keys: string[],
  approve: boolean,
  places: Record<string, number[]> = {},
  tied: string[] = [],
): Promise<TypedStep[]> {
  const marks = await keptMarks(open, name);
  const now = (key: string): KeptMark | undefined => {
    const typed = typedWith(marks[key]?.typed, places[key]);
    // Typing in a paragraph of the person's own, beside those of the change, is over none of them.
    return typed
      ? { ...marks[key], ...(approve ? { mark: 'approved' as const } : {}), typed }
      : marks[key];
  };
  const steps = changing([
    ...keys.map((key) => ({ proposal: name, key, is: now(key), to: marks[key] })),
    ...tied.map((key) => ({
      proposal: name,
      key,
      is: { ...marks[key], mark: 'approved' as const },
      to: marks[key],
    })),
  ]);
  if (steps.length === 0) {
    return [];
  }
  for (const { key, is } of steps) {
    marks[key] = is!;
  }
  await writeMarks(open, name, marks);
  return steps;
}
