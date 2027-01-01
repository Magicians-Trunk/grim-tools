/**
 * The record of a save under way, which brings the edits back after a crash: the project, what the
 * save writes and removes, and each of those files as it was before. A `.grimspec` keeps the record of
 * its project at its top, on one computer, so the `.gitignore` there lists it (see: `ignoreOwnFiles`).
 * The app keeps the record of a `.scriv` on its own with its own data, in the same form.
 */
import { base64Bytes, base64Of } from 'scriv-tools';
import type { FoundAs } from 'scriv-tools';
import { featureText } from './grimspec-format.ts';
import { JOURNAL_FILE, journalAside } from './kept-files.ts';
import type { ListPaths } from './track-scriv.ts';

/**
 * What a record knows a file by: its hash, or its size and time with when the app looked. Nothing for
 * a file that was not there.
 */
export type RecordedAs =
  | string
  | (FoundAs & {
      /** When the app looked, in milliseconds since 1970. */
      lookedAt: number;
    })
  | undefined;

/** A save under way, each file by its path inside the project. */
export interface SaveUnderWay {
  /** Each file that the save changes, as it was before. */
  before: [string, RecordedAs][];
  /** Each file that the save writes, with its bytes. */
  written: [string, Uint8Array][];
  /** Each file that the save removes. */
  removed: string[];
}

/** A save as its record holds it: each file's bytes in Base64. */
interface Kept {
  project: string;
  before: [string, NonNullable<RecordedAs> | null][];
  written: [string, string][];
  removed: string[];
}

/** The paths that a record's place is made by: node's on the desktop. */
export type RecordPaths = Pick<ListPaths, 'join'>;

/**
 * Where a `.grimspec` keeps the record of its project.
 *
 * @param grimspec - The `.grimspec`.
 * @param paths - The path calls of its system.
 */
export const journalFile = (grimspec: string, paths: RecordPaths) =>
  paths.join(grimspec, JOURNAL_FILE);

/**
 * Where a record that the app can't read goes, beside where it was.
 *
 * @param grimspec - The `.grimspec`.
 * @param when - When the app sets it aside, in milliseconds since 1970.
 * @param paths - The path calls of its system.
 */
export const asideFile = (grimspec: string, when: number, paths: RecordPaths) =>
  paths.join(grimspec, journalAside(when));

const isText = (held: unknown) => typeof held === 'string';

/** Whether something is what a record knows a file by: nothing, its hash, or its size and time. */
const isRecordedAs = (held: unknown) =>
  held === null ||
  isText(held) ||
  ['size', 'mtimeMs', 'lookedAt'].every((fact) => Number.isFinite(Reflect.get(Object(held), fact)));

/** Whether something is a list of pairs, each a path and what `second` takes. */
const isPairs = (held: unknown, second: (value: unknown) => boolean) =>
  Array.isArray(held) &&
  held.every(
    (pair: unknown) =>
      Array.isArray(pair) && pair.length === 2 && isText(pair[0]) && second(pair[1]),
  );

/** Whether what a record holds is as `journalText` writes it. */
function isKept(held: unknown): held is Kept {
  const removed: unknown = Reflect.get(Object(held), 'removed');
  return (
    isText(Reflect.get(Object(held), 'project')) &&
    isPairs(Reflect.get(Object(held), 'before'), isRecordedAs) &&
    isPairs(Reflect.get(Object(held), 'written'), isText) &&
    Array.isArray(removed) &&
    removed.every(isText)
  );
}

/**
 * The text of the record of a save.
 *
 * @param project - The project's path.
 * @param save - What the save is about to do.
 */
export function journalText(project: string, { before, written, removed }: SaveUnderWay): string {
  const kept: Kept = {
    project,
    before: before.map(([file, had]) => [file, had ?? null]),
    written: written.map(([file, bytes]) => [file, base64Of(bytes)]),
    removed,
  };
  return featureText(kept);
}

/**
 * The project and the save that a record holds.
 *
 * @param text - The record's text.
 * @returns Nothing where the text is not as `journalText` writes it.
 */
export function readJournal(text: string):
  | {
      /** The `.scriv` that the save writes to. */
      project: string;
      /** The save that was under way, with what is needed to finish it or take it back. */
      save: SaveUnderWay;
    }
  | undefined {
  try {
    const held: unknown = JSON.parse(text);
    if (!isKept(held)) {
      return undefined;
    }
    const { project, before, written, removed } = held;
    return {
      project,
      save: {
        before: before.map(([file, had]) => [file, had ?? undefined]),
        written: written.map(([file, bytes]) => [file, base64Bytes(bytes)]),
        removed,
      },
    };
  } catch {
    // aislop-ignore-next-line ai-slop/hidden-fallback -- the caller says the record can't be read
    return undefined;
  }
}
