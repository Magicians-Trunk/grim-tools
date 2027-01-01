/** Where a run of the whole compile works: on the project itself, or on copies. */
import { isOutside } from 'scriv-tools';
import type { WrittenFile } from 'scriv-tools';
import * as path from 'pathe';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { CompileGraphError, UnchangedError } from '../compile/compile-graph-error.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import { takeGrimspec } from './named-scripts.ts';
import { keptOffRealPaths, leadsToProject, refuseRealPaths } from './real-paths.ts';
import type { GuardedPlaces } from './real-paths.ts';
import { makeRunFolder, runPlace } from './run-folder.ts';
import type { RunFolder, RunPlace } from './run-folder.ts';
import { planCopies } from './file-copies.ts';
import type { FileCopies } from './file-copies.ts';
import { runsBeforePosts, toolNodes } from './tool-nodes.ts';
import type { ToolNode } from './tool-nodes.ts';
import type { WholeCompileInput } from './whole-compile.ts';

/**
 * The error that ends a run, with why, and what may have changed.
 *
 * @param inPlace - Whether the tools ran on the project itself. On copies, nothing changed.
 * @param why - Why the run ends, as a clause.
 * @param more - What follows, such as what a tool printed, from the space before it.
 */
export const runEnded = (inPlace: boolean, why: string, more = '') =>
  inPlace
    ? new CompileGraphError(
        `The compile stopped, because ${why}. The project and the output folder may hold what the tools changed.${more}`,
      )
    : new UnchangedError(why, more);

/** An error of a run on copies, once a tool changed a real file. It can't say that nothing changed. */
export const afterRealChange = (failed: unknown) =>
  failed instanceof UnchangedError
    ? new CompileGraphError(
        `The command stopped, because ${failed.clause}. The tools changed a real file, which the command names above.${failed.more}`,
      )
    : failed;

/** The folder that the compile really writes to. */
export const realFolder = ({
  toFolder,
  output,
}: Pick<WholeCompileInput, 'output'> & { toFolder: boolean }) =>
  toFolder ? output : path.dirname(output);

/** The real paths that a run on copies guards, and where it works. */
export function guardedPlaces(
  given: Pick<WholeCompileInput, 'output'> & { toFolder: boolean },
  project: GrimSpecModel['project'],
): Required<GuardedPlaces> & { folder: ReturnType<typeof runPlace> } {
  const { output } = given;
  // Only a `.grimspec` keeps a graph.
  const folder = runPlace(project.grimspec!, project);
  return {
    output,
    outputFolder: realFolder(given),
    project: project.dir,
    grimspec: project.grimspec!,
    folder,
  };
}

/**
 * Whether a post node that runs can change the project: its folder, its arguments or its environment
 * lead there. Scrivener could save over such a change, so no such node runs while it has the project
 * open.
 *
 * @param graph - The compile graph.
 * @param place - The project's `.scriv`, and the folder that the compile saved to. With the folder
 *   that keeps the formats' scripts, where the project has one.
 * @param fileSystem - Where they are.
 */
export async function postsReachProject(
  graph: CompileGraph,
  { project, output, grimspec }: Pick<RunPlace, 'project' | 'output' | 'grimspec'>,
  fileSystem: FileCalls,
): Promise<boolean> {
  const place = { own: output, project: path.resolve(project), output, grimspec };
  for (const node of toolNodes(graph)) {
    if (!runsBeforePosts(graph, node) && (await leadsToProject(node, place, fileSystem))) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a tool that runs in place can change the project: a pre-process node, a script in a step's
 * place, or a post node that leads to the project.
 */
export const canChange = async (
  graph: CompileGraph,
  place: Pick<RunPlace, 'project' | 'output' | 'grimspec'>,
  fileSystem: FileCalls,
): Promise<boolean> =>
  toolNodes(graph).some((node) => runsBeforePosts(graph, node)) ||
  (await postsReachProject(graph, place, fileSystem));

/** The project itself and its real output, as the places of a run that makes no copy. */
export async function inPlaceFolder(
  { project }: GrimSpecModel,
  output: string,
  fileSystem: FileCalls,
): Promise<RunFolder> {
  // A tool with no folder of its own runs in the output folder, before Write makes it.
  await fileSystem.mkdir(output, { recursive: true });
  return {
    own: output,
    project: path.resolve(project.dir),
    output,
    // Only a `.grimspec` keeps a graph.
    grimspec: path.resolve(project.grimspec!),
    remove: async () => {},
  };
}

/**
 * The copies that a run makes for its nodes, once no node leads to the project's own files.
 *
 * @throws CompileGraphError When a node leads to them, or to a file that the run can't copy.
 */
export async function guardedCopies(
  {
    output,
    toFolder,
    fileSystem,
    committedFile,
  }: Pick<WholeCompileInput, 'output' | 'fileSystem' | 'committedFile'> & { toFolder: boolean },
  project: GrimSpecModel['project'],
  nodes: readonly ToolNode[],
): Promise<{ copies: FileCopies; places: ReturnType<typeof guardedPlaces> }> {
  const places = guardedPlaces({ output, toFolder }, project);
  const copies = await planCopies(nodes, { places, fileSystem, committed: committedFile });
  await refuseRealPaths(copies.nodes, places, fileSystem);
  return { copies, places };
}

/** The tools and the folder of a run on copies, which no tool may leave. */
export async function onCopies(
  input: WholeCompileInput & {
    toFolder: boolean;
  },
  nodes: readonly ToolNode[],
): Promise<
  Pick<WholeCompileInput, 'tools' | 'toolsFor' | 'scriptTools'> & {
    folder: RunFolder;
    copies: FileCopies;
  }
> {
  const {
    model: { project },
    fileSystem,
    tools,
    toolsFor,
    scriptTools,
    warn,
    mark,
  } = input;
  const { copies, places } = await guardedCopies(input, project, nodes);
  copies.reachLines().forEach(warn);
  return {
    copies,
    tools: keptOffRealPaths(tools, places, fileSystem),
    ...(toolsFor && {
      toolsFor: async (chain) => keptOffRealPaths(await toolsFor(chain), places, fileSystem),
    }),
    ...(scriptTools && {
      scriptTools: async (asked) => keptOffRealPaths(await scriptTools(asked), places, fileSystem),
    }),
    folder: await makeRunFolder(
      places.folder,
      { ...project, grimspec: project.grimspec!, withoutScripts: !takeGrimspec(nodes) },
      fileSystem,
      warn,
      mark,
    ),
  };
}

/** Stops on a file that the run on copies would write outside its folder. */
export function refuseStray(real: string, files: readonly Pick<WrittenFile, 'file'>[]): void {
  const stray = files.find(({ file }) => isOutside(real, file));
  if (stray !== undefined) {
    throw new UnchangedError(
      `the project compiles to ${stray.file}, which is outside the output folder, ${real}`,
      ' The tools of the graph run on copies, and have no copy of that file. Give its item a TargetFile in the output folder.',
    );
  }
}

/** The error of a file that the project compiles to, and that the tools leave no copy of. */
export function leftNone(file: string, writeScript: string | undefined) {
  const by =
    writeScript === undefined
      ? 'the tools of After Compile leave no such file'
      : `the script in place of Write, ${writeScript}, or a tool after it, leaves no such file`;
  return new UnchangedError(
    `${by}: ${file}`,
    " The project compiles to it, so the command can't tell what changed in it.",
  );
}
