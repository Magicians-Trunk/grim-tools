/**
 * The base of an uncompile: the order of the whole compile that the graph of a project gives, with the
 * tools of the graph on copies. The caller gives what runs a tool and the file system, so a program
 * with no command line can uncompile too.
 */
import * as path from 'pathe';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { isThere, SCRIVENER_ORDER_READER } from 'scriv-tools';
import type {
  CompileOptions,
  FileReads,
  FormatRequest,
  OrderReader,
  ScrivenerModel,
  SuffixFiles,
  WholeCompile,
  WrittenFile,
} from 'scriv-tools';
import type { Runs } from '../compile/chain-path.ts';
import { inKeptOrder, keptSource, markdownStyleIn } from '../compile/kept-order.ts';
import { GraphFaultsError, grimSpecGraphFile } from '../graph/grimspec-graph.ts';
import type { GoneBox } from '../graph/kept-graph.ts';
import { keptSuffixFiles } from '../grimspec/feature-files.ts';
import { inGrimSpec } from '../grimspec/grimspec-project.ts';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import { scriptsIn } from '../grimspec/kept-scripts.ts';
import { COMPILE_CHOICES_FILE } from '../grimspec/preview-place.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import { committedReader } from './committed-file.ts';
import { runEnded } from './run-places.ts';
import { startWholeCompile } from './whole-compile.ts';
import type { StartedCompile, WholeCompileInput } from './whole-compile.ts';

/** A stop on a last commit that holds the project and not its compile graph. */
export class UncommittedGraphError extends Error {
  /** The project's `.scriv` folder. */
  readonly scriv: string;
  /** The graph's file. */
  readonly file: string;

  constructor(scriv: string, file: string) {
    super(
      `The last commit of ${scriv} does not hold its compile graph, ${file}. The files are compared with the compile at that commit, in the order of the graph. Keep the .grimspec in the git repository of the .scriv, and commit the graph.`,
    );
    this.scriv = scriv;
    this.file = file;
  }
}

/** The run of a graph's tools on copies, for the whole compile of one project. */
interface WholeRun {
  /** Runs the tools before Write, and gives the project as they left it. */
  start(
    model: GrimSpecModel,
    options: CompileOptions,
    target: Pick<WholeCompileInput, 'output' | 'committed'> & { inPlace: false },
  ): Promise<GrimSpecModel>;
  /** What each of those tools gave. None before `start`, or with no tool. */
  runs(): Runs | undefined;
  /** Runs the tools after Write on its files, and gives the text of what they left. */
  finish(files: readonly WrittenFile[]): Promise<WholeCompile | undefined>;
  /** A run of its own for one more compile, in another compile format or file type. */
  again(format: FormatRequest): WholeRun;
  /** A person's stop of the run. */
  stop: AbortSignal;
}

/** What the order of a whole compile goes by. */
interface WholeOrderInput extends Record<keyof ProjectPlace, string> {
  /** The full path of the file or the folder that the project compiles to. */
  output: string;
  /** The file system that holds the project and its `.grimspec`. */
  fileSystem: FileCalls;
  /** The language and region of the compile where the graph keeps none. */
  language?: string | undefined;
  /** The run of the graph's tools. */
  run: WholeRun;
  /** The run starts no tool, so the order leaves out the pre-process nodes and the scripts. */
  isTrial?: boolean;
  /** Takes the boxes of the graph whose section type, layout or style is gone. */
  warnGone: (gone: readonly GoneBox[]) => void;
}

/**
 * Which files of a compile to many files end with the Document suffix, as the `.grimspec` of a
 * project keeps it in these files.
 */
export const suffixIn = (
  reads: FileReads,
  { scriv, grimspec }: Record<keyof ProjectPlace, string>,
): Promise<SuffixFiles> => keptSuffixFiles(reads, path.join(grimspec, path.basename(scriv)));

/** Does the work on the project of the last commit, and says of a fault of its graph that it is there. */
async function onLastCommit<Result>(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    throw error instanceof GraphFaultsError
      ? new GraphFaultsError(error.file, error.faults, true)
      : error;
  }
}

/** The order of the whole compile that the graph of a `.grimspec` gives, for an uncompile. */
export function wholeOrder(given: WholeOrderInput): OrderReader {
  const { scriv, grimspec, output, fileSystem, language, run, isTrial, warnGone } = given;
  const file = grimSpecGraphFile({ grimspec })!;
  const inOrder = (model: ScrivenerModel) =>
    inKeptOrder({ ...model, language }, grimspec, warnGone, run.runs(), isTrial);
  return {
    files: [file, path.join(grimspec, COMPILE_CHOICES_FILE), scriptsIn(grimspec)],
    source: keptSource(grimspec),
    markdownStyle: ({ files }) => markdownStyleIn(files.promises, { scriv, grimspec }),
    suffixFiles: ({ files }) => suffixIn(files.promises, { scriv, grimspec }),
    ordered: inOrder,
    committed: async (model, options) => {
      const beside = path.dirname(model.project.dir) !== grimspec;
      const { promises } = model.project.files;
      if (beside && (await isThere(fileSystem, file)) && !(await isThere(promises, file))) {
        throw new UncommittedGraphError(scriv, file);
      }
      const target = { output, inPlace: false, committed: true } as const;
      return await onLastCommit(async () =>
        inOrder(await run.start(inGrimSpec(model, grimspec), options, target)),
      );
    },
    whole: (_committed, files) => run.finish(files),
    again: (asked) => wholeOrder({ ...given, run: run.again(asked), warnGone: () => {} }),
    stop: run.stop,
  };
}

/** What an uncompile by the graph of a project needs. */
export interface UncompileOrderInput
  extends
    ProjectPlace,
    Pick<
      WholeCompileInput,
      | 'output'
      | 'fileSystem'
      | 'tools'
      | 'toolsFor'
      | 'beforeTools'
      | 'stop'
      | 'warn'
      | 'realChange'
      | 'mark'
    > {
  /** The compile format and the file type of the compile. By default, those of the last compile. */
  asked?: FormatRequest;
  /**
   * The language and region of the dates and the number words where the graph keeps none, as the caller
   * compiles. By default, the one that this program runs in.
   */
  language?: string | undefined;
  /** Takes the boxes of the graph whose section type, layout or style is gone. By default, none does. */
  warnGone?: (gone: readonly GoneBox[]) => void;
}

/** The order of an uncompile, and the end of its runs. */
export interface UncompileOrder {
  /** What `readUncompile` and `folderDrift` of scriv-tools take as their order. */
  order: OrderReader;
  /** Removes the copies that a run cut short left. It has to follow each use, also one that fails. */
  end: () => Promise<void>;
}

/** The runs of the tools for one uncompile, which start nothing until its order asks. */
function wholeRuns(input: UncompileOrderInput) {
  const { fileSystem, stop } = input;
  const started: StartedCompile[] = [];

  function refuseStopped(): void {
    if (stop.aborted) {
      throw runEnded(false, 'a stop ended it');
    }
  }

  function runFor(format: FormatRequest | undefined): WholeRun {
    let run: StartedCompile | undefined;
    return {
      stop,
      again: runFor,
      runs: () => run?.runs,
      async start(model, options, { output }) {
        refuseStopped();
        run = await startWholeCompile({
          ...input,
          model,
          format,
          options,
          output,
          committed: true,
          committedFile: committedReader(fileSystem),
        });
        if (run === undefined) {
          return model;
        }
        started.push(run);
        return run.model;
      },
      async finish(files) {
        const left = await run?.finish(files);
        refuseStopped();
        return left;
      },
    };
  }

  async function end(): Promise<void> {
    for (const run of started.splice(0)) {
      await run.remove();
    }
  }

  return { first: runFor(input.asked), end };
}

/**
 * The order that an uncompile of a project goes by: that of the compile graph of its `.grimspec`, with
 * the tools of the graph on copies, or Scrivener's with no `.grimspec`.
 *
 * @param input - The project, the folder of the compiled files, and what runs a tool.
 * @returns The order, for `readUncompile` or `folderDrift` of scriv-tools, and the end of its runs.
 * @example
 * ```ts
 * const { order, end } = uncompileOrder({ scriv, grimspec, output, fileSystem, tools, stop, warn });
 * try {
 *   const drift = await folderDrift({ project: scriv, output, fileSystem, order });
 * } finally {
 *   await end();
 * }
 * ```
 */
export function uncompileOrder(input: UncompileOrderInput): UncompileOrder {
  const { scriv, grimspec, output, fileSystem, language, warnGone = () => {} } = input;
  if (grimspec === undefined) {
    return { order: SCRIVENER_ORDER_READER, end: async () => {} };
  }
  const { first, end } = wholeRuns(input);
  return {
    order: wholeOrder({ scriv, grimspec, output, fileSystem, language, run: first, warnGone }),
    end,
  };
}
