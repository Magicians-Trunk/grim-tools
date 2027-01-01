/**
 * What the run of a person's tools needs of its caller: to run a tool, to reach the files that it
 * leaves, and the words for what went wrong. `machineTools` gives them on a computer.
 */
import type { MadeProject } from '../compile/make-project.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';

/** Why a run of a tool ended before the tool did: a person's stop, or the node's time limit. */
export type EndedBy = 'stopped' | 'timedOut';

/** How a tool ended. */
export interface ToolEnd {
  /** The exit code that the tool ended with, or 1 when a stop ended it. */
  exitCode: number;
  /** Why a stop ended the tool, when one did. */
  endedBy?: EndedBy;
}

/** Where what a tool prints goes, as it comes: its standard output, and its errors. */
export interface ToolOutput {
  /** Takes text that the tool wrote to its standard output. */
  out(text: string): void;
  /** Takes text that the tool wrote to its standard error. */
  err(text: string): void;
}

/** Where a tool runs: its folder, and the environment variables of its own. */
export interface ToolPlace {
  /** The full path of the folder. */
  folder: string;
  /** The variables that the tool gets beside those of the computer, by name. */
  environment: Readonly<Record<string, string>>;
}

/** One run of a tool. */
export interface ToolCall {
  /** The tool's full path. */
  program: string;
  /** Its arguments, each with its placeholders filled in. */
  args: readonly string[];
  /** Where it runs. */
  place: ToolPlace;
  /** What it reads on stdin, for a script in a step's place. With none, its stdin is empty. */
  input?: string;
}

/** The files under a folder, and the folders under it that the list left out. */
export interface Listed {
  /** The path under the folder of each file in it, and in each folder under it that it read. */
  files: string[];
  /** Why the list left out each folder that it couldn't read, each a sentence. */
  unread: string[];
}

/** The output of one node, as its run gives it. */
export interface NodeOutput {
  /** Keeps what the node's tool printed next. */
  add(text: string): void;
  /**
   * Waits until all of it is kept.
   *
   * @throws Error When it can't keep the output, which says why.
   */
  end(): Promise<void>;
}

/** The words for each thing that goes wrong in a run, which a caller can give in its own language. */
export interface ToolWords {
  /** Says that the node names its tool by no full path. */
  notFullPath(given: { program: string }): string;
  /** Says that Windows has no `/bin/sh`, which a node names as its tool or runs through. */
  noShell(given: { program: string }): string;
  /** Says that the folder that the tool runs in is not there, or does not open. */
  noFolder(given: { program: string; folder: string; reason: string }): string;
  /** Says that the path that the tool runs in is no folder. */
  notAFolder(given: { folder: string }): string;
  /** Says that the system did not start the tool, and why. */
  notStarted(given: { program: string; reason: string }): string;
  /** Says that a signal ended the tool. */
  signal(given: { program: string; signal: string }): string;
  /** Says that the tool still runs after the caller stopped it. */
  unstopped(given: { program: string; reason: string }): string;
  /** Says that the run leaves out the files of a folder that it can not read. */
  unlisted(given: { folder: string; reason: string }): string;
  /** Says that what a script printed is no output artifact. */
  printed(given: { script: string; reason: string }): string;
  /** Says that the file of an output artifact does not read as one. */
  artifact(given: { file: string; reason: string }): string;
  /** Says that the person stopped the run. */
  stopped(): string;
  /** Says that the run went over the time limit of the node. */
  timedOut(given: { minutes: number }): string;
}

/** The words of the command line. */
export const TOOL_WORDS: ToolWords = {
  notFullPath: ({ program }) => `A tool runs only by its full path, so ${program} did not run.`,
  noShell: ({ program }) =>
    `Windows has no ${program}, so the node did not run. Where shell is on, turn it off. Then give a tool of Windows by its full path. cmd.exe does not take the place of ${program}, since it can read the name of a file as a command.`,
  noFolder: ({ program, folder, reason }) => `${program} can't run in ${folder}: ${reason}`,
  notAFolder: ({ folder }) => `${folder} is a file, not a folder.`,
  notStarted: ({ program, reason }) => `${program} did not start: ${reason}`,
  signal: ({ program, signal }) => `${program} stopped on the signal ${signal}.`,
  unstopped: ({ program, reason }) => `${program} did not stop: ${reason}`,
  unlisted: ({ folder, reason }) => `The files of ${folder} are left out: ${reason}`,
  printed: ({ script, reason }) =>
    `${script} printed no output artifact, so the node did not run its tool. ${reason}`,
  artifact: ({ file, reason }) =>
    `The node has no output artifact, as ${file} gives none. ${reason}`,
  stopped: () => 'A stop ended the node.',
  timedOut: ({ minutes }) => `The node ran past its time limit of ${minutes} minutes.`,
};

/** What runs a tool, and reaches the files that it leaves. */
export interface ToolRunner {
  /**
   * Runs a tool, and gives how it ended. What it prints, and why it did not start, goes to
   * `output`. `stop` ends the run, which then fails, with the stop's reason.
   */
  run(call: ToolCall, stop: AbortSignal, output: ToolOutput): Promise<ToolEnd>;
  /** The files under a folder, and why it left out each folder under it that it couldn't read. */
  list(folder: string): Promise<Listed>;
  /** A file's text. */
  read(file: string): Promise<string>;
  /** The words for what goes wrong. */
  words: ToolWords;
}

/** What the run of a chain of nodes needs: the tools, a place for each node's output, and projects. */
export interface ChainTools extends ToolRunner {
  /** Does what a node needs, by its ID, right before its tool runs. */
  ready?: (id: string) => Promise<void>;
  /** Starts a node, by its ID, and gives the place that its output goes to. */
  output(id: string): NodeOutput;
  /**
   * Makes the project of a Make Project node from Markdown files under the output folder. With none,
   * a chain passes each Make Project node on without a run.
   *
   * @throws Error What stops the run, which then changes nothing.
   */
  makeProject?: (
    settings: NodeSettings<'make-project'>,
    files: readonly string[],
    outputFolder: string,
  ) => Promise<MadeProject>;
}

/** What to tell a person went wrong: an error's own words, without its class name. */
export function reasonOf(failed: unknown): string {
  return failed instanceof Error ? failed.message : String(failed);
}
