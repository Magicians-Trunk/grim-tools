/** What the compile graph of a project says of the files that no page writes any more. */
import type { CompileGraph } from '../graph/compile-graph.ts';
import type { LeftFilesChoice } from '../graph/settings-stage.ts';

/** What a compile does with the files left where the graph says nothing: it asks. */
export const LEFT_FILES_DEFAULT: LeftFilesChoice = 'ask';

/**
 * What a compile to files does with each file that no page writes any more, as the Write the files box
 * of a graph says. It asks where the graph says nothing, or there is no graph.
 */
export const leftFilesChoice = (graph: CompileGraph | undefined): LeftFilesChoice =>
  graph?.nodes.settings.nodes['join-and-write'].nodes.write.settings?.leftFiles ??
  LEFT_FILES_DEFAULT;
