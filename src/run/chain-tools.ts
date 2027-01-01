/** What the runs of the graph's tools share: what each node printed, and a project that is open. */
import { scrivenerMayHaveIt } from 'scriv-tools';
import { CompileGraphError } from '../compile/compile-graph-error.ts';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import type { ChainTools, ToolRunner } from './tools.ts';

/**
 * The tools for a chain, with what each node printed, by the node's ID. What a node prints also goes
 * where the tools keep it, if they do.
 */
export function chainTools(tools: ToolRunner & Partial<ChainTools>): {
  tools: ChainTools;
  printed: Map<string, string>;
} {
  const printed = new Map<string, string>();
  const output = (id: string) => {
    const own = tools.output?.(id);
    printed.set(id, '');
    return {
      add(text: string) {
        printed.set(id, printed.get(id)! + text);
        own?.add(text);
      },
      end: async () => await own?.end(),
    };
  };
  return { tools: { ...tools, output }, printed };
}

/**
 * Stops where Scrivener has the project open. Scrivener keeps an open project in memory, and could
 * save over what a tool changes.
 */
export async function refuseOpen(
  project: Pick<GrimSpecModel['project'], 'dir' | 'files'>,
): Promise<void> {
  if (await scrivenerMayHaveIt(project)) {
    throw new CompileGraphError(
      `Scrivener has ${project.dir} open, so the tools of the compile graph can't change it. Close the project in Scrivener first.`,
    );
  }
}
