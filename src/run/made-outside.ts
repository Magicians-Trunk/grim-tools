/**
 * The Make Project nodes that write outside the project's own folders. A cloned graph can name any path
 * of the computer, so such a node needs the person's yes, as a tool does. The yes holds until the path,
 * where it leads, the template, or what the node does with a project that is there changes.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { isOutside } from 'scriv-tools';
import { madeAt } from '../compile/made-place.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { everyNodeOff } from '../graph/levels.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { jsonHash } from './own-tools.ts';
import { isIn, realPath } from './real-paths.ts';
import type { ToolsYes, ToolYes } from './tool-yes.ts';

/** The type of a node that makes a project. */
const MAKE_PROJECT = 'make-project';

/** A Make Project node that writes outside the project's own folders, as the question shows it. */
export interface ProjectToAllow {
  /** The node's ID. */
  id: string;
  /** The type of the node. */
  type: typeof MAKE_PROJECT;
  /** The project, its template, and what the node does where the project is there. */
  settings: NodeSettings<'make-project'>;
  /** The real path of each place outside that the node writes to: the `.grimspec`, the `.scriv`, or both. */
  places: readonly string[];
  /** The hash of the settings that a yes holds for. */
  hash: string;
  /** The person said yes to it as it is now. */
  allowed: boolean;
}

/** What says which folders are the project's own. */
interface OwnPlaces {
  /** The project, its `.grimspec`, and the top of the git work tree of each. */
  roots: readonly string[];
  /** The person's home folder. */
  home: string;
  /** The file system that holds them. */
  fileSystem: FileCalls;
}

/** The Make Project nodes that are on. */
const projectNodes = (graph: CompileGraph) =>
  everyNodeOff(graph).flatMap(([id, node, off]) =>
    !off && node.type === MAKE_PROJECT ? [{ id, settings: node.settings }] : [],
  );

/**
 * The IDs of the Make Project nodes that are on.
 *
 * @param graph - The compile graph.
 */
export const projectNodeIds = (graph: CompileGraph): string[] =>
  projectNodes(graph).map(({ id }) => id);

/** Where a node writes its project. One whose place can't be told stops by itself, and writes nothing. */
async function writtenBy(project: string, fileSystem: FileCalls): Promise<string[]> {
  // aislop-ignore-next-line ai-slop/hidden-fallback -- the run of the node tells why
  const made = await madeAt(project, fileSystem).catch(() => undefined);
  return made === undefined
    ? [path.resolve(project)]
    : [made.grimspec, made.scriv].filter((each) => each !== undefined);
}

/** The real path of each place that a node writes to outside these folders, none in another. */
async function placesOutside(
  project: string,
  roots: readonly string[],
  fileSystem: FileCalls,
): Promise<string[]> {
  const written = await writtenBy(project, fileSystem);
  const real = await Promise.all(written.map((each) => realPath(fileSystem, each)));
  const outside = [...new Set(real)].filter((each) => roots.every((root) => isOutside(root, each)));
  return outside.filter(
    (each) => !outside.some((other) => other !== each && !isOutside(other, each)),
  );
}

/** The hashes of these places, as a yes keeps them. */
const hashesOf = (places: readonly string[]) =>
  Promise.all(places.map((place) => jsonHash([place])));

/** The yes to a node with these settings, if there is one. */
function yesWith(yes: ToolsYes | undefined, id: string, hash: string): ToolYes | undefined {
  const now = yes?.tools[id]?.now;
  return now?.settings === hash ? now : undefined;
}

/**
 * The real path of each folder that is the project's own. A repository around the person's home folder
 * holds all of the person's files, so it is no folder of the project's.
 */
async function ownFolders({ roots, home, fileSystem }: OwnPlaces): Promise<string[]> {
  const [homeAt, ...real] = await Promise.all(
    [home, ...roots].map((each) => realPath(fileSystem, each)),
  );
  return real.filter((root) => !isIn(root, homeAt!));
}

/**
 * Each Make Project node that writes outside the project's own folders, as it is now.
 *
 * @param graph - The compile graph.
 * @param at - The folders that hold the project, the person's home folder, and the file system.
 * @param yes - The yes that the caller keeps for the project, if there is one.
 */
export async function projectsOutside(
  graph: CompileGraph,
  at: OwnPlaces,
  yes: ToolsYes | undefined,
): Promise<ProjectToAllow[]> {
  const { fileSystem } = at;
  const within = await ownFolders(at);
  const found = await Promise.all(
    projectNodes(graph).map(async ({ id, settings }) => {
      const { project, template, whenThere } = settings;
      const places = await placesOutside(project, within, fileSystem);
      const hash = await jsonHash([MAKE_PROJECT, project, template ?? null, whenThere]);
      const known = yesWith(yes, id, hash)?.places ?? [];
      const allowed = (await hashesOf(places)).every((place) => known.includes(place));
      return { id, type: MAKE_PROJECT, settings, places, hash, allowed } as const;
    }),
  );
  return found.filter(({ places }) => places.length > 0);
}

/** A node as a new yes keeps it, with each other place that a yes to the same settings covers. */
export async function yesToProject(
  { id, hash, places }: ProjectToAllow,
  yes: ToolsYes | undefined,
): Promise<[string, ToolYes]> {
  const known = yesWith(yes, id, hash)?.places ?? [];
  const all = [...new Set([...known, ...(await hashesOf(places))])];
  return [id, { around: 'compile', settings: hash, places: all, files: {}, wrote: {} }];
}
