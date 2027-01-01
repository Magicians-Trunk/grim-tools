/**
 * The compile graph that a `.grimspec` keeps, in `grimspec.compile-graph.json` at its top. A
 * compile of a project that has a `.grimspec` reads it and checks it, then runs its steps in
 * the graph's order and skips each bypassed step. A `.grimspec` with no such file, and a `.scriv`
 * with no `.grimspec`, compile in Scrivener's order.
 */
import type { PlatformPath } from 'node:path';
import * as path from 'pathe';
import { bytesIfThere, isThere, readFileTextAsync } from 'scriv-tools';
import type { FileReads } from 'scriv-tools';
import { checkGraph, describeProblem } from './check-graph.ts';
import type { CompileGraph } from './compile-graph.ts';
import { readGraph } from './graph-json.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { besideProject, inWindow } from '../grimspec/kept-files.ts';
import type { GrimSpecProject } from '../grimspec/grimspec-project.ts';

/**
 * The path of the compile graph's file in a `.grimspec`.
 *
 * @param grimspec - The `.grimspec`.
 * @param paths - The path calls of the system that it is on. pathe's by default.
 */
export const graphFileIn = (grimspec: string, paths: Pick<PlatformPath, 'join'> = path) =>
  paths.join(grimspec, COMPILE_GRAPH_FILE);

/**
 * The path of the compile graph's file in a project's `.grimspec`.
 *
 * @param project - The project, with its `.grimspec` if it has one.
 * @returns The file's path, or none for a project with no `.grimspec`.
 */
export function grimSpecGraphFile({
  grimspec,
}: Pick<GrimSpecProject, 'grimspec'>): string | undefined {
  return grimspec === undefined ? undefined : graphFileIn(grimspec);
}

/**
 * Where the window holds the compile graph, beside the project's folder.
 *
 * @param dir - The project's folder in the window, such as `/p.scriv`.
 */
export const graphFileBeside = (dir: string) => inWindow(dir, besideProject(COMPILE_GRAPH_FILE));

/**
 * The compile graph in a file, with no check of its nodes and wires (see: `checkGraph`).
 *
 * @param reads - The files that hold it.
 * @param file - Its path (see: `graphFileIn` and `graphFileBeside`).
 * @returns The graph, or none where no file is there.
 * @throws Error When the read fails, or the file is not a compile graph, with the reason.
 */
export async function keptGraph(reads: FileReads, file: string): Promise<CompileGraph | undefined> {
  const bytes = await bytesIfThere(reads, file);
  return bytes && readGraph(new TextDecoder().decode(bytes));
}

/** The faults that the checks find in the compile graph of a project. */
export class GraphFaultsError extends Error {
  /** The graph's file. */
  readonly file: string;
  /** Each fault, as a sentence. */
  readonly faults: readonly string[];

  constructor(file: string, faults: readonly string[], isLastCommit = false) {
    const [where, how] = isLastCommit
      ? [`in the last commit, ${file},`, '\nCorrect the graph, and commit it.']
      : [`in ${file}`, ''];
    super(`The compile graph ${where} has these faults:\n${faults.join('\n')}${how}`);
    this.name = 'GraphFaultsError';
    this.file = file;
    this.faults = faults;
  }
}

/**
 * The compile graph that a project's `.grimspec` keeps, checked.
 *
 * @param project - The project, with its `.grimspec` if it has one.
 * @returns The graph, or none for a project with no `.grimspec`, or a `.grimspec` with
 *   no graph file.
 * @throws Error When the read of the file fails, as the project's files give it.
 * @throws SyntaxError When the file is not JSON.
 * @throws Error When the file is not a compile graph, or the checks find faults in it, with each
 *   fault.
 */
export async function readGrimSpecGraph(
  project: Pick<GrimSpecProject, 'grimspec'> & {
    files: Pick<GrimSpecProject['files'], 'promises'>;
  },
): Promise<CompileGraph | undefined> {
  const file = grimSpecGraphFile(project);
  const reads = project.files.promises;
  if (file === undefined || !(await isThere(reads, file))) {
    return undefined;
  }
  const graph = readGraph(await readFileTextAsync(reads, file), file);
  const problems = checkGraph(graph);
  if (problems.length > 0) {
    throw new GraphFaultsError(
      file,
      problems.map((problem) => describeProblem(problem)),
    );
  }
  return graph;
}
