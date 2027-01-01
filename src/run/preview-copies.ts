/**
 * The plan of a preview's tools on copies, by the rule of a run of the whole compile on copies: a tool
 * gets a copy of each file of the real output folder that its node names, and no node leads to the
 * project's own files. The caller makes the folder of the run, and runs the nodes.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { withToolSettings } from '../graph/change-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { planCopies } from './file-copies.ts';
import type { FileCopies } from './file-copies.ts';
import { PATH_LIKE, pathWords } from './named-words.ts';
import type { PathWord } from './named-words.ts';
import { OWN_PLACES } from '../graph/post-arguments.ts';
import { ownToolIds } from './own-tools.ts';
import { isSamePlace, realPathFaults } from './real-paths.ts';
import type { GuardedPlaces } from './real-paths.ts';
import type { runPlace } from './run-folder.ts';
import { toolNodes } from './tool-nodes.ts';
import type { ToolNode } from './tool-nodes.ts';

/** The nodes of a preview, and the real places that their tools must not change. */
export interface PreviewNodes {
  /** The graph as the preview runs it. */
  graph: CompileGraph;
  /** Which of its nodes the run starts: those before the compile, or those after it. */
  starts: 'pre' | 'post';
  /** The path in the output folder of each file that the preview compiled before these nodes. */
  compiled: readonly string[];
  /** The folder that a compile really writes to, and the path that it saves to. None where nothing names one. */
  output?:
    | {
        /** The full path of the folder. */
        folder: string;
        /** The full path that the compile saves to, a file or the folder itself. */
        savedAs: string;
      }
    | undefined;
  /** The full path of the real `.scriv`. */
  project: string;
  /** The full path of the real `.grimspec`. */
  grimspec: string;
  /** Where the run works. */
  folder: ReturnType<typeof runPlace>;
  /**
   * The folder where the tools run where no node needs a copy: the one that takes the preview's files.
   * With none, they run in the folder of the run.
   */
  runsIn?: string | undefined;
  /** Reads the real files and writes the copies. */
  fileSystem: FileCalls;
}

/** What a preview runs its tools by. */
export interface PreviewCopies {
  /** The graph, with each full path to a copied file led to its copy. */
  graph: CompileGraph;
  /** The copies of the files that the nodes name, which the run makes before each tool. */
  copies: FileCopies;
  /** A node names what the real output folder holds, so its tools run on copies. */
  isOnCopies: boolean;
  /** The tools run with no copies, in the real output folder itself, since the preview's files go there. */
  isInOutput: boolean;
  /** The real places that the run guards, and where it works. */
  places: GuardedPlaces;
  /** A sentence for each node that leads to the project's own files, or to the real output. */
  faults: string[];
  /** Nothing names the output folder, and a node names a file that can be there. */
  lacksOutput: boolean;
}

/** What a word that names no file of the folder starts with, or is. */
const NO_FILE = [
  // An option.
  /^-/,
  // A path out of the folder.
  /^\.\.\//,
  // A placeholder of the run.
  /<\$/,
  // A web address.
  /^[a-z][a-z\d+.-]*:\/\//i,
  // A number, a version or a share.
  /^\+?\.?\d+(?:\.\d+)*%?$/,
];

/** The path from the output folder that a word gives a file there, before the tool runs. */
function insideWord({ word, isWritten, isPart, isPattern }: PathWord): string[] {
  const inside = word.replace(`${OWN_PLACES.output}/`, './');
  return isWritten ||
    isPart ||
    isPattern ||
    path.isAbsolute(inside) ||
    !PATH_LIKE.test(inside) ||
    NO_FILE.some((each) => each.test(inside))
    ? []
    : [path.normalize(inside)];
}

/** Each path from the output folder that a node which runs there gives a file. */
const insideWords = ({ settings }: ToolNode): string[] =>
  settings.folder === undefined
    ? [
        ...settings.arguments.flatMap((text, at, all) =>
          pathWords(text, all[at - 1], settings.shell),
        ),
        ...Object.values(settings.environment).flatMap((value) => pathWords(value)),
      ].flatMap(insideWord)
    : [];

/**
 * Plans the copies that a preview gives its tools. It makes nothing, and runs nothing.
 *
 * @param nodes - The preview's nodes, and the real places.
 * @throws CompileGraphError Where a node needs a file behind a link that leads out of the output folder.
 */
export async function previewCopies({
  graph,
  starts,
  compiled,
  output,
  project,
  grimspec,
  folder,
  runsIn,
  fileSystem,
}: PreviewNodes): Promise<PreviewCopies> {
  const started = ownToolIds(graph, [starts]);
  const nodes = toolNodes(graph).filter(({ id }) => started.includes(id));
  const { folder: outputFolder, savedAs } = output ?? {
    folder: folder.output,
    savedAs: folder.output,
  };
  const real = { project, grimspec, outputFolder, output: savedAs };
  const copies = await planCopies(nodes, { places: { ...real, folder }, fileSystem });
  const isOnCopies = copies.isNamed(compiled);
  const isInRun = isOnCopies || runsIn === undefined;
  const isInOutput =
    !isInRun && output !== undefined && (await isSamePlace(fileSystem, runsIn, outputFolder));
  const works = isInRun ? folder : { ...folder, output: runsIn };
  const places =
    output === undefined || isInOutput
      ? { project, grimspec, folder: works }
      : { ...real, folder: works };
  return {
    graph: withToolSettings(graph, copies.nodes),
    copies,
    isOnCopies,
    isInOutput,
    places,
    faults: await realPathFaults(copies.nodes, places, fileSystem),
    lacksOutput:
      output === undefined &&
      nodes.flatMap(insideWords).some((inside) => !compiled.includes(inside)),
  };
}
