/**
 * The run of a chain of a person's nodes: the pre-process nodes before the compile, or the post
 * nodes after Write. It runs each node that the path through the graph gives next, one at a time,
 * and goes on along the wires that fit how its tool ended. A Make Project node makes a project
 * instead. It reaches the files and the tools only through `ChainTools`, so it runs in a browser too.
 */
import { readStepOutput, stepOutput } from 'scriv-tools';
import type { StepOutput } from 'scriv-tools';
import { forNode } from '../compile/compile-graph-error.ts';
import type { ChainNode, ScriptRun } from '../compile/chain-path.ts';
import { postPath } from '../compile/post-process.ts';
import { prePath } from '../compile/pre-process.ts';
import { SUCCESS_EXIT_CODE } from '../graph/branches.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { postProgram, postRuns } from '../graph/post-arguments.ts';
import { artifactFile, outputSetByHand, postInputFiles } from '../graph/post-inputs.ts';
import type { SavedPlace } from '../graph/post-inputs.ts';
import { MINUTE_MS } from '../graph/post-settings.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { withoutProjects } from './tool-nodes.ts';
import { reasonOf } from './tools.ts';
import type { ChainTools, EndedBy, NodeOutput, ToolEnd, ToolOutput, ToolPlace } from './tools.ts';

/** The exit code of a node that a stop ended, or that could not run its tool. */
const FAILED_EXIT_CODE = 1;

/** Where the compile saved, which the placeholders and the nodes' inputs read. */
export interface SavedCompile extends SavedPlace {
  /** The full path of the project's `.scriv` that a tool may change. */
  project?: string;
  /** The full path of the folder that keeps the scripts of the project's formats, for the tools. */
  grimspec?: string | undefined;
  /** The full path of each file that Write saved, in order. None before the compile. */
  written: readonly string[];
  /** The full path of each file that Write left, since something else changed it. No node takes one. */
  kept?: readonly string[];
  /**
   * The compile saved many files in a folder, which `savedAs` names. `<$outputname>` then names each
   * saved file, not the folder.
   */
  toFolder: boolean;
}

/** A run of a node's tool that failed. */
export interface ToolFailure {
  /** The arguments of the run. */
  args: string[];
  /** The exit code that the tool ended with. */
  exitCode: number;
}

/** How one node's run ended: its tool's exit code, and its output artifact. */
export interface NodeRun extends ScriptRun {
  /** Why a stop ended the run, when one did. */
  endedBy?: EndedBy;
  /** Why the caller couldn't keep all of the node's output, when it couldn't. */
  unwritten?: string;
  /** Each run of the tool that failed, in order. */
  failures: ToolFailure[];
  /** Why a node whose tool succeeded has no output artifact, when its artifact's file gives none. */
  noArtifact?: string;
}

/** How a chain of nodes ended. */
export interface ChainRun {
  /** The run of each node that ran, by the node's ID, in the order that they ran. */
  nodes: Record<string, NodeRun>;
  /** The IDs of the nodes where the chain stopped. */
  stopped: string[];
}

type ToolSettings = NodeSettings<'post'>;
type AnyNode = ChainNode<'pre' | 'post' | 'make-project'>;

/** Where a chain has got to, from the runs so far: the next node, and the nodes where it stops. */
type PathOf = (runs: ReadonlyMap<string, ScriptRun>) => { next?: AnyNode; stopped: string[] };

/** What the chain has made so far. */
interface Chain {
  path: PathOf;
  saved: SavedCompile;
  tools: ChainTools;
  stop: AbortSignal;
  runs: Map<string, ScriptRun>;
  outputs: Map<string, StepOutput>;
  nodes: Record<string, NodeRun>;
}

/** The run under way of one node: its stop, and the place that its output goes to. */
interface Running {
  stop: AbortSignal;
  kept: NodeOutput;
}

/** The run under way of a node with a tool, and where its tool and its scripts run. */
interface RunningTool extends Running {
  place: ToolPlace;
}

/** What a node's work gives: how it ended, and its artifact. */
type Worked = ToolEnd &
  Pick<NodeRun, 'failures' | 'noArtifact'> & { artifact: StepOutput | undefined };

/** What a tool prints, both streams kept as one, in the order it comes. */
const keptBoth = ({ kept }: Running): ToolOutput => ({
  out: (text) => kept.add(text),
  err: (text) => kept.add(text),
});

/** The files of the output folder. The node's output says why the list left out each folder it did. */
async function listedOutput({ tools, saved }: Chain, { kept }: Running): Promise<string[]> {
  const { files, unread } = await tools.list(saved.outputFolder);
  unread.forEach((why) => kept.add(`${why}\n`));
  return files;
}

/**
 * The artifact that a script prints, or how the script failed. Its errors go to the node's output,
 * and so does all it printed when that is no artifact.
 */
async function printedArtifact(
  script: string,
  { tools }: Chain,
  { place, stop, kept }: RunningTool,
): Promise<{ failed: ToolEnd } | { artifact: StepOutput }> {
  let printed = '';
  const end = await tools.run({ program: script, args: [], place }, stop, {
    out: (text) => void (printed += text),
    err: (text) => kept.add(text),
  });
  if (end.exitCode !== SUCCESS_EXIT_CODE) {
    kept.add(printed);
    return { failed: end };
  }
  try {
    return { artifact: readStepOutput(printed) };
  } catch (unread) {
    kept.add(`${printed}${tools.words.printed({ script, reason: reasonOf(unread) })}\n`);
    return { failed: { exitCode: FAILED_EXIT_CODE } };
  }
}

/** The artifacts that the scripts among the node's inputs print, or how the first that fails ended. */
async function printedBy(
  settings: ToolSettings,
  chain: Chain,
  run: RunningTool,
): Promise<{ failed: ToolEnd } | { printed: Map<string, StepOutput> }> {
  const printed = new Map<string, StepOutput>();
  for (const source of settings.inputs) {
    if ('script' in source) {
      const got = await printedArtifact(source.script, chain, run);
      if ('failed' in got) {
        return got;
      }
      printed.set(source.script, got.artifact);
    }
  }
  return { printed };
}

/**
 * The arguments of each run of a node's tool. In a compile saved as one file, `<$outputname>` names
 * that file. In one saved as a folder, a node that runs once for each saved file names the file of
 * each run. Any other node runs once for each saved file, with `<$outputname>` for it.
 */
export function runArguments(
  settings: ToolSettings,
  files: readonly string[],
  saved: SavedCompile,
): string[][] {
  if (!saved.toFolder || saved.written.length === 0) {
    return postRuns(settings, { ...saved, files });
  }
  const tied =
    settings.runFor === 'each-file' &&
    files.length > 0 &&
    files.every((file) => saved.written.includes(file));
  return tied
    ? files.flatMap((file) => postRuns(settings, { ...saved, savedAs: file, files: [file] }))
    : saved.written.flatMap((file) => postRuns(settings, { ...saved, savedAs: file, files }));
}

/**
 * Runs every run of the node's tool in turn, until the node's run stops. The node ends with the exit
 * code of the first that fails, or with success.
 */
async function runTool(
  settings: ToolSettings,
  files: readonly string[],
  { saved, tools }: Chain,
  run: RunningTool,
): Promise<Omit<Worked, 'artifact'>> {
  const program = postProgram(settings);
  const failures: ToolFailure[] = [];
  let last: ToolEnd = { exitCode: SUCCESS_EXIT_CODE };
  for (const args of runArguments(settings, files, saved)) {
    last = await tools.run({ program, args, place: run.place }, run.stop, keptBoth(run));
    if (last.exitCode !== SUCCESS_EXIT_CODE) {
      failures.push({ args, exitCode: last.exitCode });
    }
    if (run.stop.aborted) {
      break;
    }
  }
  return { ...last, exitCode: failures[0]?.exitCode ?? SUCCESS_EXIT_CODE, failures };
}

/**
 * The node's output artifact, once its tool has run: the file its tool writes, the files it sets by
 * hand, or an artifact with no files. One that can't be read is none, and the node's output and the
 * run say why.
 */
async function artifactOf(
  { output }: ToolSettings,
  chain: Chain,
  run: Running,
): Promise<Pick<Worked, 'artifact' | 'noArtifact'>> {
  if (output === undefined) {
    return { artifact: stepOutput({ written: [] }) };
  }
  if ('files' in output) {
    const listed = await listedOutput(chain, run);
    return { artifact: outputSetByHand(output.files, chain.saved, listed) };
  }
  const file = artifactFile(output.artifact, chain.saved);
  try {
    return { artifact: readStepOutput(await chain.tools.read(file)) };
  } catch (unread) {
    const noArtifact = chain.tools.words.artifact({ file, reason: reasonOf(unread) });
    run.kept.add(`${noArtifact}\n`);
    return { artifact: undefined, noArtifact };
  }
}

/** Runs a node's scripts and its tool. */
async function ranTool(settings: ToolSettings, chain: Chain, run: RunningTool): Promise<Worked> {
  const scripts = await printedBy(settings, chain, run);
  if ('failed' in scripts) {
    return { ...scripts.failed, failures: [], artifact: undefined };
  }
  // Only a list set by hand reads the output folder, which can be large, such as a home folder.
  const setByHand = settings.inputs.some((source) => 'files' in source);
  const listed = setByHand ? await listedOutput(chain, run) : [];
  const sources = { ...chain.saved, listed, outputs: chain.outputs, printed: scripts.printed };
  const ended = await runTool(settings, postInputFiles(settings.inputs, sources), chain, run);
  return { ...ended, ...(await artifactOf(settings, chain, run)) };
}

/** Makes the project of a Make Project node. A stop that came first makes none. */
async function ranProject(
  settings: NodeSettings<'make-project'>,
  { saved, outputs, tools }: Chain,
  { stop, kept }: Running,
): Promise<Worked> {
  const unmade = { exitCode: FAILED_EXIT_CODE, failures: [], artifact: undefined };
  if (stop.aborted) {
    return { ...unmade, endedBy: 'stopped' };
  }
  const sources = { ...saved, listed: [], outputs, printed: new Map<string, StepOutput>() };
  const files = postInputFiles(settings.inputs, sources);
  try {
    const { said, exitCode, artifact } = await tools.makeProject!(
      settings,
      files,
      saved.outputFolder,
    );
    said.forEach((line) => kept.add(`${line}\n`));
    return { ...unmade, exitCode, artifact };
  } catch (failed) {
    kept.add(`${reasonOf(failed)}\n`);
    return unmade;
  }
}

/** Does a node's work: a node with a tool runs it, and a Make Project node makes its project. */
async function workOf(node: AnyNode, chain: Chain, run: Running): Promise<Worked> {
  if (node.type === 'make-project') {
    return await ranProject(node.settings, chain, run);
  }
  await chain.tools.ready?.(node.id);
  const { folder = chain.saved.outputFolder, environment } = node.settings;
  return await ranTool(node.settings, chain, { ...run, place: { folder, environment } });
}

/** The time limit of a node, in minutes, if it has one. */
const limitOf = ({ settings }: AnyNode) =>
  'timeLimit' in settings ? settings.timeLimit : undefined;

/** Keeps how a node ended, and what it made, for the nodes after it. */
async function keepRun(
  id: string,
  { artifact, endedBy, noArtifact, ...ended }: Worked,
  minutes: number | undefined,
  kept: NodeOutput,
  { tools: { words }, runs, nodes, outputs }: Chain,
): Promise<void> {
  if (endedBy !== undefined) {
    const said = endedBy === 'timedOut' ? words.timedOut({ minutes: minutes! }) : words.stopped();
    kept.add(`${said}\n`);
  }
  const unwritten = await kept.end().then(() => undefined, reasonOf);
  const made = artifact === undefined ? {} : { artifact };
  runs.set(id, { exitCode: ended.exitCode, ...made });
  nodes[id] = {
    exitCode: ended.exitCode,
    failures: ended.failures,
    ...(endedBy === undefined ? {} : { endedBy }),
    ...(unwritten === undefined ? {} : { unwritten }),
    ...(noArtifact === undefined || ended.exitCode !== SUCCESS_EXIT_CODE ? {} : { noArtifact }),
    ...made,
  };
  if (artifact !== undefined) {
    outputs.set(id, artifact);
  }
}

/**
 * Runs one node. A node's time limit covers its whole run, every run of its tool together, and ends
 * it as a person's stop does.
 */
async function runNode(node: AnyNode, chain: Chain): Promise<void> {
  const minutes = limitOf(node);
  const ending = new AbortController();
  const stopped = () => ending.abort('stopped' satisfies EndedBy);
  chain.stop.addEventListener('abort', stopped, { once: true });
  // A stop before the chain started has fired already.
  if (chain.stop.aborted) {
    stopped();
  }
  const limit =
    minutes === undefined
      ? undefined
      : setTimeout(() => ending.abort('timedOut' satisfies EndedBy), minutes * MINUTE_MS);
  const run: Running = { stop: ending.signal, kept: chain.tools.output(node.id) };
  try {
    await keepRun(
      node.id,
      await forNode(node.id, () => workOf(node, chain, run)),
      minutes,
      run.kept,
      chain,
    );
  } finally {
    clearTimeout(limit);
    chain.stop.removeEventListener('abort', stopped);
  }
}

/** Runs a chain to its end. A stop ends the node under way, and no node runs after it. */
export async function runChain(
  path: PathOf,
  saved: SavedCompile,
  tools: ChainTools,
  stop: AbortSignal,
): Promise<ChainRun> {
  const write = stepOutput({ written: saved.written });
  const outputs = new Map([[WRITE_NODE, write]]);
  const chain: Chain = { path, saved, tools, stop, runs: new Map(), outputs, nodes: {} };
  for (;;) {
    const { next, stopped } = path(chain.runs);
    if (next === undefined) {
      return { nodes: chain.nodes, stopped };
    }
    await runNode(next, chain);
    if (stop.aborted) {
      const { stopped: after } = path(chain.runs);
      const ended =
        chain.runs.get(next.id)?.exitCode === SUCCESS_EXIT_CODE || after.includes(next.id);
      return { nodes: chain.nodes, stopped: ended ? after : [...after, next.id] };
    }
  }
}

/**
 * Runs the nodes of After Compile on the files that the compile saved, as the graph's wires lead. A
 * wire from a node carries the chain on by how its tool ended: by its branch, or with none, after a
 * success, and after a failure when the node does not stop the chain on one. A bypassed node passes
 * the chain on without a run. The files that Write saved stay, whatever a tool does.
 *
 * @param graph - The compile graph.
 * @param saved - Where the compile saved, and the files that Write saved.
 * @param tools - What the run needs of its caller.
 * @param stop - A person's stop, which ends the run under way.
 * @returns How each node that ran ended, and the nodes where the chain stopped on a failure.
 */
export async function runPostNodes(
  graph: CompileGraph,
  saved: SavedCompile,
  tools: ChainTools,
  stop: AbortSignal,
): Promise<ChainRun> {
  const run = tools.makeProject === undefined ? withoutProjects(graph) : graph;
  return await runChain((runs) => postPath(run, runs), saved, tools, stop);
}

/**
 * Runs the pre-process nodes of Before Compile, as `runPostNodes` runs the post nodes. The chain
 * stops at each node that ends its path before the end of the stage.
 *
 * @param graph - The compile graph.
 * @param saved - Where the compile saves to, and the project that the tools may change.
 * @param tools - What the run needs of its caller.
 * @param stop - A person's stop, which ends the run under way.
 * @returns How each node that ran ended, and the nodes where the chain stopped before the compile.
 */
export async function runPreNodes(
  graph: CompileGraph,
  saved: Omit<SavedCompile, 'written'>,
  tools: ChainTools,
  stop: AbortSignal,
): Promise<ChainRun> {
  const place = { ...saved, written: [] };
  return await runChain((runs) => prePath(graph, runs), place, tools, stop);
}
