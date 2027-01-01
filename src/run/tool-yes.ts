/**
 * A person's yes to the tools of a project's compile graph, as the caller of a gate keeps it: as
 * hashes, outside the project. It holds for two versions of each node's tool: the one that a compile of
 * the project ran last, and the one that the last commit holds, which a look at the compiled files runs.
 */
import { z } from 'zod';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { grimSpecGraphFile } from '../graph/grimspec-graph.ts';
import { readGraph } from '../graph/graph-json.ts';
import { hashOf } from './hash-of.ts';
import type { CommittedReader } from './output-files.ts';
import { AROUND, COMPILE_TOOLS, settingsHash, toolsAt, TYPES } from './own-tools.ts';

/** The hash of the content of each file, by its real path. */
const hashes = z.record(z.string(), z.string());

/** What a yes keeps of one version of a node's tool. */
const toolYes = z.strictObject({
  /** What the tool runs around. */
  around: z.enum(AROUND),
  /** The hash of the settings that say how the tool runs, and of its stage. */
  settings: z.string(),
  /** The hash of each place that the tool may run in (see: `AllowedPlace`). */
  places: z.array(z.string()),
  /** Each file in the project that the tool runs. */
  files: hashes,
  /** Each file that the tool's own runs wrote, as it left them. */
  wrote: hashes,
});

/** The versions of a node's tool that a yes holds for. */
const toolVersions = z.strictObject({
  /** The version that ran last on the project as it was then. */
  now: toolYes.optional(),
  /** The version that the last commit holds. */
  committed: toolYes.optional(),
});

/** What a yes keeps of the tools of one project's graph. */
const toolsYes = z.strictObject({
  /** What it keeps of each node's tool, by the node's ID. */
  tools: z.record(z.string(), toolVersions),
  /** Each file that the last compile saved, as it saved them. */
  compiled: hashes,
});

/** A person's yes to the tools of one project's graph. It holds hashes, and no setting. */
export interface ToolsYes extends z.infer<typeof toolsYes> {}

/** What a yes keeps of one version of a node's tool. */
export type ToolYes = z.infer<typeof toolYes>;

/** Which version of the tools a run takes. */
export type ToolVersion = keyof z.infer<typeof toolVersions>;

/** A yes as the caller kept it, or none where it is not in that form. */
export const readYes = (kept: unknown): ToolsYes | undefined => toolsYes.safeParse(kept).data;

/** The versions of a node's tool that a yes holds for, the version of the run first. */
export function versionsOf(yes: ToolsYes | undefined, id: string, runs: ToolVersion): ToolYes[] {
  const { now, committed } = yes?.tools[id] ?? {};
  return (runs === 'now' ? [now, committed] : [committed, now]).filter(
    (each) => each !== undefined,
  );
}

/** The last commit of a project, and the disk. */
interface LastCommit {
  committed: CommittedReader;
  grimspec: string | undefined;
  /** The hash of the file at a real path, as the disk has it. None where it has none. */
  onDisk: (real: string) => Promise<string | undefined>;
  /** Whether the run can still compile the file at a real path, so no version is old for its sake. */
  isToCome: (real: string) => boolean;
}

/** The graph that the last commit holds. None where it holds none, or none that reads. */
async function committedGraph({
  committed,
  grimspec,
}: LastCommit): Promise<CompileGraph | undefined> {
  const file = grimSpecGraphFile({ grimspec });
  const bytes = file && (await committed(file));
  try {
    return bytes ? readGraph(new TextDecoder().decode(bytes)) : undefined;
  } catch {
    // aislop-ignore-next-line ai-slop/hidden-fallback -- a graph that does not read runs no tool
    return undefined;
  }
}

/** The hash of the settings of each tool that the graph of the last commit runs, by its node's ID. */
async function committedTools(commit: LastCommit): Promise<Map<string, string>> {
  const graph = await committedGraph(commit);
  const types = [...TYPES.ingest, ...COMPILE_TOOLS];
  const tools = graph === undefined ? [] : toolsAt(graph, types);
  const hashed = tools.map(async (tool) => [tool.id, await settingsHash(tool)] as const);
  return new Map(await Promise.all(hashed));
}

/** Whether each file that a yes covers is as the last commit has it, or as the disk does. */
async function holdsFiles(files: ToolYes['files'], commit: LastCommit): Promise<boolean> {
  const held = await Promise.all(
    Object.entries(files).map(async ([real, hash]) => {
      const bytes = await commit.committed(real);
      return (
        commit.isToCome(real) ||
        (bytes !== undefined && (await hashOf(bytes)) === hash) ||
        (await commit.onDisk(real)) === hash
      );
    }),
  );
  return held.every(Boolean);
}

/**
 * The yes with the version of each tool that the last commit holds now, where the yes covers it, and
 * with no version of an older commit.
 */
export async function atLastCommit(yes: ToolsYes, commit: LastCommit): Promise<ToolsYes> {
  const settings = await committedTools(commit);
  const tools: ToolsYes['tools'] = {};
  for (const [id, { now }] of Object.entries(yes.tools)) {
    let committed: ToolYes | undefined;
    for (const version of versionsOf(yes, id, 'committed')) {
      // eslint-disable-next-line no-await-in-loop -- the version of the last commit comes first
      if (version.settings === settings.get(id) && (await holdsFiles(version.files, commit))) {
        committed = version;
        break;
      }
    }
    tools[id] = { now, committed };
  }
  return { ...yes, tools };
}
