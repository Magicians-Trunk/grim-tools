/**
 * The rules of the `.grimspec` format: a folder that keeps GrimSpec's own files for a Scrivener
 * project, a `.scriv`, which it holds, or for each `.scriv` beside it that it tracks. Each feature keeps a file of its own at the top, named
 * `grimspec.<feature>.json`. The proposals sit in a `proposals/` folder, and the scripts of the compile
 * formats in a `scripts/` folder. These rules read and
 * write no file, so a browser and the local disk can both use them.
 */
import type { PlatformPath } from 'node:path';
import * as path from 'pathe';
import { inAnyCase, isProjectFolder } from 'scriv-tools';

/** The extension of a `.grimspec` folder. */
export const GRIMSPEC_EXTENSION = '.grimspec';

/** The folder at the top of a `.grimspec` that holds its proposals. */
export const PROPOSALS_FOLDER = 'proposals';

/** The folder at the top of a `.grimspec` that holds the scripts of its compile formats. */
export const SCRIPTS_FOLDER = 'scripts';

/** The folders of a `.grimspec` whose files it keeps beside its `.scriv`. */
export const KEPT_FOLDERS: readonly string[] = [PROPOSALS_FOLDER, SCRIPTS_FOLDER];

/** The names that lead to a folder itself, and to the one around it, and name no file. */
const NO_FILE = new Set(['', '.', '..']);

/** The extension of a proposal's file in the proposals folder. */
export const PROPOSAL_EXTENSION = '.patch';

/** The extension of the file that keeps the marks on a proposal's changes, beside the proposal. */
export const MARKS_EXTENSION = '.marks.json';

/** The name of a feature's file at the top of a `.grimspec`, such as `grimspec.spelling.json`. */
const FEATURE_FILE = /^grimspec\.[a-z][a-z-]*\.json$/;

/**
 * Whether a folder is a `.grimspec`, by its name or its path, with its extension in any case, as
 * macOS reads an extension.
 *
 * @param name - The folder's name or path.
 * @returns Whether it ends in `.grimspec`.
 */
export const isGrimSpecFolder = (name: string) => inAnyCase(path.extname(name), GRIMSPEC_EXTENSION);

/**
 * The `.grimspec` around a `.scriv`: the folder that holds it, by any of the paths that lead to it. A
 * link to a `.scriv` finds the `.grimspec` that holds the real one.
 *
 * @param roots - Each path to the `.scriv`: the one that it was given by first, then its real path.
 * @param paths - The path calls of the system that it is on. pathe's by default.
 * @returns The `.grimspec`, or none for a `.scriv` in none.
 */
export const grimspecAround = (
  roots: readonly string[],
  paths: Pick<PlatformPath, 'dirname'> = path,
): string | undefined => roots.map((root) => paths.dirname(root)).find(isGrimSpecFolder);

/**
 * The name of the file that keeps one feature's choices at the top of a `.grimspec`.
 *
 * @param feature - The feature's name, such as `spelling`.
 * @returns The file's name, such as `grimspec.spelling.json`.
 */
export const featureFile = (feature: string) => `grimspec.${feature}.json`;

/** The name of the compile graph's file, at the top of a `.grimspec`. */
export const COMPILE_GRAPH_FILE = featureFile('compile-graph');

/**
 * The path of a proposal's file inside a `.grimspec`.
 *
 * @param name - The proposal's name.
 * @returns Its path, such as `proposals/fix.patch`.
 */
export const proposalFile = (name: string) => `${PROPOSALS_FOLDER}/${name}${PROPOSAL_EXTENSION}`;

/**
 * The path of the file that keeps the script of a compile format, inside a `.grimspec`.
 *
 * @param id - The format's ID, which names a file.
 * @returns Its path, such as `scripts/4EF6070D-732B-4DBF-BEB6-0E952625E07E`.
 */
export const scriptFile = (id: string) => `${SCRIPTS_FOLDER}/${id}`;

/**
 * The ID of the compile format whose script a file keeps: the reverse of `scriptFile`.
 *
 * @param file - The file's path inside a `.grimspec`.
 */
export const scriptIdOf = (file: string) => file.slice(SCRIPTS_FOLDER.length + 1);

/**
 * Whether a file, by its path inside a `.grimspec` with `/` between its parts, is one the
 * `.grimspec` keeps beside its `.scriv`: a feature's file at its top, a proposal's file, or a
 * format's script.
 *
 * @param file - The file's path inside the `.grimspec`, such as `proposals/fix.patch`.
 * @returns Whether the `.grimspec` keeps it.
 */
export function isKeptInGrimSpec(file: string): boolean {
  const [name, inner, ...more] = file.split('/');
  if (name === undefined || more.length > 0) {
    return false;
  }
  return inner === undefined
    ? FEATURE_FILE.test(name)
    : KEPT_FOLDERS.includes(name) && !NO_FILE.has(inner);
}

/** A `.grimspec` that holds and tracks no `.scriv`, or more than one, where a call takes one. */
export class GrimSpecContentsError extends Error {
  /** The `.grimspec`, by the path the caller gave. */
  readonly grimspec: string;
  /** The path of each `.scriv` that it holds or tracks: none, or more than one. */
  readonly projects: readonly string[];

  /**
   * @param grimspec - The `.grimspec`, by path.
   * @param projects - The path of each `.scriv` that it holds or tracks.
   */
  constructor(grimspec: string, projects: readonly string[]) {
    super(
      projects.length === 0
        ? `${grimspec} holds no Scrivener project, and its list tracks none.`
        : `${grimspec} has more than one Scrivener project: ${projects.join(', ')}.`,
    );
    this.grimspec = grimspec;
    this.projects = projects;
    this.name = 'GrimSpecContentsError';
  }
}

/** A folder that is no `.grimspec` of a `.scriv`: it neither holds the `.scriv` nor tracks it. */
export class NotTrackedError extends Error {
  /**
   * @param grimspec - The folder, by path.
   * @param scriv - The `.scriv`, by path.
   */
  constructor(grimspec: string, scriv: string) {
    super(
      `${grimspec} is not a .grimspec that holds or tracks ${scriv}. Give the .grimspec that does. To have a .grimspec track the .scriv, open the .scriv in GrimSpec and choose In a .grimspec You Choose….`,
    );
    this.name = 'NotTrackedError';
  }
}

/**
 * The Scrivener projects among the folders at the top of a `.grimspec`.
 *
 * @param folders - The names of the folders at its top.
 * @returns The names of the `.scriv` folders among them, in order.
 */
export const projectsInGrimSpec = (folders: readonly string[]) =>
  folders.filter(isProjectFolder).toSorted();

/** A value with every object's keys in order, at every depth. */
function keysInOrder(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(keysInOrder);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const entries = Object.entries(value).toSorted(([one], [other]) => (one < other ? -1 : 1));
  return Object.fromEntries(entries.map(([key, inner]) => [key, keysInOrder(inner)]));
}

/** How far each level of a feature's file indents. */
const INDENT = 2;

/**
 * The text of a feature's file, written the same way every time: its keys in order at every
 * depth, and one entry on each line. So git merges most changes to it line by line, and a real
 * clash shows as a plain conflict.
 *
 * @param value - What the file keeps.
 * @returns The file's text, with a line break at its end.
 */
export const featureText = (value: object) =>
  `${JSON.stringify(keysInOrder(value), undefined, INDENT)}\n`;
