/** A tool of a compile graph in the lines of text that a question shows, which nothing in it can mislead. */
import * as path from 'pathe';
import { POST_SHELL, shellQuoted, withInputFile } from '../graph/post-arguments.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import type { ToolToAllow } from './tool-gate.ts';

/** The scripts that print a node's inputs. */
export const inputScripts = ({ inputs }: ToolToAllow['settings']) =>
  inputs.flatMap((source) => ('script' in source ? [source.script] : []));

/** The input files of a node that are set by hand. */
export const inputFiles = ({ inputs }: ToolToAllow['settings']) =>
  inputs.flatMap((source) => ('files' in source ? source.files : []));

/** The base of hexadecimal digits. */
const HEX = 16;

/**
 * A character that shows as nothing or as a space, or that moves or breaks its line, and each space
 * after another.
 */
const UNSEEN = /(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u{2800}]|(?<= ) /gu;

/** A text with each character that hides, moves or breaks it as its code, so it can't mislead. */
export const shownText = (text: string): string =>
  text.replace(UNSEEN, (found) => `\\u{${found.codePointAt(0)!.toString(HEX)}}`);

/** A word that needs no quotes to read as one. */
const PLAIN_WORD = /^[\w@%+=:,./-]+$/;

/** A word of a command as it shows: in single quotes where it could read as more than one. */
const shownWord = (word: string) => shownText(PLAIN_WORD.test(word) ? word : shellQuoted(word));

/** A tool as the question shows it, each a line of text. */
export interface ToolLines {
  /** Each command that the node runs, in order: the scripts that print its inputs, then its tool. */
  commands: string[];
  /** The input files that are set by hand. */
  files: string[];
  /** The folder that it runs in, when it is not the output folder. */
  folder?: string;
  /** The environment variables of its own. */
  environment: string[];
  /** The scripts of the project's formats that it runs, each by the file that keeps it, whose name is
   * the format's ID. */
  formatScripts: {
    /** The path of the file that keeps the script. */
    file: string;
    /** The ID of the format. */
    id: string;
  }[];
  /** The other files in the project that it runs, each with its real path where that differs. */
  scripts: {
    /** The path of the file, as the node names it. */
    file: string;
    /** Where the file really is. None where that is the same path. */
    real?: string;
  }[];
}

/** The command of a node's tool, with its placeholders as written. */
function commandOf({ tool, arguments: args, shell, inputs }: ToolToAllow['settings']): string {
  const words = inputs.length === 0 ? args : withInputFile(args);
  return shell
    ? shownText([POST_SHELL, '-c', shellQuoted(tool), ...words].join(' '))
    : [tool, ...words].map(shownWord).join(' ');
}

/** Each command that a node runs, in order, as a question shows it: the scripts that print its inputs, then its tool. */
export const toolCommands = (settings: ToolToAllow['settings']): string[] => [
  ...inputScripts(settings).map(shownWord),
  commandOf(settings),
];

/** An environment variable as it shows. */
const variableLine = ([name, value]: [string, string]) => `${shownText(name)}=${shownWord(value)}`;

/**
 * A tool as the question shows it: its commands as they would run, with their placeholders.
 *
 * @param tool - The tool.
 */
export function toolLines({ settings, files }: ToolToAllow): ToolLines {
  const { folder, environment } = settings;
  return {
    commands: toolCommands(settings),
    files: inputFiles(settings).map(shownWord),
    ...(folder === undefined ? {} : { folder: shownText(folder) }),
    environment: Object.entries(environment).map(variableLine),
    formatScripts: files
      .filter(({ ofFormat }) => ofFormat)
      .map(({ real }) => ({ file: shownText(real), id: path.basename(real) })),
    scripts: files
      .filter(({ ofFormat }) => !ofFormat)
      .map(({ named, real }) => ({
        file: shownText(named),
        ...(named === real ? {} : { real: shownText(real) }),
      })),
  };
}

/** What shows for a setting with no value of its own: what the run does then. */
const DEFAULTS = { none: 'none', folder: 'the output folder', timeLimit: 'no limit' } as const;

/** How a node runs its tool, each setting as a line of text. */
export type SettingLines = Record<
  'script' | 'arguments' | 'folder' | 'environment' | 'timeLimit' | 'stopOnFailure',
  string
>;

/** Some words joined in one line, or that there are none. */
const lineOf = (words: readonly string[], join: string) =>
  words.length === 0 ? DEFAULTS.none : words.join(join);

/** A time limit in minutes, as a line. */
function limitLine(minutes: number | undefined): string {
  if (minutes === undefined) {
    return DEFAULTS.timeLimit;
  }
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

/**
 * The settings of a node that runs a tool, as lines of text. A setting with no value of its own
 * gives its default.
 *
 * @param settings - The settings of a pre-process node, a post node or a step around the ingest.
 */
export const settingLines = (settings: NodeSettings<'ingest-script'>): SettingLines => ({
  script: shownText(settings.tool),
  arguments: lineOf(settings.arguments.map(shownWord), ' '),
  folder: settings.folder === undefined ? DEFAULTS.folder : shownText(settings.folder),
  environment: lineOf(Object.entries(settings.environment).map(variableLine), ', '),
  timeLimit: limitLine(settings.timeLimit),
  stopOnFailure: settings.stopOnFailure ? 'yes' : 'no',
});
