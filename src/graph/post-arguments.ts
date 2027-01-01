/**
 * A post node's arguments, with their placeholders filled in, for each run of its tool.
 * `<$inputfile>` and `<$outputname>` mean what they mean in the Arguments field of Scrivener's
 * Processing pane (L&L manual 24.22, Processing). `<$outputfolder>`, `<$projectpath>` and
 * `<$grimspecfolder>` are the graph's own.
 */
import * as path from 'pathe';
import { placeholderText, readPlaceholders } from 'scriv-tools';
import type { PlaceholderPart } from 'scriv-tools';
import type { NodeSettings } from './stage-catalog.ts';

/** The placeholder for the full path of the file the tool takes. */
const INPUT_FILE = 'inputfile';

/** The placeholder for the path and name the compile saves to, without its extension. */
export const OUTPUT_NAME = 'outputname';

/** The placeholder for the output folder. */
const OUTPUT_FOLDER = 'outputfolder';

/** The placeholder for the full path of the project's `.scriv`. */
const PROJECT_PATH = 'projectpath';

/** The placeholder for the folder that keeps the scripts of the project's formats. */
const GRIMSPEC_FOLDER = 'grimspecfolder';

/** The placeholders for the project's own files, as an argument writes them. */
export const OWN_PLACES = {
  /** Fills in with the output folder. */
  output: `<$${OUTPUT_FOLDER}>`,
  /**
   * Fills in with the full path of the project's `.scriv`, or of the copy that the run works on.
   */
  project: `<$${PROJECT_PATH}>`,
  /**
   * Fills in with the full path of the project's `.grimspec`, or of the folder that stands in for
   * it.
   */
  grimspec: `<$${GRIMSPEC_FOLDER}>`,
} as const;

/** Every placeholder that a post node's arguments fill in, as an argument writes it. */
export const POST_PLACES = [
  `<$${INPUT_FILE}>`,
  `<$${OUTPUT_NAME}>`,
  OWN_PLACES.output,
  OWN_PLACES.project,
  OWN_PLACES.grimspec,
] as const;

/** The shell that runs a post node's command line, when its `shell` setting is on. */
export const POST_SHELL = '/bin/sh';

/** Where the compile put its files, which the placeholders stand for. */
export interface PostInput {
  /** The full path of each file the post node takes, in order: `postInputFiles` gives them. */
  files: readonly string[];
  /** The path and name the compile saves to, with its extension. */
  savedAs: string;
  /** The output folder. */
  outputFolder: string;
  /**
   * The full path of the `.scriv` that the tool may read and change. With none, `<$projectpath>` stays
   * as written.
   */
  project?: string;
  /**
   * The full path of the project's `.grimspec`, or of what a run has in its place, with the scripts of
   * the formats. With none, `<$grimspecfolder>` stays as written.
   */
  grimspec?: string | undefined;
}

/** What one word of the arguments stands for, by each placeholder's name. */
type Values = ReadonlyMap<string, string>;

/** How a word holds the value of a placeholder. */
type Quote = (value: string) => string;

/** Whether the part is the placeholder of this name, as written alone: no argument, no escape. */
export function isOwn(part: PlaceholderPart, name: string): boolean {
  return (
    part.kind === 'placeholder' &&
    part.name === name &&
    part.separator === undefined &&
    part.slashes === 0
  );
}

/** Whether the part is a placeholder that a post node's arguments fill in. */
export const isOwnPlace = (part: PlaceholderPart): boolean =>
  [INPUT_FILE, OUTPUT_NAME, OUTPUT_FOLDER, PROJECT_PATH, GRIMSPEC_FOLDER].some((name) =>
    isOwn(part, name),
  );

/** The part's text, with a placeholder of the graph's own filled in, and any other as written. */
function partText(part: PlaceholderPart, values: Values, quote: Quote): string {
  if (part.kind === 'text') {
    return part.text;
  }
  const value = [...values].find(([name]) => isOwn(part, name))?.[1];
  return value === undefined ? placeholderText(part) : quote(value);
}

/** One word of the arguments, with its placeholders filled in. */
function filled(word: readonly PlaceholderPart[], values: Values, quote: Quote): string {
  return word.map((part) => partText(part, values, quote)).join('');
}

/** A value as one word of a command line for `/bin/sh`: in single quotes, with each quote escaped. */
export const shellQuoted = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** Whether a word holds `<$inputfile>`. */
const takesInput = (word: readonly PlaceholderPart[]) =>
  word.some((part) => isOwn(part, INPUT_FILE));

/** The arguments of a node that takes files, with `<$inputfile>` at the end where they leave it out. */
export const withInputFile = (args: readonly string[]): string[] =>
  args.some((word) => takesInput(readPlaceholders(word)))
    ? [...args]
    : [...args, `<$${INPUT_FILE}>`];

/** Whether any of the arguments holds the placeholder of this name. */
const holdsPlace = (args: readonly string[], name: string) =>
  args.some((word) => readPlaceholders(word).some((part) => isOwn(part, name)));

/** Whether any of the arguments holds `<$projectpath>`. */
export const takesProject = (args: readonly string[]): boolean => holdsPlace(args, PROJECT_PATH);

/** Whether any of the arguments holds `<$grimspecfolder>`. */
export const takesGrimspec = (args: readonly string[]): boolean =>
  holdsPlace(args, GRIMSPEC_FOLDER);

/** The path and name the compile saves to, without its extension. */
export function outputName(savedAs: string): string {
  const { dir, name } = path.parse(savedAs);
  return path.join(dir, name);
}

/**
 * The program a post node runs: its tool, or `/bin/sh` when its `shell` setting is on.
 *
 * @param settings - The node's settings.
 */
export const postProgram = ({ tool, shell }: Pick<NodeSettings<'post'>, 'tool' | 'shell'>) =>
  shell ? POST_SHELL : tool;

/**
 * The arguments of each run of a post node's program, in order. `<$inputfile>` is the file a run
 * takes, and goes at the end when the arguments leave it out. A post node that runs for each file
 * runs once for each of `input.files`. One that runs for all files runs once: each word that holds
 * `<$inputfile>` comes once for each file, as an argument of its own. A post node that takes no
 * files runs once, and each word that holds `<$inputfile>` drops out. A placeholder of any other
 * name stays as written. With `shell` on, a run's arguments are `-c`, one command line, the name of the
 * shell, and the values: the tool's path and the words, joined by spaces, where each placeholder is a
 * variable in quotes. The shell takes each value beside its text, so no name of a file is ever part of
 * what it runs.
 */
export function postRuns(
  settings: Pick<NodeSettings<'post'>, 'tool' | 'arguments' | 'runFor' | 'shell'>,
  input: PostInput,
): string[][] {
  const runs = wordRuns(settings, input);
  return settings.shell
    ? runs.map((words) => shellRun(settings.tool, words))
    : runs.map((words) => words((value) => value));
}

/** The variable of the shell that holds a value of a command line, by its place among them, from 1. */
const variable = (place: number) => `grim_tools_${place}`;

/** The start of a command line, which keeps each of its values in a variable. */
const keptIn = (values: readonly string[]) =>
  values.map((_, at) => `${variable(at + 1)}=$1; shift; `).join('');

/**
 * The arguments of the shell for one command line. The line first keeps each value in a variable, since a
 * function or a `set` in it can change the shell's own arguments.
 */
function shellRun(tool: string, words: (quote: Quote) => string[]): string[] {
  const values: string[] = [];
  const line = [
    shellQuoted(tool),
    ...words((value) => {
      if (!values.includes(value)) {
        values.push(value);
      }
      return `"$${variable(values.indexOf(value) + 1)}"`;
    }),
  ].join(' ');
  if (values.length === 0) {
    return ['-c', line];
  }
  return ['-c', keptIn(values) + line, POST_SHELL, ...values];
}

/** A variable of a command line, as `shellRun` writes it. */
const VARIABLE = /"\$grim_tools_(\d+)"/g;

/**
 * The arguments of a run as a person reads them. The command line of a shell, which takes its values beside
 * its text, has each value in its place, in single quotes. The checks of the paths that a run names read
 * these. A tool never runs with them.
 *
 * @param args - The arguments of a run, as `postRuns` gives them.
 */
export function argumentsAsRead(args: readonly string[]): readonly string[] {
  const [option, line = '', shell, ...values] = args;
  if (option !== '-c' || shell !== POST_SHELL || !line.startsWith(`${variable(1)}=$1; `)) {
    return args;
  }
  const written = line.slice(keptIn(values).length);
  return [
    option,
    written.replaceAll(VARIABLE, (_, place) => shellQuoted(values[Number(place) - 1]!)),
  ];
}

/** What gives the words of each run, with each placeholder's value as `quote` holds it. */
function wordRuns(
  { arguments: args, runFor }: Pick<NodeSettings<'post'>, 'arguments' | 'runFor'>,
  input: PostInput,
): ((quote: Quote) => string[])[] {
  const all = withInputFile(args).map(readPlaceholders);
  const shared: [string, string][] = [
    [OUTPUT_NAME, outputName(input.savedAs)],
    [OUTPUT_FOLDER, input.outputFolder],
    ...(input.project === undefined
      ? []
      : [[PROJECT_PATH, input.project] satisfies [string, string]]),
    ...(input.grimspec === undefined
      ? []
      : [[GRIMSPEC_FOLDER, input.grimspec] satisfies [string, string]]),
  ];
  const valuesFor = (file: string): Values => new Map([[INPUT_FILE, file], ...shared]);
  if (runFor === 'each-file' && input.files.length > 0) {
    return input.files.map(
      (file) => (quote) => all.map((word) => filled(word, valuesFor(file), quote)),
    );
  }
  return [
    (quote) =>
      all.flatMap((word) =>
        takesInput(word)
          ? input.files.map((file) => filled(word, valuesFor(file), quote))
          : [filled(word, new Map(shared), quote)],
      ),
  ];
}
