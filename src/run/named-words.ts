/**
 * The words of a node's texts that can name a file, and a text with a copy's path in their place. In an
 * argument or an environment value, a path is the whole text, what follows an option, what the text
 * quotes, or a word of it. A command line reads as the shell splits it, with its quotes and escapes.
 */
import { shellQuoted } from '../graph/post-arguments.ts';

/** A word of a text that can be a path. */
export interface PathWord {
  /** The path, as the tool gets it. */
  word: string;
  /** Where its text starts, and where it ends. */
  start: number;
  end: number;
  /** The text to put there for a file of the run's output folder: the folder, then the file's path in it. */
  put: (output: string, inside: string) => string;
  /** It follows an option or a redirect that names a file to write. */
  isWritten: boolean;
  /** It is a word in a longer text, and not the text's own value. */
  isPart: boolean;
  /** The shell or the tool fills in its name, so it can lead to files that it does not name. */
  isPattern: boolean;
}

/** The options that name a file to write, as most tools do. */
const WRITES = /^(?:-o|--out|--output)=?$/;

/** What comes before the value in a text: an option and its `=`, a one-letter option, or an `@`. */
const BEFORE_VALUE = [/^[^=]*=/, /^-[A-Za-z](?=.)/, /^@/];

/** What an argument quotes, which can hold spaces. */
const QUOTED = /"([^"\n]*)"|'([^'\n]*)'/g;

/** A word of an argument, with the placeholders in it. */
const ARGUMENT_WORD = /(?:<\$\w+>|[^\s'"`=,;:|&()<>])+/g;

/** A placeholder of the run, which is no part of a pattern. */
const PLACEHOLDER = /<\$\w+>/g;

/** A word that reads as a path, with a folder or an ending in it, and not as a plain word. */
export const PATH_LIKE = /[./]/;

/** What only the shell or the tool fills in: a name pattern, a variable, a command or the home folder. */
const FILLED = /[*?[{$`]|^~/;

/** A part of a word of a command line: in quotes, escaped, a placeholder, or plain. */
const SHELL_PART = /'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)|(<\$\w+>|[^\s;|&()<>'"\\])/gs;

/** A word of a command line. */
const SHELL_WORD = /(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|<\$\w+>|[^\s;|&()<>'"\\])+/gs;

/** The mark of the shell for a file to write, right before a word. */
const REDIRECT = />\s*$/;

/** The option of a shell for its command line, such as `-c`. */
const COMMAND_OPTION = /^-[a-z]*c$/;

/** Each value that a word holds: the whole of it, and what follows an option or an `@`. */
const valuesIn = (word: string, before: string) => [
  { from: 0, isWritten: WRITES.test(before) },
  ...BEFORE_VALUE.flatMap((mark) => {
    const [option] = mark.exec(word) ?? [];
    return option === undefined ? [] : [{ from: option.length, isWritten: WRITES.test(option) }];
  }),
];

const isFilled = (text: string) => FILLED.test(text.replace(PLACEHOLDER, ''));

/** A file of the run, for a text that no shell reads. */
const plainPath = (output: string, inside: string) => `${output}/${inside}`;

/** The words of a text that no shell reads, the longest first. */
function plainWords(text: string, before: string): PathWord[] {
  const whole = valuesIn(text, before).map(({ from, isWritten }) => ({
    word: text.slice(from),
    start: from,
    isWritten,
    isPart: false,
  }));
  const quoted = Array.from(text.matchAll(QUOTED), ({ 1: double, 2: single, index }) => ({
    word: double ?? single!,
    start: index + 1,
    isWritten: false,
    isPart: true,
  }));
  const parts = Array.from(text.matchAll(ARGUMENT_WORD), ({ 0: word, index }) => ({
    word,
    start: index,
    isWritten: false,
    isPart: true,
  }));
  return [...whole, ...quoted, ...parts].map((each) => ({
    ...each,
    end: each.start + each.word.length,
    put: plainPath,
    isPattern: isFilled(each.word),
  }));
}

/** The words of a command line, or of a part of one. */
function shellWords(
  line: string,
  before: string,
  put: (option: string) => PathWord['put'],
): PathWord[] {
  const words: PathWord[] = [];
  let last = before;
  let end = 0;
  for (const { 0: whole, index } of line.matchAll(SHELL_WORD)) {
    let value = '';
    let open = '';
    for (const [, single, double, escaped, plain = ''] of whole.matchAll(SHELL_PART)) {
      value += single ?? double?.replace(/\\(["\\$`])/g, '$1') ?? escaped ?? plain;
      open += plain + (double?.replace(/[^$`]/g, '') ?? '');
    }
    const isRedirect = REDIRECT.test(line.slice(end, index));
    end = index + whole.length;
    for (const { from, isWritten } of valuesIn(value, last)) {
      words.push({
        word: value.slice(from),
        start: index,
        end,
        put: put(value.slice(0, from)),
        isWritten: isWritten || isRedirect,
        isPart: false,
        isPattern: isFilled(open),
      });
    }
    last = value;
  }
  return words;
}

/** The run fills in a placeholder of a command line as one quoted word. */
const besideQuotes =
  (option: string): PathWord['put'] =>
  (output, inside) =>
    `${option === '' ? '' : shellQuoted(option)}${output}/${shellQuoted(inside)}`;

/** The run fills in a placeholder of any other argument as it is. */
const inQuotes =
  (option: string): PathWord['put'] =>
  (output, inside) =>
    shellQuoted(`${option}${output}/${inside}`);

/**
 * The words of an argument or an environment value that can be a path.
 *
 * @param text - The text.
 * @param before - The argument before it.
 * @param isLine - The text is a part of the command line of a shell.
 */
export function pathWords(text: string, before = '', isLine = false): PathWord[] {
  if (isLine) {
    return shellWords(text, before, besideQuotes);
  }
  return COMMAND_OPTION.test(before) && /\s/.test(text)
    ? shellWords(text, '', inQuotes)
    : plainWords(text, before);
}

/** A comment of a config or a script: a line of its own, the end of a line, or a block. */
const COMMENTS =
  /(?:^|(?<=\s))\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?:^|(?<=\s))(?:\/\/|#(?=[\s!#])).*$/gm;

/** A word of a file's text. */
const FILE_WORD = /[^\s'"`=,;|&()<>[\]{}]+/g;

/** The start of a path from the folder of the file that holds it. */
const FROM_HERE = /^\.\.?\//;

/** The start of a full path. */
const FULL = /^(?:\/|[A-Za-z]:[\\/])/;

/** The paths in the text of a file: those from its own folder, and the full ones. Comments have none. */
export function pathsInText(content: string): { fromHere: string[]; full: string[] } {
  const text = content.replace(COMMENTS, '');
  const quoted = Array.from(text.matchAll(QUOTED), ([, double, single]) => double ?? single!);
  const words = [...new Set([...quoted, ...(text.match(FILE_WORD) ?? [])])];
  return {
    fromHere: words.filter((word) => FROM_HERE.test(word)),
    full: words.filter((word) => FULL.test(word)),
  };
}

/** A path word of a text, and the text to put in its place. */
export interface Swap {
  at: PathWord;
  put: string;
}

/** A text with each of its path words changed. */
export const swapped = (text: string, swaps: readonly Swap[]): string =>
  swaps
    .toSorted((a, b) => b.at.start - a.at.start)
    .reduce((now, { at, put }) => `${now.slice(0, at.start)}${put}${now.slice(at.end)}`, text);
