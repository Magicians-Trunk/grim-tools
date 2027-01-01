/** A model in the order of the compile graph that a `.grimspec` keeps. */
import * as path from 'pathe';
import { isLanguage, UnsupportedError } from 'scriv-tools';
import type { FileReads, MarkdownStyle, OrderReader, ScrivenerModel } from 'scriv-tools';
import type { Runs } from './chain-path.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { compiledBy } from './graph-order.ts';
import { readGrimSpecGraph } from '../graph/grimspec-graph.ts';
import { ingestSettingsIn } from '../graph/ingest-settings.ts';
import { currentGraph } from '../graph/kept-graph.ts';
import type { GoneBox } from '../graph/kept-graph.ts';
import { scrivenerGraph } from '../graph/scrivener-graph.ts';
import { inKeptMarkdownStyle, keptMarkdownStyle } from '../grimspec/feature-files.ts';
import { inGrimSpec } from '../grimspec/grimspec-project.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import { withoutToolsBefore } from '../run/tool-nodes.ts';

/** A project's place, with its `.grimspec`. */
type KeptPlace = Record<keyof ProjectPlace, string>;

/** The project's folder as its `.grimspec` holds it, where the files that it keeps are beside. */
const keptDir = ({ scriv, grimspec }: KeptPlace) => path.join(grimspec, path.basename(scriv));

/** How the compile writes lists and tables, as the `.grimspec` of a project keeps it in these files. */
export const markdownStyleIn = (
  reads: FileReads,
  place: KeptPlace,
): Promise<Required<MarkdownStyle>> => keptMarkdownStyle(reads, keptDir(place));

/**
 * The model, in the order of the graph that the `.grimspec` keeps, or as it was where there is none.
 * Its compile writes lists and tables as the `.grimspec` keeps it.
 *
 * @param read - The model, whose project's files hold the graph and the compile file.
 * @param grimspec - The `.grimspec` folder.
 * @param warn - Takes the boxes that the graph skips, or puts a script in place of, whose section
 *   type, layout or style is gone.
 * @param runs - What each tool before the render gave, where tools ran.
 * @param isTrial - Leaves out the pre-process nodes and the scripts, for a trial that runs no tool.
 */
export async function inKeptOrder(
  read: ScrivenerModel,
  grimspec: string,
  warn: (gone: readonly GoneBox[]) => void,
  runs?: Runs,
  isTrial = false,
): Promise<ScrivenerModel> {
  const { dir: scriv, files } = read.project;
  const model = await inKeptMarkdownStyle(read, files.promises, keptDir({ scriv, grimspec }));
  const given = inGrimSpec(model, grimspec);
  const kept = await readGrimSpecGraph(given.project);
  if (kept === undefined) {
    return model;
  }
  const { graph, gone } = currentGraph(kept, await scrivenerGraph(model));
  warn(gone);
  const { order, settings, format, language } = compiledBy(
    given,
    isTrial ? withoutToolsBefore(graph) : graph,
    runs,
  );
  if (language !== undefined && !isLanguage(language)) {
    throw new UnsupportedError(
      `the language "${language}" that the compile graph keeps, which has no dates`,
      'Choose another Language in the Placeholders box',
    );
  }
  return { ...model, order, settings, format, language };
}

/** The full path of the folder that the Ingest stage of a graph keeps, by its path from the `.grimspec`. */
export function ingestFolderOf(
  graph: CompileGraph | undefined,
  grimspec: string | undefined,
): string | undefined {
  const folder = graph && ingestSettingsIn(graph)?.folder;
  return folder === undefined || grimspec === undefined
    ? undefined
    : path.resolve(grimspec, folder);
}

/** Reads the folder that the Ingest stage of the graph of a `.grimspec` keeps, for an order. */
export const keptIngestFolder =
  (grimspec: string): NonNullable<OrderReader['ingestsFrom']> =>
  async ({ files }) =>
    ingestFolderOf(await readGrimSpecGraph({ grimspec, files }), grimspec);

/** Reads the settings of the Ingest stage that the graph of a `.grimspec` keeps, for an order. */
export const keptSource =
  (grimspec: string): OrderReader['source'] =>
  async ({ files }) => {
    const graph = await readGrimSpecGraph({ grimspec, files });
    return graph && ingestSettingsIn(graph);
  };
