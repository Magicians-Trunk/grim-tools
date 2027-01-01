/**
 * Check the round trip: whether a project still compiles to the files that an ingest took in. The
 * command and GrimSpec both run it: they compile the project, run the tools after Write on copies,
 * and compare what those leave with the folder that the ingest read.
 */
import {
  compileOutputs,
  firstDifference,
  markdownText,
  outputDifference,
  stopOnPassingContents,
  textBytes,
  utf8Text,
  whyNotUtf8,
  wrapDifferences,
} from 'scriv-tools';
import type { CompileOptions, CompileOutput, ScrivenerModel, TextDifference } from 'scriv-tools';
import * as path from 'pathe';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { AFTER_INGEST, ROUND_TRIP } from '../graph/levels.ts';
import { reasonOf } from '../run/tools.ts';
import { UnchangedError } from './compile-graph-error.ts';

/** When the check compiles the project again: before the ingest saves it, or after. */
export type RoundTripTime = 'before-save' | 'after-save';

/**
 * When Check the round trip compiles the project again, as its box in the graph says.
 *
 * @param graph - The project's compile graph.
 * @returns The time, or none where the box does not compile it.
 */
export function roundTripTime({ nodes }: CompileGraph): RoundTripTime | undefined {
  // The check of the graph holds After ingest to this step.
  const { compileAgain = true, stopBeforeSave = false } = Object.values(
    nodes[AFTER_INGEST].nodes,
  ).flatMap((node) => (node.type === ROUND_TRIP ? [node.settings ?? {}] : []))[0]!;
  if (!compileAgain) {
    return undefined;
  }
  return stopBeforeSave ? 'before-save' : 'after-save';
}

/** Why the check could not run, from what stopped it, in a form that follows a colon. */
export const whyUnchecked = (failed: unknown): string =>
  failed instanceof UnchangedError ? `${failed.clause}.${failed.more}` : reasonOf(failed);

/** A file that differs from the compile of the project, or that the check could not compare. */
export interface FileDifference {
  /** The file's path from the folder. */
  file: string;
  /** Why the check could not compare the file, in a sentence. None where the two differ. */
  why?: string;
  /** The text that came in, as the check compares it. None for an image. */
  cameIn?: string;
  /** The text that the project compiles to, as the check compares it. None for an image. */
  compiled?: string;
  /** The first line that differs: `was` came in, and `now` is the compile's. None for an image. */
  first?: TextDifference;
}

/** Each kind of change of a file's bytes that the check counts as no difference. */
export const UNSEEN_CHANGES = ['lineEnds', 'byteOrderMark', 'end'] as const;

/** A kind of change of a file's bytes that the check counts as no difference. */
export type UnseenChange = (typeof UNSEEN_CHANGES)[number];

/** A file whose bytes a write changes, where the check counts that as no difference. */
export interface UnseenDifference {
  /** The file's path from the folder. */
  file: string;
  /** Each kind of change that a write makes there. */
  kinds: UnseenChange[];
}

/** What the check found of the files that came in. */
export interface FolderComparison {
  /** How many files have each byte of the compile. */
  same: number;
  /** Each file whose line ends, byte order mark, or last blank lines or spaces a write changes. */
  unseen: UnseenDifference[];
  /** Each file that differs, in the order of the compile, and then each that the compile does not write. */
  differs: FileDifference[];
}

/** A file that has the text of the compile, and whose lines wrap at other places. */
export interface WrappedFile {
  /** The file's path from the folder. */
  file: string;
  /** What to say of its wraps, in a sentence. */
  says: string;
}

/** What the check found, with the files that differ only in where their lines wrap set apart. */
export interface RoundTripComparison extends FolderComparison {
  /** Each file that differs from the compile only in its wraps, which is no difference. */
  wraps: WrappedFile[];
}

/** The folder that an ingest read. */
export interface CheckedFolder {
  /** The files that came in, by their paths from the folder. */
  cameIn: readonly string[];
  /** Reads a file of the folder by its path from there, or gives none where the folder has none. */
  read: (file: string) => Promise<Uint8Array | undefined>;
}

/**
 * A text with one kind of line ending, no byte order mark, and no blank lines or spaces at its end.
 */
const compared = (text: string) => markdownText(text).trimEnd();

/** How a file that came in differs from the compile, if it does. */
function differenceOf(output: CompileOutput, held: Uint8Array): FileDifference | undefined {
  const { file, content } = output;
  if (typeof content !== 'string') {
    return outputDifference(output, held) === undefined ? undefined : { file };
  }
  const unread = whyNotUtf8(held);
  if (unread !== undefined) {
    return {
      file,
      why: `The check can't compare this file, since ${unread}. Save it in UTF-8.`,
    };
  }
  const cameIn = compared(utf8Text(held).text);
  const compiled = compared(content);
  const first = firstDifference(cameIn, compiled);
  return first && { file, cameIn, compiled, first };
}

/** The blank lines and spaces at the end of a text, by one kind of line ending. */
const endOf = (text: string) => markdownText(text).slice(compared(text).length);

/** Whether a line that both texts have ends in another way in one of them. */
function hasOtherLineEnds(was: string, now: string): boolean {
  const [before, after] = [was, now].map((text) => text.match(/\r?\n/g) ?? []);
  return before!.some((end, line) => after![line] !== undefined && after![line] !== end);
}

/** Whether each kind of change of the bytes is there between the text of a file and that of the compile. */
const IS_CHANGED: Record<UnseenChange, (was: string, now: string) => boolean> = {
  lineEnds: hasOtherLineEnds,
  byteOrderMark: (was, now) => was.startsWith('\uFEFF') !== now.startsWith('\uFEFF'),
  end: (was, now) => endOf(was) !== endOf(now),
};

/**
 * The kinds of change that a write makes to a file's bytes and that the check counts as no difference. A
 * file that is not text has none.
 */
const unseenIn = ({ content }: CompileOutput, held: Uint8Array): UnseenChange[] =>
  typeof content === 'string' && whyNotUtf8(held) === undefined
    ? UNSEEN_CHANGES.filter((kind) => IS_CHANGED[kind](utf8Text(held).text, content))
    : [];

/**
 * The read of a folder, where a file that took text of the project gives the text that it came in with.
 *
 * @param withOwn - The text of each such file, by its path from the folder.
 */
export const withOwnTexts =
  (withOwn: ReadonlyMap<string, string>, read: CheckedFolder['read']): CheckedFolder['read'] =>
  async (file) => {
    const text = withOwn.get(file);
    return text === undefined ? await read(file) : textBytes(text);
  };

/** Whether a path from a folder leads out of it. */
const leadsOut = (file: string) => path.isAbsolute(file) || file.split('/')[0] === '..';

/**
 * Compares the files that a project compiles to with those of the folder that an ingest read. The
 * line endings and a byte order mark do not count, and neither do the blank lines and the spaces at
 * the end of a file. It names each file where a write changes one of these. A file that came in and that the compile does not write counts as one that
 * differs. A compiled file outside the folder counts for nothing, and neither does one that did not
 * come in and that the folder does not hold.
 *
 * @param files - The compiled files, by their paths from the folder, as the tools after Write left
 *   them.
 * @param folder - The files that came in, and the read of the folder.
 */
export async function compareWithFolder(
  files: readonly CompileOutput[],
  { cameIn, read }: CheckedFolder,
): Promise<FolderComparison> {
  const found: FolderComparison = { same: 0, unseen: [], differs: [] };
  const missing = new Set(cameIn);
  for (const { file: given, content } of files) {
    const output = { file: path.normalize(given), content };
    if (leadsOut(output.file)) {
      continue;
    }
    // One at a time, so that a large folder does not open all its files at once.
    // eslint-disable-next-line no-await-in-loop
    const held = await read(output.file);
    const came = missing.delete(output.file);
    if (held === undefined && came) {
      found.differs.push({ file: output.file, why: 'The folder no longer holds this file.' });
    }
    if (held !== undefined) {
      const difference = differenceOf(output, held);
      const kinds = unseenIn(output, held);
      if (difference !== undefined) {
        found.differs.push(difference);
      } else if (kinds.length === 0) {
        found.same += 1;
      }
      if (kinds.length > 0) {
        found.unseen.push({ file: output.file, kinds });
      }
    }
  }
  for (const file of missing) {
    found.differs.push({ file, why: 'The compile of the project does not write this file.' });
  }
  return found;
}

/**
 * Sets apart each file that differs from the compile only in where its lines wrap. A wrap means the
 * same as the space in its place, so such a file is no difference.
 *
 * @param model - The project as the ingest left it, whose compile format reads the files.
 * @param found - What `compareWithFolder` found.
 */
export async function withWrapsApart<T extends FolderComparison>(
  model: ScrivenerModel,
  found: T,
): Promise<T & RoundTripComparison> {
  const texts = found.differs.flatMap(({ file, cameIn, compiled }) =>
    cameIn === undefined || compiled === undefined ? [] : [{ file, text: cameIn, compiled }],
  );
  const wrapped = await wrapDifferences(model, texts);
  return {
    ...found,
    differs: found.differs.filter(({ file }) => !wrapped.has(file)),
    wraps: [...wrapped].map(([file, says]) => ({ file, says })),
  };
}

/**
 * Compiles a project to the files of the folder that an ingest read. It writes nothing.
 *
 * @param model - The project as the ingest left it, in the order of its graph.
 * @param folder - The folder.
 * @param options - The compile's own, with the ID of the field that names the files.
 * @throws UnsupportedError Where the project's contents filter goes by the current selection.
 */
export async function compileRoundTrip(
  model: ScrivenerModel,
  folder: string,
  options: CompileOptions & { field: string },
): Promise<CompileOutput[]> {
  stopOnPassingContents(model);
  return (await compileOutputs(model, folder, options)).files;
}
