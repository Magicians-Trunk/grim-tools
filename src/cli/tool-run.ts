/**
 * The run of the person's tools for the commands that run the whole compile. `project compile` runs
 * them on the project, or on copies where it writes nothing. `project uncompile` runs them on copies
 * of the project as git last committed it. Ctrl+C ends the tool under way, and then the command.
 */
import { hostname } from 'node:os';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import { machineDevice, openProject } from 'scriv-tools';
import type {
  CompileOptions,
  CompileOutput,
  FormatRequest,
  ReadingAnswers,
  WrittenFile,
} from 'scriv-tools';
import { looksInChild } from 'scriv-tools/cli';
import type { WholeCompile, WriteOne } from 'scriv-tools/cli';
import { personStop, personTools } from './person-stop.ts';
import type { PersonStop } from './person-stop.ts';
import type { AskedRun, ToolConsent } from './tool-consent.ts';
import { leftOutText } from './tool-question.ts';
import type { TrialOption } from './tool-question.ts';
import { makeProject } from '../compile/make-project.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import { committedReader } from '../run/committed-file.ts';
import { removeEndedRuns } from '../run/run-folder.ts';
import type { RunMark } from '../run/run-folder.ts';
import { afterRealChange, realFolder, runEnded } from '../run/run-places.ts';
import { BEFORE_POSTS } from '../run/own-tools.ts';
import type { OwnTool } from '../run/own-tools.ts';
import type { ChainTools, ToolRunner } from '../run/tools.ts';
import { startWholeCompile } from '../run/whole-compile.ts';
import type { StartedCompile, ToolChain, WholeCompileInput } from '../run/whole-compile.ts';

/** Where the compile goes. */
interface ToolRunTarget extends Pick<WholeCompileInput, 'toFolder' | 'committed'> {
  /** The full path that the project compiles to. */
  output: string;
  /** Runs the tools on the project itself and its real output, and not on copies. */
  inPlace: boolean;
  /** Writes a file of the real output, and says whether it did. Only a run in place has one. */
  write?: WriteOne;
}

/** The run of the tools for one command. */
export interface ToolRun {
  /** Runs the tools before Write, and gives the project as they left it. */
  start(
    model: GrimSpecModel,
    options: CompileOptions,
    target: ToolRunTarget,
  ): Promise<GrimSpecModel>;
  /** What each of those tools gave, for the order of the graph. None before `start`, or with no tool. */
  runs(): StartedCompile['runs'] | undefined;
  /** Runs the tools after Write on its files, and gives the text of what they left. */
  finish(files: readonly WrittenFile[]): Promise<WholeCompile | undefined>;
  /** Writes the compiled files, runs the tools after Write, and gives Write's files as they left them. */
  write(files: readonly CompileOutput[]): Promise<CompileOutput[]>;
  /**
   * Ends the run before Write, where the command goes on with no tool after it.
   *
   * @throws CompileGraphError When a person's stop came since the start.
   */
  close(): Promise<void>;
  /** Removes the copies, where a command stops before the tools after Write, and those of each `again`. */
  end(): Promise<void>;
  /** A run of its own for one more compile, in another compile format or file type. */
  again(format: FormatRequest): ToolRun;
  /** A person's stop of the run. */
  stop: AbortSignal;
}

/** What a command said of its runs, over all of them. */
export class Told {
  private readonly lines = new Set<string>();
  /** A tool on copies changed a real file. */
  realChanged = false;

  /** Prints a line on stderr, once. */
  readonly warn = (line: string): void => {
    if (!this.lines.has(line)) {
      this.lines.add(line);
      process.stderr.write(`${line}\n`);
    }
  };

  /** Prints the line of a real file that changed. */
  readonly realChange = (line: string): void => {
    this.realChanged = true;
    this.warn(line);
  };

  /**
   * Names the tools that a trial leaves out, where there are any.
   *
   * @param option - The option that makes the command a trial.
   * @param tools - The tools.
   * @param unknown - What of the result is not known without them, as sentences.
   */
  leftOut(option: TrialOption, tools: readonly OwnTool[], unknown: string): void {
    if (tools.length > 0) {
      this.warn(leftOutText(option, tools, unknown));
    }
  }

  /** The exit code of the command: that of a check that failed, where a real file changed. */
  exitOf(exit: ExitCode): ExitCode {
    return this.realChanged && exit === EXIT.done ? EXIT.difference : exit;
  }
}

/** The command line, as the mark of a run names it. */
const APP = 'grim-tools';

/** Whether a process has ended. One that this process may not signal has not. */
function isGone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (failed) {
    return Reflect.get(Object(failed), 'code') === 'ESRCH';
  }
}

/** Whether a run is one of the command line's on this computer, and has ended. */
const isEnded = ({ app, pid, host }: RunMark) => app === APP && host === hostname() && isGone(pid);

/** The readings that a command line gives to the Make Project nodes, and each that found its place. */
export class GivenReadings {
  private readonly placesRead = new Set<string>();
  /** The reading of each place, by the place's ID. */
  readonly readings: ReadingAnswers;

  constructor(readings: ReadingAnswers = new Map()) {
    this.readings = readings;
  }

  /** Keeps the readings that a node found the place of. */
  readonly found = (ids: readonly string[]): void => ids.forEach((id) => this.placesRead.add(id));

  /** What to say of each reading that no node found a place for. */
  unread(): string[] {
    return [...this.readings.keys()]
      .filter((id) => !this.placesRead.has(id))
      .map(
        (id) =>
          `No Make Project node took a file in with the place ${id}, so its --reading did nothing.`,
      );
  }
}

/** Makes the project of a Make Project node, from the project that a compile reads. */
const projectMaker =
  (
    { dir, grimspec }: GrimSpecModel['project'],
    given: GivenReadings,
  ): NonNullable<ChainTools['makeProject']> =>
  async (settings, files, outputFolder) => {
    const made = await makeProject({
      settings,
      files,
      outputFolder,
      source: await openProject(dir, disk),
      grimspec,
      fileSystem: disk,
      readings: given.readings,
      device: await machineDevice(),
      looksOutside: looksInChild(),
    });
    given.found(made.placesRead);
    return made;
  };

/** What runs the tools. In place, it also makes the projects of the Make Project nodes. */
function runnerFor(
  person: PersonStop,
  project: GrimSpecModel['project'],
  inPlace: boolean,
  given: GivenReadings,
): ToolRunner & Pick<ChainTools, 'makeProject'> {
  const runner = personTools(person);
  return inPlace ? { ...runner, makeProject: projectMaker(project, given) } : runner;
}

/** Removes the folders of the runs that ended and left them. */
async function removeLeftRuns(grimspec: string): Promise<void> {
  // aislop-ignore-next-line ai-slop/hidden-fallback -- the next run tries again
  await removeEndedRuns(grimspec, disk, isEnded).catch(() => {});
}

/** What a run on the project itself writes with: nothing where the command gives no way to write. */
const inPlaceBy = (
  write: WriteOne | undefined,
  all: () => readonly string[],
  left: NonNullable<WholeCompileInput['inPlace']>['left'],
): Pick<WholeCompileInput, 'inPlace'> =>
  write
    ? {
        inPlace: {
          write: (file, content) => write({ file, content }, all()),
          ...(left && { left }),
        },
      }
    : {};

/** What gives a run its tools, each once the person lets it run. */
function askedTools(
  { project }: GrimSpecModel,
  { inPlace, output, committed = false, toFolder = false }: ToolRunTarget,
  tools: ToolRunner,
  consent: ToolConsent,
): Pick<WholeCompileInput, 'beforeTools' | 'toolsFor' | 'scriptTools'> {
  const chain = { ...tools, output: () => ({ add() {}, end: async () => {} }) };
  const place = {
    scriv: project.dir,
    // Only a `.grimspec` keeps a graph.
    grimspec: project.grimspec!,
    around: 'compile',
    isOnCopies: !inPlace,
    isCommitted: committed,
  } as const;
  const asked = ({ graph, saved, copy }: Omit<ToolChain, 'starts'>): AskedRun => ({
    ...place,
    graph,
    saved,
    ...(inPlace ? {} : { copy }),
    hasChanged: inPlace,
  });
  /** In place, a tool can change the project, so the question about each tool comes before the first. */
  async function allowAll(graph: CompileGraph): Promise<void> {
    const outputFolder = realFolder({ output, toFolder });
    const saved = { outputFolder, savedAs: output, written: [], toFolder };
    await consent.allow({ ...place, graph, saved, hasChanged: false }, tools);
  }
  return {
    ...(inPlace ? { beforeTools: allowAll } : {}),
    async toolsFor({ starts, ...given }) {
      await consent.allow(asked(given), tools, starts === 'pre' ? BEFORE_POSTS : ['post']);
      return await consent.guarded(asked(given), chain);
    },
    scriptTools: (given) => consent.guarded(asked(given), chain),
  };
}

/**
 * The run of the tools for one command, which starts nothing until the command asks.
 *
 * @param format - The compile format, by its name, file name or path, and the file type. With none, that
 *   of the last compile.
 * @param consent - Asks the person before the tools run.
 * @param told - What the command said already, over all its runs.
 * @param given - The readings that the command line gives to the Make Project nodes.
 * @param left - Hears by which bytes the project knows each file that the run wrote, also where a node failed.
 */
export function toolRun(
  format: FormatRequest,
  consent: ToolConsent,
  told: Told,
  given = new GivenReadings(),
  left?: NonNullable<WholeCompileInput['inPlace']>['left'],
): ToolRun {
  const person = personStop();
  let started: StartedCompile | undefined;
  let removed = false;
  let onProject = false;
  /** The path of each file that the run writes, once it is about to. */
  let all: readonly string[] = [];
  const more: ToolRun[] = [];
  async function end(): Promise<void> {
    for (const run of more) {
      await run.end();
    }
    if (!removed) {
      removed = true;
      await started?.remove();
    }
    person.leave();
  }
  // A signal that came while no tool ran, or while the copies went, ends the command here.
  function refuseEnded(): void {
    if (person.stop.aborted) {
      const stopped = runEnded(onProject, 'a stop ended the command');
      throw told.realChanged ? afterRealChange(stopped) : stopped;
    }
  }
  async function ended<Result>(work: Promise<Result> | undefined): Promise<Result | undefined> {
    try {
      const result = await work;
      await end();
      refuseEnded();
      return result;
    } finally {
      await end();
    }
  }
  function again(asked: FormatRequest): ToolRun {
    const run = toolRun(asked, consent, told, given);
    more.push(run);
    return run;
  }
  return {
    end,
    again,
    stop: person.stop,
    close: () => ended(undefined),
    runs: () => started?.runs,
    async start(model, options, asked) {
      const { inPlace, write, ...target } = asked;
      onProject = inPlace;
      person.listen();
      const tools = runnerFor(person, model.project, inPlace, given);
      if (!inPlace) {
        await removeLeftRuns(model.project.grimspec!);
      }
      started = await startWholeCompile({
        model,
        format,
        options,
        ...target,
        ...inPlaceBy(write, () => all, left),
        fileSystem: disk,
        tools,
        ...askedTools(model, asked, tools, consent),
        stop: person.stop,
        ...(target.committed ? { committedFile: committedReader(disk) } : {}),
        warn: told.warn,
        realChange: told.realChange,
        mark: { app: APP, pid: process.pid, host: hostname() },
      });
      if (started === undefined) {
        await end();
        refuseEnded();
      }
      return started?.model ?? model;
    },
    finish: (files) => ended(started?.finish(files)),
    write: async (files) => {
      all = files.map(({ file }) => file);
      return (await ended(started!.write(files)))!;
    },
  };
}
