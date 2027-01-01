/**
 * Checks of the files each pre-process node and post node takes, as far as they can be known
 * before a run: each node an input names runs before it, is one it can take from, and makes an
 * output artifact, and a pattern on a node's output can match one of its files, where those files
 * are known.
 */
import picomatch from 'picomatch';
import {
  nameMatcher,
  fileOfValueAsync,
  flatten,
  readPlaceholders,
  targetFileField,
} from 'scriv-tools';
import type { ScrivenerModel } from 'scriv-tools';
import { isGroup } from './compile-graph.ts';
import type { CompileGraph, GraphNode, Level } from './compile-graph.ts';
import { byId } from './graph-change-errors.ts';
import type { NodeNaming } from './graph-change-errors.ts';
import { everyNodeOff, nodeWithId } from './levels.ts';
import type { NodeSettings, NodeTypeName } from './stage-catalog.ts';

/** The path under the output folder of each file that Write can make. */
export type KnownWrites = readonly string[];

/** A node type that runs a person's own tool on the files it takes: a pre-process or a post node. */
export type ScriptNodeType = 'pre' | 'post';

/** A node type that takes files: a script node, or a Make Project node. */
export type TakerNodeType = ScriptNodeType | 'make-project';

/** The node types whose output each type of node that takes files can take. */
const TAKES_FROM: Record<TakerNodeType, readonly NodeTypeName[]> = {
  pre: ['pre'],
  post: ['write', 'post', 'make-project'],
  'make-project': ['write', 'post'],
};

/** A fault in the files a pre-process node, a post node or a Make Project node takes. */
export type PostInputProblem =
  /** An input that names no node that runs before the node, of a type that it can take from. */
  | {
      /** The kind of fault. */
      kind: 'input-not-earlier';
      /** The node's ID. */
      node: string;
      /** The node's type. */
      type: TakerNodeType;
      /** The ID that the input names. */
      input: string;
    }
  /** An input that names a node that makes no output artifact. */
  | {
      /** The kind of fault. */
      kind: 'input-makes-nothing';
      /** The node's ID. */
      node: string;
      /** The node's type. */
      type: TakerNodeType;
      /** The ID of the earlier node. */
      input: string;
    }
  /** An input's pattern that matches none of the files that the node it names makes. */
  | {
      /** The kind of fault. */
      kind: 'pattern-matches-nothing';
      /** The node's ID. */
      node: string;
      /** The node's type. */
      type: TakerNodeType;
      /** The ID of the node whose output the pattern takes from. */
      input: string;
      /** The pattern. */
      pattern: string;
    }
  /** An input's pattern that is too long, or that has too many ways to match a file. */
  | {
      /** The kind of fault. */
      kind: 'pattern-too-slow';
      /** The node's ID. */
      node: string;
      /** The node's type. */
      type: TakerNodeType;
      /** The ID of the node whose output the pattern takes from. */
      input: string;
      /** What is wrong with the pattern, as a sentence. */
      why: string;
    };

/** What the checks know of the nodes that a node can take files from. */
interface Known {
  /** The ID of each node that makes an output artifact, and the node, in the graph and its groups. */
  steps: Map<string, GraphNode>;
  /** What Write makes, when the checks know it. */
  writes: KnownWrites | undefined;
}

/** Whether a node runs a person's own tool: a pre-process node or a post node. */
const isScriptNode = (node: GraphNode): node is Extract<GraphNode, { type: ScriptNodeType }> =>
  node.type === 'pre' || node.type === 'post';

/** Whether a node takes files: a script node, or a Make Project node. */
const isTaker = (node: GraphNode): node is Extract<GraphNode, { type: TakerNodeType }> =>
  node.type === 'make-project' || isScriptNode(node);

/** Whether a node makes an output artifact that a node can take: Write, or one that takes files. */
const givesOutput = (node: GraphNode) => node.type === 'write' || isTaker(node);

/** Each node that makes an output artifact, as its ID and itself, or each one a group holds. */
function stepsIn([id, node]: [string, GraphNode]): [string, GraphNode][] {
  if (isGroup(node)) {
    return Object.entries(node.nodes).flatMap(stepsIn);
  }
  return givesOutput(node) ? [[id, node]] : [];
}

/** Each node of a level that a wire leads to a node from, by the node's ID. */
function previousNodes({ nodes, wires }: Level): Map<string, string[]> {
  const previous = new Map(Object.keys(nodes).map((id) => [id, [] as string[]]));
  for (const { from, to } of Object.values(wires)) {
    if (from in nodes && to in nodes) {
      previous.get(to)!.push(from);
    }
  }
  return previous;
}

/** Each node of a level that runs before this one, along the wires back from it. */
function ancestors(id: string, previous: Map<string, string[]>): Set<string> {
  const found = new Set<string>();
  const waiting = [...previous.get(id)!];
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    if (!found.has(next)) {
      found.add(next);
      waiting.push(...previous.get(next)!);
    }
  }
  return found;
}

/** Whether an entry set by hand is a plain path: no placeholder, and no name pattern. */
const isPlainPath = (entry: string) =>
  readPlaceholders(entry).every((part) => part.kind === 'text') && !picomatch.scan(entry).isGlob;

/**
 * The paths under the output folder of the files a node makes, when they are known: Write's from
 * what the checks know, and a script node's when it sets them by hand as plain paths. The files of a
 * project that Make Project makes are not known.
 */
function knownFiles(
  node: GraphNode,
  writes: KnownWrites | undefined,
): readonly string[] | undefined {
  if (!isScriptNode(node)) {
    return node.type === 'write' ? writes : undefined;
  }
  const files =
    node.settings.output && 'files' in node.settings.output ? node.settings.output.files : [];
  return files.length > 0 && files.every(isPlainPath) ? files : undefined;
}

/** A node that takes files, by its ID and its type. */
interface Taker {
  /** The node's ID. */
  node: string;
  /** The node's type. */
  type: TakerNodeType;
}

/** Whether a pattern matches one of some files, or why nothing can tell. */
function matchIn(
  files: readonly string[],
  pattern: string,
): { matched: boolean } | { why: string } {
  try {
    return { matched: files.some(nameMatcher([pattern])) };
  } catch (error) {
    return { why: String(Reflect.get(Object(error), 'message')) };
  }
}

/** The faults of one input of a node that takes from another node. */
function inputFaults(
  taker: Taker,
  { node: input, pattern }: { node: string; pattern?: string | undefined },
  earlier: Set<string>,
  known: Known,
): PostInputProblem[] {
  const step = earlier.has(input) ? known.steps.get(input) : undefined;
  const before = step && TAKES_FROM[taker.type].includes(step.type) ? step : undefined;
  if (before === undefined) {
    return [{ kind: 'input-not-earlier', ...taker, input }];
  }
  if (isScriptNode(before) && before.settings.output === undefined) {
    return [{ kind: 'input-makes-nothing', ...taker, input }];
  }
  if (pattern === undefined) {
    return [];
  }
  const files = knownFiles(before, known.writes);
  const found = matchIn(files ?? [], pattern);
  if ('why' in found) {
    return [{ kind: 'pattern-too-slow', ...taker, input, why: found.why }];
  }
  return found.matched || files === undefined
    ? []
    : [{ kind: 'pattern-matches-nothing', ...taker, input, pattern }];
}

/** The faults of one node's inputs, given the nodes that run before it. */
function nodeFaults(
  taker: Taker,
  settings: NodeSettings<TakerNodeType>,
  earlier: Set<string>,
  known: Known,
) {
  return settings.inputs.flatMap((source) =>
    'node' in source ? inputFaults(taker, source, earlier, known) : [],
  );
}

/** The faults of the inputs of a level's nodes, and those of its groups. */
function levelFaults(level: Level, before: Set<string>, known: Known): PostInputProblem[] {
  const previous = previousNodes(level);
  return Object.entries(level.nodes).flatMap(([id, node]) => {
    const runsBefore = [...ancestors(id, previous)].flatMap((at) =>
      stepsIn([at, level.nodes[at]!]).map(([step]) => step),
    );
    const earlier = new Set([...before, ...runsBefore]);
    if (isGroup(node)) {
      return levelFaults(node, earlier, known);
    }
    return isTaker(node)
      ? nodeFaults({ node: id, type: node.type }, node.settings, earlier, known)
      : [];
  });
}

/**
 * Every fault in the files that the graph's pre-process, post and Make Project nodes take, as far as the graph shows
 * them. A node runs after the nodes that the wires lead back from, and the nodes in them. Given `writes`,
 * the checks also find a pattern on Write's output that matches none of its files.
 */
export function postInputFaults(graph: CompileGraph, writes?: KnownWrites): PostInputProblem[] {
  const known = { steps: new Map(Object.entries(graph.nodes).flatMap(stepsIn)), writes };
  const off = new Set(everyNodeOff(graph).flatMap(([id, , isOff]) => (isOff ? [id] : [])));
  // A pattern of a node that is off never runs.
  return levelFaults(graph, new Set(), known).filter(
    ({ kind, node }) => kind !== 'pattern-too-slow' || !off.has(node),
  );
}

/**
 * The IDs of the nodes that a node can take files from, in the graph's order: each one that runs
 * before it, is of a type that it takes from, and makes an output artifact.
 */
export function nodesToTakeFrom(graph: CompileGraph, id: string): string[] {
  const copy = structuredClone(graph);
  const taker = nodeWithId(copy, id);
  if (taker === undefined || !isTaker(taker)) {
    return [];
  }
  const steps = Object.entries(copy.nodes)
    .flatMap(stepsIn)
    .map(([step]) => step);
  taker.settings.inputs = steps.map((node) => ({ node }));
  const refused = postInputFaults(copy).flatMap((fault) => (fault.node === id ? fault.input : []));
  return steps.filter((step) => !refused.includes(step));
}

/**
 * The files that Write can make for a project, by the values of its TargetFile field, or none
 * known for a project with no such field, whose one file the compile's output names. The list
 * holds every item's file, those the compile leaves out too, so a check against it finds only a
 * pattern that no file can match.
 */
export async function knownWrites({
  project,
  documents,
}: ScrivenerModel): Promise<KnownWrites | undefined> {
  const field = targetFileField(project);
  if (field === undefined) {
    return undefined;
  }
  const files: string[] = [];
  for (const item of flatten(project.binder)) {
    const value = item.metadata?.custom[field];
    if (value) {
      files.push(await fileOfValueAsync(value, item, documents.promises));
    }
  }
  return files;
}

/** Each type of node that takes files, as a sentence names it. */
const NAMED: Record<TakerNodeType, string> = {
  pre: 'pre-process node',
  post: 'post node',
  'make-project': 'Make Project node',
};

/** The nodes that each type of node can take files from, as a sentence names them. */
const TAKES_NAMED: Record<TakerNodeType, string> = {
  pre: 'pre-process node',
  post: 'Write, post node or Make Project node',
  'make-project': 'Write or post node',
};

/** A fault in the files a node takes, as a sentence that says what is wrong. */
export function describeInputProblem(problem: PostInputProblem, nameOf: NodeNaming = byId): string {
  const taker = `The ${NAMED[problem.type]} "${nameOf(problem.node)}"`;
  switch (problem.kind) {
    case 'input-not-earlier':
      return `${taker} takes the output of "${nameOf(problem.input)}", which is no ${TAKES_NAMED[problem.type]} that runs before it.`;
    case 'input-makes-nothing':
      return `${taker} takes the output of "${nameOf(problem.input)}", which makes no output artifact.`;
    case 'pattern-too-slow':
      return `${taker} takes the files of "${nameOf(problem.input)}" by a pattern that can't be matched. ${problem.why}`;
  }
  return `${taker} takes the files of "${nameOf(problem.input)}" that match "${problem.pattern}", which matches none of the files it makes.`;
}
