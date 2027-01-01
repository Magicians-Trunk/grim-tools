/**
 * The script that a compile format holds inside it, as a node of the graph runs it (L&L manual
 * 24.22, Processing). The `.grimspec` keeps the script in its `scripts/` folder, in one file for each
 * format, by the format's ID. The node gives the file to the program that the script runs in.
 */
import type { PostProcessing } from 'scriv-tools';
import { scriptFile, SCRIPTS_FOLDER } from '../grimspec/grimspec-format.ts';
import { OWN_PLACES, POST_SHELL } from './post-arguments.ts';

/** How a node runs a format's script. */
export interface FormatScript {
  /** The file that keeps the script, by its path in the `.grimspec`. */
  file: string;
  /** The program that the script runs in, as the format or the script names it. */
  tool: string;
  /** The program's own options, then the script's file. The format's Arguments go after them. */
  arguments: string[];
}

/** An ID that names one file in a folder on every system, and is one word of a command line. */
const FILE_NAME = /^\w[\w.-]*$/;

/** What parts the words of a `#!` line, as macOS reads it. */
const BLANKS = /[ \t\r]+/;

/** The words that a script's first line names a program by. macOS ends such a line at a `#` too. */
const hashBang = (script: string) => /^#!([^\n#]*)/.exec(script)?.[1] ?? '';

const wordsIn = (line: string) => line.split(BLANKS).filter((word) => word !== '');

/**
 * How a node runs the script that a format holds. The format's Shell names the program. With no Shell,
 * the script's `#!` line does, split at its blanks as macOS splits it, and else `/bin/sh`. The Shell
 * splits at its blanks too, for a program with options, unless its whole text is a program's path.
 *
 * @param id - The format's ID.
 * @param processing - The format's post-processing.
 * @param shellIsProgram - The whole Shell is the path of a file that is there.
 * @returns How the node runs it, or none for an ID that can't name a file.
 */
export function formatScript(
  id: string,
  { shell = '', script = '' }: Pick<PostProcessing, 'shell' | 'script'>,
  shellIsProgram = false,
): FormatScript | undefined {
  if (!FILE_NAME.test(id)) {
    return undefined;
  }
  const file = scriptFile(id);
  const ofShell = shellIsProgram ? [shell.trim()] : wordsIn(shell);
  const named = [ofShell, wordsIn(hashBang(script))].find((words) => words.length > 0);
  const [tool, ...options] = named ?? [POST_SHELL];
  return { file, tool: tool!, arguments: [...options, `${OWN_PLACES.grimspec}/${file}`] };
}

/**
 * The kept script that a node runs, by its path in the `.grimspec`. None for a node that runs none.
 *
 * @param args - The node's arguments.
 */
export function keptScriptIn(args: readonly string[]): string | undefined {
  const start = `${OWN_PLACES.grimspec}/${SCRIPTS_FOLDER}/`;
  const held = args.find((word) => word.startsWith(start));
  return held?.slice(OWN_PLACES.grimspec.length + 1);
}

/** A script with one kind of line end, to compare it by. */
const withOneLineEnd = (script: string) => script.replaceAll(/\r\n?/g, '\n');

/**
 * Whether a kept script is a format's script. Line ends alone make no difference, since Scrivener
 * changes them by itself.
 *
 * @param kept - The kept file.
 * @param script - The script, as the format holds it.
 */
export const sameScript = (kept: Uint8Array, script: string): boolean =>
  withOneLineEnd(new TextDecoder('utf-8', { ignoreBOM: true }).decode(kept)) ===
  withOneLineEnd(script);
