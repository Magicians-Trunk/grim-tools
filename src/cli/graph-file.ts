/**
 * The compile graph's file, which the `graph` commands read and write: where it lives, the graph
 * that it holds or Scrivener's graph in its place, and the checks before a write.
 */
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { z } from 'zod';
import { checkGraph, describeProblem } from '../graph/check-graph.ts';
import { everyNode } from '../graph/levels.ts';
import { knownWrites } from '../graph/check-post-inputs.ts';
import type { CompileGraph, GraphNode } from '../graph/compile-graph.ts';
import { checkSize, isGraphText, readGraph, writeGraph } from '../graph/graph-json.ts';
import { currentGraph, describeGoneBox } from '../graph/kept-graph.ts';
import { scrivenerGraph, WRITE_NODE } from '../graph/scrivener-graph.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { grimSpecGraphFile } from '../graph/grimspec-graph.ts';
import { besideInput, FOUR_CHOICES, placeAt, projectArgs } from './opened.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import {
  bytesIfThere,
  heldOnDisk,
  makeSteps,
  readModel,
  sameBytes,
  textBytes,
  utf8Text,
} from 'scriv-tools';
import type { FileStep, FormatRequest, ReadProject, ScrivenerModel } from 'scriv-tools';
import * as path from 'pathe';
import {
  askedFormat,
  fileTypeArgs,
  fileTypeInput,
  format,
  formatInput,
  pathInput,
  printWarning,
  projectAt,
  takeInFormat,
  takeInOutside,
  tell,
  wrote,
} from 'scriv-tools/cli';
import type { SaveOutput, Told } from 'scriv-tools/cli';

/** What `--graph` says of where the graph lives, for each command's help. */
export const GRAPH_FILE = `The compile graph's file. Without it, a command on a project with a .grimspec uses the ${COMPILE_GRAPH_FILE} at the top of the .grimspec.`;

/** The `--graph` of a command that changes the graph, which writes the file. */
export const graphFile = {
  type: 'string',
  valueHint: 'file',
  description: `${GRAPH_FILE} A command on a .scriv with no .grimspec needs it. When the file is not there, the command starts from Scrivener's graph for the project, and writes the file.`,
} as const;

/** What each command takes: the project, the graph's file, and the format and file type of Scrivener's graph. */
export const graphArgs = {
  ...projectArgs,
  graph: graphFile,
  format,
  ...fileTypeArgs,
} as const;

/** The input of the arguments in {@link graphArgs}. */
export const graphInput = {
  ...formatInput,
  ...fileTypeInput,
  ...besideInput,
  graph: pathInput.optional(),
};

/**
 * The graph that a file holds, read through the file system that the project came from, or stops:
 * a file that is not JSON stops as the argument's.
 */
export async function graphIn(
  { held }: GraphRead,
  file: string,
  argument: string,
): Promise<CompileGraph> {
  const bytes = new Uint8Array(await held.fileSystem.readFile(path.resolve(file)));
  return graphOf(utf8Text(bytes).text, file, argument);
}

/** The graph that the text of a file holds, or stops: text that is not JSON stops as the argument's. */
function graphOf(text: string, file: string, argument: string): CompileGraph {
  try {
    return readGraph(text, file);
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new UsageError(`${file} does not hold valid JSON. Give a JSON file.`, [argument]);
    }
    throw error;
  }
}

/** What each command reads its graph from. */
export type GraphFrom = z.infer<z.ZodObject<typeof graphInput>>;

/**
 * What a command reads its graph from, with the project, read once for the whole command, and its
 * place.
 */
export type GraphRead = GraphFrom & {
  held: ReadProject;
  place: ProjectPlace;
  /** The project's model with the chosen format, which the first call reads for the whole command. */
  model: () => Promise<ScrivenerModel>;
  /** The graph that the command changes, once `startingGraph` read it. */
  started?: CompileGraph;
  /** The bytes of the graph's file as the command read it. None where there was no file. */
  fileAsRead?: Uint8Array | undefined;
};

/**
 * Reads the project of a command's input once, for each step of the command to use. It stops when
 * the project is not there.
 */
export async function graphRead<T extends GraphFrom>(
  from: T,
): Promise<T & Pick<GraphRead, 'held' | 'place' | 'model'>> {
  const place = await placeAt(from);
  const held = await projectAt(place.scriv);
  let read: Promise<ScrivenerModel> | undefined;
  return { ...from, place, held, model: () => (read ??= modelOf(held, askedFormat(from))) };
}

/** The model of a project with a format, which can be a file outside the project. */
async function modelOf(held: ReadProject, chosen: FormatRequest): Promise<ScrivenerModel> {
  await takeInFormat(held, chosen);
  return await readModel(held, chosen, printWarning);
}

/** The graph's file: `--graph`, or the one at the top of the project's `.grimspec`. */
export const graphFileOf = ({ place, graph }: GraphRead): string | undefined =>
  graph ?? grimSpecGraphFile(place);

/** The file that a command writes the graph to, or stops when the command line gives none. */
export function writtenGraphFile(from: GraphRead): string {
  const file = graphFileOf(from);
  if (file === undefined) {
    throw new UsageError(
      `Give --graph with the graph's file, or --grimspec with the .grimspec beside the .scriv, which keeps it in ${COMPILE_GRAPH_FILE}. A .scriv with no .grimspec keeps no compile graph. ${FOUR_CHOICES}`,
      ['graph', 'grimspec'],
    );
  }
  return file;
}

/**
 * The graph in the file, brought up to the project, or Scrivener's graph for the project when the
 * file is not there. It warns of each box that the graph skips, or puts a script in place of, whose
 * section type, layout or style is gone.
 */
export async function startingGraph(
  read: GraphRead,
  file: string | undefined,
): Promise<CompileGraph> {
  const { held, model } = read;
  await takeInOutside(held, [file]);
  const bytes =
    file === undefined ? undefined : await bytesIfThere(held.files.promises, path.resolve(file));
  read.fileAsRead = bytes;
  const kept = bytes && graphOf(utf8Text(bytes).text, file!, 'graph');
  const scrivener = await scrivenerGraph(await model());
  if (kept === undefined) {
    read.started = scrivener;
    return scrivener;
  }
  const { graph, gone } = currentGraph(kept, scrivener);
  gone.forEach((box) => printWarning({ message: describeGoneBox(box) }));
  read.started = graph;
  return graph;
}

/**
 * Stops on a file in the place of the graph that is no compile graph, since the command would replace it.
 * A graph that a merge or an edit broke is one, so that the command can put it right.
 *
 * @throws UsageError Which file. Nothing is written.
 */
export async function refuseOtherFile(read: GraphRead, file: string): Promise<void> {
  const bytes = await bytesIfThere(read.held.fileSystem, path.resolve(file));
  read.fileAsRead = bytes;
  if (bytes !== undefined && !isGraphText(utf8Text(bytes).text)) {
    throw new UsageError(
      `${file} is there already and is no compile graph, so the command wrote nothing. Move the file, or give --graph another path.`,
      ['graph'],
      EXIT.alreadyThere,
    );
  }
}

/** Whether a post node or a Make Project node takes the files of Write's output that a pattern matches. */
const patternOnWrite = (node: GraphNode) =>
  (node.type === 'post' || node.type === 'make-project') &&
  node.settings.inputs.some((source) => 'pattern' in source && source.node === WRITE_NODE);

/**
 * Every fault in the graph. When a node takes Write's files by a pattern, the checks also
 * find a pattern that matches none of the files that Write makes for the project.
 */
export async function faultsOf(graph: CompileGraph, { model }: Pick<GraphRead, 'model'>) {
  const choosing = everyNode(graph).some(([, node]) => patternOnWrite(node));
  if (!choosing) {
    return checkGraph(graph);
  }
  return checkGraph(graph, await knownWrites(await model()));
}

/** Stops where the graph's file is no longer as the command read it, such as after another command. */
async function stopIfChanged({ held, fileAsRead }: GraphRead, file: string): Promise<void> {
  if (!sameBytes(await bytesIfThere(held.fileSystem, path.resolve(file)), fileAsRead)) {
    throw new Error(
      `${file} changed after the command read it, so the command wrote nothing. Run the command again.`,
    );
  }
}

/**
 * Writes the graph to its file, and says what it wrote. It stops on a fault that the graph did not have
 * before the change. It says which faults stay, since no compile runs with them.
 */
export async function writeGraphFile(
  graph: CompileGraph,
  file: string,
  output: SaveOutput & GraphRead,
  told?: Told,
) {
  checkSize(graph, file);
  const { started } = output;
  const had = new Set(
    started && (await faultsOf(started, output)).map((each) => describeProblem(each)),
  );
  const faults = (await faultsOf(graph, output)).map((each) => describeProblem(each));
  const added = faults.filter((fault) => !had.has(fault));
  if (added.length > 0) {
    throw new Error(
      `The compile graph has these faults, so the command wrote nothing:\n${added.join('\n')}`,
    );
  }
  if (!output['dry-run']) {
    const step: FileStep = {
      kind: 'write',
      file: path.resolve(file),
      bytes: textBytes(writeGraph(graph)),
    };
    const { held, place } = output;
    // Several .scriv files that one .grimspec tracks share its graph.
    await heldOnDisk([held.dir, place.grimspec, step.file], held.fileSystem, async () => {
      await stopIfChanged(output, file);
      await makeSteps(held.files, held.fileSystem, [step]);
    });
  }
  const stay = faults.map(
    (fault) =>
      `The graph had this fault before, and no compile runs until you correct it: ${fault}`,
  );
  tell({ ...wrote([file]), warnings: stay }, output, told);
}
