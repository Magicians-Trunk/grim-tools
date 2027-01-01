/** The change to the settings of a step of a person's own, as one that runs a tool. */
import type { z } from 'zod';
import { changed, nodeIn } from './change-graph.ts';
import { describeProblem } from './check-graph.ts';
import { postInputFaults } from './check-post-inputs.ts';
import { quotedPlaceFaults } from './quoted-places.ts';
import type { QuotedPlaceProblem } from './quoted-places.ts';
import type { PostInputProblem } from './check-post-inputs.ts';
import type { CompileGraph } from './compile-graph.ts';
import { byId, GraphChangeError } from './graph-change-errors.ts';
import type { NodeNaming } from './graph-change-errors.ts';
import { ingestScriptSettings } from './ingest-script-settings.ts';
import { postSettings } from './post-settings.ts';
import type { NodeSettings } from './stage-catalog.ts';

/** A name that an environment variable can have. */
const VARIABLE_NAME = /^[^=]+$/;

/** The settings of a tool with some changed, where one given as none goes, or why it can't take them. */
function toolSettings<Settings extends NodeSettings<'ingest-script'>>(
  schema: z.ZodType<Settings>,
  held: Settings,
  settings: Partial<NodeSettings<'pre' | 'post'>>,
): Settings {
  const kept = Object.entries({ ...held, ...settings }).filter(([, value]) => value !== undefined);
  const parsed = schema.safeParse(Object.fromEntries(kept));
  if (!parsed.success) {
    throw new GraphChangeError(parsed.error.issues[0]!.message);
  }
  const added = Object.keys(parsed.data.environment).filter((name) => !(name in held.environment));
  if (!added.every((name) => VARIABLE_NAME.test(name))) {
    throw new GraphChangeError('An environment variable needs a name with no = in it.');
  }
  return parsed.data;
}

/** A fault that the settings of a tool can leave. */
type ToolFault = PostInputProblem | QuotedPlaceProblem;

/** Each fault that the settings of the tools of a graph leave. */
const toolFaults = (graph: CompileGraph): ToolFault[] => [
  ...postInputFaults(graph),
  ...quotedPlaceFaults(graph),
];

/**
 * Why a change that leaves this fault is refused. A pattern and the files that it matches are two
 * changes, so the reason says how to make both.
 */
function refusalOf(problem: ToolFault, nameOf: NodeNaming = byId): string {
  const fault = describeProblem(problem, nameOf);
  return problem.kind === 'pattern-matches-nothing'
    ? `${fault} To change both, first empty the pattern of "${nameOf(problem.node)}". Then change the files of "${nameOf(problem.input)}", and set the pattern again.`
    : fault;
}

/**
 * The graph with some settings of a step that runs a tool changed: its tool, its arguments, its
 * folder, its environment, its inputs, its output, and how it runs. The others stay, and a setting
 * given as none goes. A step around the ingest has no inputs and no output.
 *
 * @throws {@link MissingNodeError} When the graph has no node with the ID.
 * @throws {@link GraphChangeError} When the node is no step of a person's own that runs a tool, when it
 *   can't take a value that the change gives it, when the change leaves a node with an input that it
 *   can't take, or when it leaves a placeholder in quotes in a command line.
 */
export function setTool(
  graph: CompileGraph,
  id: string,
  settings: Partial<NodeSettings<'pre' | 'post'>>,
): CompileGraph {
  const before = new Set(toolFaults(graph).map((problem) => refusalOf(problem)));
  const set = changed(graph, (copy) => {
    const { node } = nodeIn(copy, id);
    if (node.type === 'ingest-script') {
      node.settings = toolSettings(ingestScriptSettings, node.settings, settings);
      return;
    }
    if (node.type !== 'pre' && node.type !== 'post') {
      throw new GraphChangeError(
        `"${id}" is a ${node.type} node, so it has no tool to set. Only a step of your own that runs a tool has one.`,
      );
    }
    node.settings = toolSettings(postSettings, node.settings, settings);
  });
  const fault = toolFaults(set).find((problem) => !before.has(refusalOf(problem)));
  if (fault !== undefined) {
    throw new GraphChangeError((nameOf) => refusalOf(fault, nameOf));
  }
  return set;
}
