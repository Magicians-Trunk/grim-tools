/**
 * A git patch of a project's files, as `readPatch` reads it, and why the library can't read or
 * make one.
 */

/** A line of a hunk: one both sides keep, one only the old side has, or one only the new side has. */
export interface PatchLine {
  /** Whether the line stays, goes or comes in. */
  kind: 'same' | 'removed' | 'added';
  /** The line, without its newline. */
  text: string;
}

/** One stretch of a file that changes, with the lines around it. */
export interface PatchHunk {
  /** Where the stretch starts in the old file, from 1. 0 for an empty one. */
  oldStart: number;
  /** Where it starts in the new file, from 1. 0 for an empty one. */
  newStart: number;
  /** The stretch's lines, in order. */
  lines: PatchLine[];
  /** Whether the old side's last line has no newline after it, as `\ No newline at end of file` says. */
  oldUnended: boolean;
  /** Whether the new side's last line has no newline after it. */
  newUnended: boolean;
}

/** What a patch does to one file. */
export interface PatchFile {
  /** The file's path before, from the repository's root. Missing for a new file. */
  was?: string;
  /** Its path after. Missing for a file the patch deletes. */
  now?: string;
  /** The git blob of the file before, as the `index` line names it, if it does. */
  wasBlob?: string;
  /** The git blob after. */
  nowBlob?: string;
  /** The stretches of the file that change, in order. */
  hunks: PatchHunk[];
}

/** The mail header of the changes that go in only together: names apart by spaces, and sets by commas. */
export const TOGETHER_HEADER = 'X-Changes-Together';

/** A whole patch: its subject, where it has one, and what it does to each file. */
export interface Patch {
  /** The `Subject:` that `git format-patch` writes, without its `[PATCH]`. */
  subject?: string;
  /** The `Date:` that `git format-patch` writes, in its own form. */
  date?: string;
  /**
   * The changes that go into the project only together, each set by the names that the program that made
   * the patch gives them. A name has no space, comma or line end in it.
   */
  together?: string[][];
  /** Each file the patch changes. */
  files: PatchFile[];
}

/**
 * What kept a patch from a read or a make. A file may not fit it, as one that changed since the
 * patch came from, or one already there or gone. It may change a file as binary or outside the
 * project. The patch may not be as git writes one, or the files it leaves may not read as a
 * project. Each file is its path as the patch names it.
 */
export type PatchTrouble =
  | {
      /** What is wrong with the file. */
      kind: 'changed' | 'there' | 'missing' | 'binary' | 'outside';
      /** The file, from the repository's root. */
      file: string;
    }
  | {
      /** What is wrong with the patch as a whole. */
      kind: 'unreadable' | 'damaged';
    };

/** Why the library can't read or make a patch, and what kept it from that. */
export class PatchError extends Error {
  /** The error's name, as `instanceof` is not reliable across a worker. */
  override name = 'PatchError';
  /** What kept the patch from a read or a make. */
  readonly trouble: PatchTrouble;

  constructor(message: string, trouble: PatchTrouble = { kind: 'unreadable' }) {
    super(message);
    this.trouble = trouble;
  }
}
