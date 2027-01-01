/**
 * The check of the command lines that `/bin/sh` runs. The shell takes each value of a placeholder beside
 * its text, as a variable in double quotes. In quotes of the line's own, or in a text after `<<`, those
 * quotes are text or end the line's. After `eval`, the shell reads the value again, as a command.
 */
import { placeholderText, readPlaceholders } from 'scriv-tools';
import type { CompileGraph, GraphNode } from './compile-graph.ts';
import { byId } from './graph-change-errors.ts';
import type { NodeNaming } from './graph-change-errors.ts';
import { everyNodeOff } from './levels.ts';
import { isOwnPlace, withInputFile } from './post-arguments.ts';
import type { StepScript } from './step-script.ts';

/** A placeholder where the shell does not take its value as one word. */
export interface QuotedPlaceProblem {
  /** The kind of fault. */
  kind: 'quoted-place';
  /** The node's ID. */
  node: string;
  /** The placeholder, as the command line writes it. */
  place: string;
}

/** What the shell is in: quotes, a command in the line, a comment, or a text after `<<`. */
type Open = "'" | '"' | "$'" | '`' | '(' | '#' | '<<';

/** One mark of a command line, or one character. */
const MARK = /\\[^]|\$'|\$\(|<<<|<<|[^]/g;

/** What a `#` starts a comment after. */
const WORD_END = /^(?:[\s;|&()]|\$\()$/;

/** What ends a command. */
const COMMAND_END = /^[;|&\n)]$/;

/** What each mark opens outside quotes. */
const OPENS: Readonly<Record<string, Open>> = {
  "'": "'",
  '"': '"',
  "$'": "$'",
  '`': '`',
  '(': '(',
  '$(': '(',
  '<<': '<<',
};

/** What each mark opens in double quotes. */
const OPENS_IN_QUOTES: Readonly<Record<string, Open>> = { '`': '`', '$(': '(' };

/** What ends each. A text after `<<` counts to the end of the line of arguments. */
const ENDS: Readonly<Record<Open, RegExp>> = {
  // A backslash is a character of its own in single quotes.
  "'": /'$/,
  '"': /^"$/,
  "$'": /^\$?'$/,
  '`': /^`$/,
  '(': /^\)$/,
  '#': /\n$/,
  '<<': /(?!)/,
};

/** Reads a command line as the shell does, as far as its quotes go. */
class ShellQuotes {
  /** What the shell is in, the innermost last. */
  private readonly open: Open[] = [];
  /** The mark before this one. */
  private last = ' ';
  /** The word that the marks make. */
  private word = '';
  /** The shell reads the words of this command again. */
  private isEval = false;

  /** Whether the shell takes a variable in double quotes as one word here. */
  get isPlain(): boolean {
    return !this.isEval && [undefined, '(', '`', '#'].includes(this.open.at(-1));
  }

  read(text: string): void {
    for (const [mark] of text.matchAll(MARK)) {
      this.countWord(mark);
      this.take(mark);
      this.last = mark;
    }
  }

  /** Goes past a word that the command fills in. */
  pass(): void {
    this.last = '';
  }

  /** Looks for the word `eval`, until the command that it starts ends. */
  private countWord(mark: string): void {
    const isEnd = WORD_END.test(mark);
    this.isEval = (this.isEval || (isEnd && this.word === 'eval')) && !COMMAND_END.test(mark);
    this.word = isEnd ? '' : this.word + mark;
  }

  private take(mark: string): void {
    const inside = this.open.at(-1);
    if (inside !== undefined && ENDS[inside].test(mark)) {
      this.open.pop();
    } else if (inside === '"') {
      this.enter(OPENS_IN_QUOTES[mark]);
    } else if (inside === undefined || inside === '(' || inside === '`') {
      this.enter(mark === '#' && WORD_END.test(this.last) ? '#' : OPENS[mark]);
    }
  }

  private enter(open: Open | undefined): void {
    if (open !== undefined) {
      this.open.push(open);
    }
  }
}

/** The first placeholder of a command line that is in quotes, or none. */
function quotedPlace(args: readonly string[]): string | undefined {
  const quotes = new ShellQuotes();
  for (const part of readPlaceholders(args.join(' '))) {
    const text = part.kind === 'text' ? part.text : placeholderText(part);
    if (!isOwnPlace(part)) {
      quotes.read(text);
    } else if (quotes.isPlain) {
      quotes.pass();
    } else {
      return text;
    }
  }
  return undefined;
}

/** The tool that a node runs, or the script in the place of its step, with the words of its command line. */
function toolOf(node: GraphNode): Pick<StepScript, 'arguments' | 'shell'> | undefined {
  if (node.type === 'pre' || node.type === 'post') {
    const { arguments: args, inputs, shell } = node.settings;
    return { shell, arguments: inputs.length === 0 ? args : withInputFile(args) };
  }
  if (node.type === 'ingest-script') {
    return node.settings;
  }
  return 'script' in node ? node.script : undefined;
}

/** The fault of a node whose command line has a placeholder in quotes, or none. */
function faultOf([node, held, isOff]: [string, GraphNode, boolean]): QuotedPlaceProblem[] {
  const tool = isOff ? undefined : toolOf(held);
  const place = tool?.shell ? quotedPlace(tool.arguments) : undefined;
  return place === undefined ? [] : [{ kind: 'quoted-place', node, place }];
}

/** Each node that is on, and whose command line has a placeholder in quotes. */
export const quotedPlaceFaults = (graph: CompileGraph): QuotedPlaceProblem[] =>
  everyNodeOff(graph).flatMap(faultOf);

/** The fault, as a sentence that says what is wrong and how to correct it. */
export const describeQuotedPlace = (
  { node, place }: QuotedPlaceProblem,
  nameOf: NodeNaming = byId,
): string =>
  `The command line of "${nameOf(node)}" has ${place} in quotes, after << or after eval. There, the shell does not take it as one path, and can run a part of it. Write ${place} outside them, since the command puts it in quotes by itself.`;
