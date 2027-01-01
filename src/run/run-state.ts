/** What the parts of a whole compile's run share: where it has got to, how it ends, and its scripts. */
import * as path from 'pathe';
import { readScriptOutput, stateBefore } from 'scriv-tools';
import type { StepScriptOutput } from 'scriv-tools';
import type { ScriptRun } from '../compile/chain-path.ts';
import { compiledBy } from '../compile/graph-order.ts';
import type { ScriptedStep } from '../compile/planned-steps.ts';
import { stepInput } from '../compile/step-scripts.ts';
import { SUCCESS_EXIT_CODE } from '../graph/branches.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { postProgram, postRuns } from '../graph/post-arguments.ts';
import { chainTools } from './chain-tools.ts';
import type { ChainRun, SavedCompile } from './run-chain.ts';
import type { RunFolder } from './run-folder.ts';
import { realFolder, runEnded } from './run-places.ts';
import { toolNodes } from './tool-nodes.ts';
import type { FileCopies } from './file-copies.ts';
import { watchedCopies } from './watched-copies.ts';
import type { ToolChain, WholeCompileInput } from './whole-compile.ts';

/** A run under way: what it was given, where it works, and what it has so far. */
export interface Run extends WholeCompileInput {
  folder: RunFolder;
  /** The compile writes many files in a folder. */
  toFolder: boolean;
  /** The graph as the project keeps it, by which a person allows the tools. */
  graph: CompileGraph;
  runs: Map<string, ScriptRun | StepScriptOutput>;
  /** The copies of the real files that the nodes name. None in place. */
  copies?: FileCopies;
}

/** The error of a tool that failed, with what it printed. */
function toolFailed(
  { inPlace, copies }: Pick<Run, 'inPlace' | 'copies'>,
  id: string,
  what: string,
  printed: string,
) {
  const said = `${copies?.failureOf(id) ?? ''} It printed:\n${printed.trimEnd()}`;
  return runEnded(inPlace !== undefined, `${what} failed`, said);
}

/** Stops once a person's stop ended the run. */
export function refuseStopped({ stop, inPlace }: Pick<Run, 'stop' | 'inPlace'>): void {
  if (stop.aborted) {
    throw runEnded(inPlace !== undefined, 'a stop ended the run of the tools');
  }
}

/**
 * Stops where a chain did, on the first node whose tool failed there. Where the chain goes on, it
 * warns of each node whose artifact's file gives none.
 */
export function refuseFailed(
  run: Pick<Run, 'stop' | 'inPlace' | 'warn' | 'copies'>,
  graph: CompileGraph,
  { nodes, stopped }: ChainRun,
  printed: ReadonlyMap<string, string>,
): void {
  refuseStopped(run);
  const failed = stopped.find((id) => nodes[id]?.exitCode !== SUCCESS_EXIT_CODE);
  if (failed !== undefined) {
    const tool = toolNodes(graph).find(({ id }) => id === failed)?.settings.tool;
    const what =
      tool === undefined
        ? `the Make Project node "${failed}"`
        : `the tool of "${failed}", ${tool},`;
    throw toolFailed(run, failed, what, printed.get(failed)!);
  }
  for (const [id, { noArtifact }] of Object.entries(nodes)) {
    if (noArtifact !== undefined) {
      run.warn(`"${id}": ${noArtifact}`);
    }
  }
}

/** Where the run's compile saves, for the placeholders. */
export function placeIn({ folder, toFolder, output }: Run): Omit<SavedCompile, 'written'> {
  return {
    project: folder.project,
    grimspec: folder.grimspec,
    outputFolder: folder.output,
    savedAs: toFolder ? folder.output : path.join(folder.output, path.basename(output)),
    toFolder,
  };
}

/** What the caller needs to give the tools of a run: the graph, where it saves, and its copies. */
const askedIn = (run: Run, written: readonly string[]): Omit<ToolChain, 'starts'> => ({
  graph: run.graph,
  saved: { ...placeIn(run), written },
  copy: () => ({
    project: run.folder.project,
    // Only a `.grimspec` keeps a graph.
    grimspec: run.folder.grimspec!,
    output: run.copies && {
      folder: run.folder.output,
      real: realFolder(run),
      files: run.copies.copied(),
      held: run.copies.held(),
    },
  }),
});

/**
 * The tools of a run's chain, from the caller where it gives those of each chain. On copies, a node
 * gets its copies right before its tool runs.
 *
 * @param run - The run.
 * @param starts - Which nodes the chain starts.
 * @param written - The full path of each file that Write wrote so far.
 */
export async function toolsOf(run: Run, starts: ToolChain['starts'], written: readonly string[]) {
  const { copies, warn } = run;
  const given = await run.toolsFor?.({ starts, ...askedIn(run, written) });
  return chainTools({
    ...run.tools,
    ...given,
    ...(copies && { ready: async (id) => (await copies.make(id)).forEach(warn) }),
  });
}

/**
 * Runs some of the tools of a run. On copies, it then names each file that the tools had no copy of and
 * can look for by themselves, and each real file that changed, whether or not a tool failed.
 *
 * @param run - The run.
 * @param compiled - The full path of each compiled file that the tools take.
 * @param work - What runs the tools.
 */
export async function watched<Result>(
  run: Run,
  compiled: readonly string[],
  work: () => Promise<Result>,
): Promise<Result> {
  const { copies, fileSystem, warn, realChange } = run;
  return copies === undefined
    ? await work()
    : await watchedCopies(
        copies,
        { fileSystem, output: realFolder(run), compiled, warn, realChange },
        work,
      );
}

/** The path of each file under a folder, from the folder. */
export async function filesUnder(run: Run, folder: string): Promise<string[]> {
  const { files, unread } = await run.tools.list(folder);
  if (unread.length > 0) {
    const why = 'the run could not read each file';
    throw runEnded(run.inPlace !== undefined, why, ` ${unread.join(' ')}`);
  }
  return files.map(path.normalize);
}

/** Runs the script in a step's place, and gives what it prints, which is the step's output. */
export async function scripted(run: Run, graph: CompileGraph, step: ScriptedStep): Promise<string> {
  const { script, id } = step;
  (await run.copies?.make(id))?.forEach(run.warn);
  const state = await stateBefore(compiledBy(run.model, graph, run.runs), id, run.options);
  const place = placeIn(run);
  const input = { ...stepInput(step, state), project: run.folder.project };
  const [args] = postRuns({ ...script, runFor: 'all-files' }, { ...place, files: [] });
  const { folder = run.folder.output, environment } = script;
  let printed = '';
  let errors = '';
  const given = await run.scriptTools?.(askedIn(run, []));
  given?.output(id);
  const { exitCode } = await (given ?? run.tools).run(
    {
      program: postProgram(script),
      args: args!,
      place: { folder, environment },
      input: JSON.stringify(input),
    },
    run.stop,
    { out: (text) => void (printed += text), err: (text) => void (errors += text) },
  );
  refuseStopped(run);
  if (exitCode !== SUCCESS_EXIT_CODE) {
    throw toolFailed(run, id, `the tool of "${id}", ${script.tool},`, `${printed}${errors}`);
  }
  // Stops on text that is not the step's output.
  readScriptOutput(step, printed);
  return printed;
}
