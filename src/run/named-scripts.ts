/** The scripts of the compile formats that a run of a tool names, where the run has them. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { CompileGraphError } from '../compile/compile-graph-error.ts';
import { takesGrimspec } from '../graph/post-arguments.ts';
import { SCRIPTS_FOLDER } from '../grimspec/grimspec-format.ts';
import { scriptsIn } from '../grimspec/kept-scripts.ts';
import { folded, holdsName } from './file-names.ts';
import type { ToolNode } from './tool-nodes.ts';

/** A node, as far as its arguments go. */
type Arguments = { settings: Pick<ToolNode['settings'], 'arguments'> };

/** Whether one of these nodes names the `.grimspec`, as a node that runs a format's script does. */
export const takeGrimspec = (nodes: readonly Arguments[]): boolean =>
  nodes.some(({ settings }) => takesGrimspec(settings.arguments));

/**
 * Stops a run whose nodes take the `.grimspec`, where its `scripts/` folder is a link or holds one. A
 * clone can hold such a link, which leads to a file that no one sees in the project.
 *
 * @param nodes - The nodes that run a tool.
 * @param grimspec - The `.grimspec`. None keeps no script.
 * @param fileSystem - Where it is.
 * @throws CompileGraphError With the link.
 */
export async function refuseLinkedScripts(
  nodes: readonly Arguments[],
  grimspec: string | undefined,
  fileSystem: Pick<FileCalls, 'lstat' | 'readdir'>,
): Promise<void> {
  if (grimspec === undefined || !takeGrimspec(nodes)) {
    return;
  }
  const folder = scriptsIn(grimspec);
  const found = await fileSystem.lstat(folder).catch(() => undefined);
  const entries = found?.isDirectory()
    ? await fileSystem.readdir(folder, { withFileTypes: true })
    : [];
  const linked = entries.find((entry) => !entry.isFile() && !entry.isDirectory());
  const link = found?.isSymbolicLink() ? folder : linked && path.join(folder, linked.name);
  if (link !== undefined) {
    throw new CompileGraphError(
      `No tool of the compile graph ran, because ${link} is a link. The scripts folder of a .grimspec holds each script as a file of its own. Put what the link leads to in its place.`,
    );
  }
}

/**
 * The full path of each script that a folder keeps, a link too.
 *
 * @param fileSystem - Where the folder is.
 * @param grimspec - The `.grimspec`, or the copy that a run has in its place. None keeps none.
 */
export async function scriptsKeptIn(
  fileSystem: Pick<FileCalls, 'readdir'>,
  grimspec: string | undefined,
): Promise<string[]> {
  if (grimspec === undefined) {
    return [];
  }
  const folder = scriptsIn(grimspec);
  // aislop-ignore-next-line ai-slop/hidden-fallback -- most projects keep no script
  const entries = await fileSystem.readdir(folder, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => !entry.isDirectory()).map(({ name }) => `${folder}/${name}`);
}

/**
 * The scripts that a text names by their folder and name. A command line can quote the path in parts,
 * so that no word of it is the whole path.
 */
export const scriptsNamedIn = (scripts: readonly string[], text: string): string[] =>
  scripts.filter((at) => holdsName(folded(text), folded(`${SCRIPTS_FOLDER}/${path.basename(at)}`)));
