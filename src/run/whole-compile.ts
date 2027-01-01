/**
 * The run of a project's whole compile, with the tools of its graph: the pre-process nodes and the
 * scripts in a step's place, then Write, then the post nodes. A compile runs them on the project and
 * its output folder. The uncompile, and a compile that writes nothing, run them on copies: the
 * project's copy, and Write's files, are in a folder of the run. The caller gives what runs a tool,
 * so the library itself starts none.
 */
import * as path from 'pathe';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import {
  openInMemory,
  readModel,
  readScriptOutput,
  stepOutput,
  targetFileField,
} from 'scriv-tools';
import type {
  CompileOptions,
  CompileOutput,
  FormatRequest,
  StepScriptOutput,
  WrittenFile,
} from 'scriv-tools';
import type { ScriptRun } from '../compile/chain-path.ts';
import { checkSteps, scriptsIn } from '../compile/planned-steps.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { readGrimSpecGraph } from '../graph/grimspec-graph.ts';
import { currentGraph } from '../graph/kept-graph.ts';
import { withToolSettings } from '../graph/change-graph.ts';
import { scrivenerGraph } from '../graph/scrivener-graph.ts';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import { refuseOpen } from './chain-tools.ts';
import { refuseLinkedScripts } from './named-scripts.ts';
import type { CommittedReader } from './output-files.ts';
import { runPreNodes } from './run-chain.ts';
import type { SavedCompile } from './run-chain.ts';
import { filesOf } from './run-folder.ts';
import type { RunMark } from './run-folder.ts';
import { canChange, guardedCopies, inPlaceFolder, onCopies, realFolder } from './run-places.ts';
import { filesUnder, placeIn, refuseFailed, scripted, toolsOf, watched } from './run-state.ts';
import type { Run } from './run-state.ts';
import type { KnownFile } from './node-files.ts';
import type { ProjectCopy } from './project-copy.ts';
import { makesProject, runsBeforePosts, toolNodes } from './tool-nodes.ts';
import type { ChainTools, ToolRunner } from './tools.ts';
import { finished, wrote } from './write-files.ts';

/** One of the two chains of a run: the nodes before the compile, or those after Write. */
export interface ToolChain {
  /** Which nodes it starts. */
  starts: 'pre' | 'post';
  /** The graph as the project keeps it, whose tools these are, by their real paths also on copies. */
  graph: CompileGraph;
  /** Where the run saves, by the paths that the tools get, with each file that Write wrote so far. */
  saved: SavedCompile;
  /** The copies that the tools get in place of the real files, as they are when it is called. */
  copy: () => ProjectCopy;
}

/** What the run of the whole compile needs. */
export interface WholeCompileInput {
  /** The project, whose files in memory the run brings up to what the tools change. */
  model: GrimSpecModel;
  /**
   * The compile format, by its name, file name or path, alone or with the file type. With none, that of
   * the last compile.
   */
  format?: string | FormatRequest | undefined;
  /** What the compile takes besides its model. */
  options?: CompileOptions;
  /** The full path that the compile really writes to: a file, or a folder for many files. */
  output: string;
  /** The files of the computer, where the run's folder goes. */
  fileSystem: FileCalls;
  /**
   * The compile writes many files, in the folder that `output` names. With none, it does where the
   * project has a TargetFile field.
   */
  toFolder?: boolean;
  /**
   * Runs the tools on the project itself and on `output`, with what writes a compiled file there.
   * With none, they run on copies.
   */
  inPlace?: {
    /** Writes one file whole, with the folders that it is in, and says whether it did or the file stays. */
    write(file: string, content: string | Uint8Array): Promise<boolean>;
    /**
     * Hears by which bytes the project knows a written file, once the post nodes ended, also where one
     * failed.
     */
    left?(file: string, known: KnownFile): void;
  };
  /**
   * The model is the project as git last committed it. A read of a script that the commit holds as a
   * link says so, and a link in the project as it is now is no matter.
   */
  committed?: boolean;
  /**
   * Reads a file as git last committed it, for the copies of the files that the nodes name. With none,
   * they come from the disk.
   */
  committedFile?: CommittedReader | undefined;
  /** What runs a tool, and what makes the project of a Make Project node. With none, no node makes one. */
  tools: ToolRunner & Pick<ChainTools, 'makeProject'>;
  /**
   * Gives the tools of one chain, right before its first node, such as once a person allows them.
   * What each node prints also goes to their `output`. With none, `tools` run each chain. An error
   * stops the run.
   */
  toolsFor?: (chain: ToolChain) => Promise<ChainTools>;
  /**
   * Gives the tools of a script in a step's place, right before the script runs, as `toolsFor` does for
   * a chain. With none, `tools` run it.
   */
  scriptTools?: (asked: Omit<ToolChain, 'starts'>) => Promise<ChainTools>;
  /**
   * Hears that the graph runs a tool, with the graph, before the run makes a copy or changes a file. An
   * error ends the run there.
   */
  beforeTools?: (graph: CompileGraph) => Promise<void> | void;
  /** A person's stop, which ends the run. */
  stop: AbortSignal;
  /**
   * Takes each line that a person should know of the run: a node whose artifact's file gives none, and
   * the folder of the run, where it can't be removed. On copies, also what each node gets a copy of.
   */
  warn: (line: string) => void;
  /** Takes the line of each real file that changed while tools ran on copies. With none, `warn` does. */
  realChange?: (line: string) => void;
  /** What marks the folder of the copies, for a program that removes the folders of its ended runs. */
  mark?: RunMark;
}

/** The files as the whole compile wrote them, by the paths that they really have. */
export interface WholeFiles {
  /** The text of each compiled file. */
  texts: Map<string, string>;
  /** The text of each Markdown file that the tools made besides. */
  made: Map<string, string>;
  /** The full path of the script in Write's place, if there is one. */
  writeScript?: string;
}

/** A whole compile under way, up to Write. */
export interface StartedCompile {
  /** The project as the pre-process nodes and the scripts left it. */
  model: GrimSpecModel;
  /** What each of them gave, by its node's ID, for the order of the graph. */
  runs: ReadonlyMap<string, ScriptRun | StepScriptOutput>;
  /**
   * Writes the compiled files in the run's folder, and runs the post nodes on them.
   *
   * @param files - Write's text of each file, by the path that it really has.
   * @throws CompileGraphError When a tool fails where the path stops, with what it printed.
   */
  finish(files: readonly WrittenFile[]): Promise<WholeFiles>;
  /**
   * Writes the compiled files, or runs the script in Write's place, and runs the post nodes on them.
   *
   * @param files - The compiled files, by the paths that they really have.
   * @returns Write's files as the tools after it left them. In place, a file that a tool took away is
   *   not one of them.
   * @throws CompileGraphError When a tool fails where the path stops, with what it printed,
   *   or when a tool leaves no copy of a file.
   */
  write(files: readonly CompileOutput[]): Promise<CompileOutput[]>;
  /** Removes the run's folder. Where it can't, it warns, and never fails. */
  remove(): Promise<void>;
}

/** The graph that the project's `.grimspec` keeps, with the boxes that the project has now. */
async function graphOf(model: GrimSpecModel): Promise<CompileGraph | undefined> {
  const kept = await readGrimSpecGraph(model.project);
  return kept && currentGraph(kept, await scrivenerGraph(model)).graph;
}

/**
 * Reads the copy of the project back into the project in memory, which the tools may have changed,
 * and the project's model again.
 */
async function readBack(run: Run): Promise<GrimSpecModel> {
  const { project } = run.model;
  const { dir, files, grimspec } = project;
  const there = new Set(
    (await filesUnder(run, run.folder.project)).map((file) => path.join(dir, file)),
  );
  for (const file of filesOf(project).filter((each) => !there.has(each))) {
    files.takeIn(file, undefined);
  }
  for (const file of there) {
    const copy = path.join(run.folder.project, path.relative(dir, file));
    files.takeIn(file, await run.fileSystem.readFile(copy));
  }
  const read = await readModel(await openInMemory(dir, files), run.format);
  return { ...read, project: { ...project, ...read.project, files, grimspec } };
}

/** Runs the pre-process nodes on the copy of the project, and gives the project as they left it. */
async function preProcessed(run: Run, graph: CompileGraph): Promise<GrimSpecModel> {
  const { tools, printed } = await toolsOf(run, 'pre', []);
  const chain = await runPreNodes(graph, placeIn(run), tools, run.stop);
  refuseFailed(run, graph, chain, printed);
  for (const [id, { exitCode, artifact }] of Object.entries(chain.nodes)) {
    run.runs.set(id, { exitCode, ...(artifact === undefined ? {} : { artifact }) });
  }
  return printed.size === 0 ? run.model : await readBack(run);
}

/**
 * Runs the script of each step before Write, on the project as the script before it left it. A
 * script in Write's place changes no text of the compile, so it counts as one that has written no
 * files, until `finish` runs it.
 */
async function runScripts(run: Run, graph: CompileGraph): Promise<void> {
  for (const step of scriptsIn(graph)) {
    if (step.type === 'write') {
      run.runs.set(step.id, stepOutput({ written: [] }));
    } else {
      run.runs.set(step.id, readScriptOutput(step, await scripted(run, graph, step)));
      run.model = await readBack(run);
    }
  }
}

/**
 * Checks that the whole compile of a project can start on copies, and runs no tool.
 *
 * @param input - The project, and the folder that it really compiles to.
 * @param postsToo - Whether the run goes on to the post nodes.
 * @throws CompileGraphError When the graph bypasses a step that the compile can't skip, or a
 *   node leads to the project's own files.
 */
export async function checkOnCopies(
  { model, output, fileSystem }: Pick<WholeCompileInput, 'model' | 'output' | 'fileSystem'>,
  postsToo: boolean,
): Promise<void> {
  const graph = (await graphOf(model))!;
  checkSteps(graph, model.project);
  const nodes = toolNodes(graph);
  if (postsToo || nodes.some((node) => runsBeforePosts(graph, node))) {
    await guardedCopies({ output, toFolder: true, fileSystem }, model.project, nodes);
  }
}

/**
 * Starts the run of a project's whole compile: it runs the pre-process nodes and the script of each
 * step before Write. `finish` or `write` then writes the files and runs the post nodes. The caller
 * removes the run's folder with `remove`, whether or not they fail.
 *
 * @param input - The project, where it really compiles to, and what runs a tool.
 * @returns The run, or none where the graph runs no tool.
 * @throws CompileGraphError When the graph bypasses a step that the compile can't skip, or a
 *   tool fails where the path stops. On copies, also when a node leads to the project's own files. In
 *   place, also when Scrivener has the project open and a tool is given it.
 * @example
 * ```ts
 * const run = await startWholeCompile({ model, output, fileSystem, tools, stop });
 * ```
 */
export async function startWholeCompile(
  input: WholeCompileInput,
): Promise<StartedCompile | undefined> {
  const { model, inPlace, fileSystem } = input;
  const graph = await graphOf(model);
  const nodes = graph === undefined ? [] : toolNodes(graph);
  if (graph === undefined || (nodes.length === 0 && !(inPlace && makesProject(graph)))) {
    return undefined;
  }
  await input.beforeTools?.(graph);
  checkSteps(graph, model.project);
  if (!input.committed) {
    await refuseLinkedScripts(nodes, model.project.grimspec, fileSystem);
  }
  const { toFolder = targetFileField(model.project) !== undefined } = input;
  const real = realFolder({ ...input, toFolder });
  if (
    inPlace !== undefined &&
    (await canChange(
      graph,
      { project: model.project.dir, output: real, grimspec: model.project.grimspec },
      fileSystem,
    ))
  ) {
    await refuseOpen(model.project);
  }
  const where =
    inPlace === undefined
      ? await onCopies({ ...input, toFolder }, nodes)
      : { folder: await inPlaceFolder(model, real, fileSystem) };
  const run: Run = { ...input, ...where, graph, toFolder, runs: new Map() };
  const led = 'copies' in where ? withToolSettings(graph, where.copies.nodes) : graph;
  try {
    if (nodes.some((node) => runsBeforePosts(led, node))) {
      await watched(run, [], async () => {
        run.model = await preProcessed(run, led);
        await runScripts(run, led);
      });
    }
  } catch (failed) {
    await run.folder.remove();
    throw failed;
  }
  return {
    model: run.model,
    runs: run.runs,
    finish: (files) => finished(run, led, files),
    write: (files) => wrote(run, led, files),
    remove: () => run.folder.remove(),
  };
}
