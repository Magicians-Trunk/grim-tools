/**
 * The tools of a person's own that a compile graph runs: around the compile, and around the ingest.
 */
import type { CompileGraph } from '../graph/compile-graph.ts';
import { scriptsIn } from '../compile/planned-steps.ts';
import { AFTER_INGEST, BEFORE_INGEST, everyNodeOff } from '../graph/levels.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { ingestTools } from './ingest-steps.ts';
import type { AroundIngest } from './ingest-steps.ts';
import { hashOf } from './hash-of.ts';

/** What tools run around: the compile, or the ingest. */
export const AROUND = ['compile', 'ingest'] as const;

/** The type of a script that runs in the place of a step of the compile. */
const STEP = 'step';

/**
 * When a tool runs: before the compile, in the place of a step or after the compile, or before the
 * ingest or after it.
 */
export type OwnToolType = 'pre' | 'step' | 'post' | AroundIngest;

/** When the tools around the compile run, and those around the ingest. */
export const TYPES = {
  compile: ['pre', 'post'],
  ingest: [BEFORE_INGEST, AFTER_INGEST],
} as const satisfies Record<(typeof AROUND)[number], readonly OwnToolType[]>;

/** When each tool of the compile runs, with the scripts in the place of a step, in the order that they run. */
export const COMPILE_TOOLS = ['pre', STEP, 'post'] as const satisfies readonly OwnToolType[];

/** When the tools before the render of a compile run. */
export const BEFORE_POSTS = ['pre', STEP] as const satisfies readonly OwnToolType[];

/** A node with a tool of its own, as the graph has it. */
export interface OwnTool {
  /** The node's ID. */
  id: string;
  /** When it runs. */
  type: OwnToolType;
  /** The tool, and how it runs. */
  settings: NodeSettings<'pre' | 'post'>;
}

/** The scripts in the place of a step, as nodes that take no files and make none. */
const stepTools = (graph: CompileGraph): OwnTool[] =>
  scriptsIn(graph).map(({ id, script }) => ({
    id,
    type: STEP,
    settings: { ...script, inputs: [], runFor: 'all-files', stopOnFailure: true },
  }));

/** The nodes around the compile and the ingest that run a tool, and the scripts in a step's place. */
const ownTools = (graph: CompileGraph): OwnTool[] => [
  ...TYPES.ingest.flatMap((type) =>
    ingestTools(graph, type).map(([id, settings]) => ({ id, type, settings })),
  ),
  ...everyNodeOff(graph).flatMap(([id, node, off]) =>
    !off && (node.type === 'pre' || node.type === 'post')
      ? [{ id, type: node.type, settings: node.settings }]
      : [],
  ),
  ...stepTools(graph),
];

/** The tools that are on and run at one of these times, in the order of the times. */
export function toolsAt(graph: CompileGraph, types: readonly OwnToolType[]): OwnTool[] {
  const tools = ownTools(graph);
  return types.flatMap((each) => tools.filter(({ type }) => type === each));
}

/**
 * The IDs of the nodes that run a tool, and are on.
 *
 * @param graph - The compile graph.
 * @param types - When the tools run. Before and after the compile without it.
 */
export const ownToolIds = (
  graph: CompileGraph,
  types: readonly OwnToolType[] = TYPES.compile,
): string[] => toolsAt(graph, types).map(({ id }) => id);

/** The hash of a value, as JSON. */
export const jsonHash = (value: unknown) => hashOf(new TextEncoder().encode(JSON.stringify(value)));

/** The hash of a node's stage, and of its settings that say how its tool runs and what it gives. */
export function settingsHash({ type, settings }: Omit<OwnTool, 'id'>): Promise<string> {
  const { tool, arguments: args, shell, runFor, folder, environment, inputs, output } = settings;
  const variables = Object.entries(environment).toSorted(([a], [b]) => (a < b ? -1 : 1));
  return jsonHash([
    type,
    tool,
    args,
    shell,
    runFor,
    folder ?? null,
    variables,
    inputs,
    output ?? null,
  ]);
}
