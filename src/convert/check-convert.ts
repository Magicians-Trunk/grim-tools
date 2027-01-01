/** What a convert would do, and what stops it. Nothing here writes a file. */
import { isOutside } from 'scriv-tools';
import { grimspecAround, projectsInGrimSpec } from '../grimspec/grimspec-format.ts';
import { GRIMSPEC_IGNORES, ownFolderIn, VIEWS_FOLDER } from '../grimspec/kept-files.ts';
import { isFolder, SCRIV_LIST } from '../grimspec/scriv-list.ts';
import { othersTracked } from '../grimspec/track-scriv.ts';
import { isSamePlace } from '../run/real-paths.ts';
import {
  grimspecBeside,
  isSpare,
  isTaken,
  pathsUnder,
  refuseLeaving,
  refuseLinks,
  refuseTaken,
  SCRIVENER_LOCK,
} from './convert-files.ts';
import type { ConvertFiles, CopyAsked } from './convert-files.ts';
import { ConvertError } from './convert-words.ts';
import type { ConvertWords } from './convert-words.ts';
import { isProvenLeft, unprovenLeft } from './left-behind.ts';
import { isOutsideGit } from './own-repository.ts';
import { CONVERT_MARK, STAGED } from './run-names.ts';

/** How a convert makes the `.grimspec`: around the `.scriv` where it is, or around a copy of it. */
export type ConvertWay = 'wrap' | 'copy';

/** What a convert takes. */
export interface ConvertAsked extends CopyAsked {
  /** The `.scriv`. */
  root: string;
  /** What happens to the `.scriv`: it moves into the `.grimspec`, or a copy of it goes there. */
  way: ConvertWay;
  /** The `.grimspec` beside the `.scriv` that keeps its files, if one does. */
  beside?: string | undefined;
  /**
   * Whether the `.grimspec` gets a git repository of its own. By default, it does outside any other
   * repository. One that has a repository keeps it.
   */
  git?: boolean | undefined;
}

/** What a convert does, once nothing stops it. */
export interface ConvertPlan {
  /** The `.grimspec` that holds the `.scriv` after. */
  grimspec: string;
  /** The place of the `.scriv` in it. */
  inside: string;
  /** Whether the convert makes the `.grimspec`: not where it is the one that keeps the files. */
  makes: boolean;
  /** Whether the `.grimspec` gets a git repository. */
  git: boolean;
  /** Each file and folder at the top of the `.grimspec` that comes from the one beside the `.scriv`. */
  takes: {
    /** Where the file or folder is now. */
    from: string;
    /** Where the convert puts it. */
    to: string;
    /** Whether it leaves its old place. One that stays is copied. */
    goes: boolean;
  }[];
  /** The real path of the `.grimspec` that keeps the files of the `.scriv` now, if one does. */
  beside: string | undefined;
  /** Each path to the `.scriv`: the one given, and its real path. */
  roots: string[];
  /** Each path that is to go from its place: the `.scriv` that moves, and the files that go with it. */
  leaves: string[];
  /** What the person should know of, in the caller's words. */
  warnings: string[];
}

/** What a `.grimspec` beside a `.scriv` keeps besides the files that its `.scriv` files share. */
const NOT_SHARED = new Set([SCRIV_LIST, '.git', VIEWS_FOLDER]);

/** The names in a folder: none where nothing is there. */
const namesAt = async (at: ConvertFiles, folder: string) =>
  (await isTaken(at, folder))
    ? (await at.files.readdir(folder)).filter(
        (name) => ![STAGED, CONVERT_MARK].some((end) => name.endsWith(end)),
      )
    : [];

/** A `.scriv`'s own folder in the `.grimspec` beside it. */
const ownFolder = ({ paths }: ConvertFiles, beside: string, real: string) =>
  paths.join(beside, ownFolderIn(paths.relative(beside, real).split(paths.sep).join('/')));

/** One file or folder that a convert takes into the `.grimspec`. */
export type Taken = ConvertPlan['takes'][number];

/** Whether a convert takes a `.gitignore`, whose lines can join those of one that is there. */
export const isIgnores = ({ paths }: ConvertFiles, { to }: Taken) =>
  paths.basename(to) === GRIMSPEC_IGNORES;

/**
 * Stops where two of the files and folders that a convert takes have one name, where one of them has
 * the name of something else in the `.grimspec`, or where one of them can't be copied. A link among
 * them may not lead out of `beside`, the `.grimspec` that gives them.
 */
async function refuseClash(
  at: ConvertFiles,
  beside: string | undefined,
  takes: readonly Taken[],
  words: ConvertWords,
) {
  if (beside === undefined) {
    return;
  }
  const names = new Set<string>();
  for (const taken of takes) {
    const { from, to } = taken;
    await refuseLeaving(at, beside, from, words);
    if (await isFolder(at, from)) {
      await refuseLinks(at, from, words, { within: beside });
    }
    if (isIgnores(at, taken)) {
      continue;
    }
    if (names.has(to) || ((await isTaken(at, to)) && !(await isSpare(at, from, to)))) {
      const name = at.paths.basename(to);
      throw new ConvertError('alreadyThere', words.alreadyThere({ name, path: to }));
    }
    names.add(to);
  }
}

/** Stops where a `.grimspec` that is to give its files holds a `.scriv` of its own. */
async function refuseHolding(at: ConvertFiles, beside: string, words: ConvertWords) {
  const projects: string[] = [];
  for (const name of projectsInGrimSpec(await at.files.readdir(beside))) {
    if (await isFolder(at, at.paths.join(beside, name))) {
      projects.push(name);
    }
  }
  if (projects.length > 0) {
    throw new ConvertError('holdsProject', words.holdsProject({ grimspec: beside, projects }));
  }
}

/**
 * A warning of each link in a folder that a move breaks: one that leads out of the folder by a relative
 * path, or one that leads by a full path into what moves.
 *
 * @param at - Where the folder is.
 * @param root - The folder that moves.
 * @param words - The words of each warning.
 * @param moving - Each folder that moves along. None by default.
 * @param stays - Whether the link at a path in the folder is still a link after the move. Each one is by default.
 */
export async function brokenLinks(
  at: ConvertFiles,
  root: string,
  words: ConvertWords,
  moving: readonly string[] = [],
  stays: (path: string) => boolean = () => true,
) {
  const { files, paths } = at;
  const warnings: string[] = [];
  const places = new Set<string>();
  for (const folder of [root, ...moving]) {
    places.add(paths.resolve(folder)).add(await files.realpath(folder));
  }
  for (const { path, isLink } of await pathsUnder(at, root)) {
    if (isLink && stays(path)) {
      const link = paths.join(root, path);
      const to = await files.readlink(link);
      const leads = paths.resolve(paths.dirname(link), to);
      // A full path leads to one place from every folder.
      const isFull = paths.resolve(link, to) === leads;
      const breaks = isFull
        ? [...places].some((place) => !isOutside(place, leads))
        : isOutside(root, leads);
      if (breaks) {
        warnings.push(words.linkBreaks({ path: link, to }));
      }
    }
  }
  return warnings;
}

/** Stops where Scrivener has a project open that is to move. */
export async function refuseOpen(at: ConvertFiles, root: string, words: ConvertWords) {
  if (await isTaken(at, at.paths.join(root, SCRIVENER_LOCK))) {
    const about = { name: at.paths.basename(root), path: root };
    throw new ConvertError('scrivenerHolds', words.scrivenerHolds(about));
  }
}

/**
 * What a convert does, once nothing stops it. It writes nothing.
 *
 * @param at - Where the project is.
 * @param asked - The project, and how to convert it.
 * @returns The places of the convert, and its warnings.
 * @throws {@link ConvertError} When the project is in a `.grimspec` already, when it would move and
 *   is a link or Scrivener has it open, and when a copy would hold a link that leads to no file or out. Also
 *   when its `.grimspec` is there already or tracks other projects too, and when the `.grimspec` that
 *   keeps its files holds a project.
 */
export async function checkConvert(at: ConvertFiles, asked: ConvertAsked): Promise<ConvertPlan> {
  const { files, paths } = at;
  const { root, way, words } = asked;
  const about = { name: paths.basename(root), path: root };
  if (grimspecAround([root], paths) !== undefined) {
    throw new ConvertError('inOne', words.inOne(about));
  }
  const real = await files.realpath(root);
  if (grimspecAround([real], paths) !== undefined) {
    throw new ConvertError('inOne', words.inOne(about));
  }
  if (way === 'wrap') {
    if ((await files.lstat(root)).isSymbolicLink()) {
      throw new ConvertError('isLink', words.isLink({ ...about, to: real }));
    }
    await refuseOpen(at, root, words);
  } else {
    await refuseLinks(at, root, words);
  }
  const grimspec = grimspecBeside(paths, root);
  const inside = paths.join(grimspec, about.name);
  const beside = asked.beside === undefined ? undefined : await files.realpath(asked.beside);
  const makes =
    beside === undefined ||
    !(await isTaken(at, grimspec)) ||
    !(await isSamePlace(files, beside, grimspec));
  const roots = [root, real];
  const others = beside === undefined ? [] : await othersTracked(at, beside, roots);
  if (!makes && others.length > 0) {
    const given = { name: about.name, grimspec, others };
    throw new ConvertError('tracksOthers', words.tracksOthers(given));
  }
  if (!makes || !(await isProvenLeft(at, grimspec, root))) {
    await refuseTaken(at, makes ? grimspec : inside, words);
  }
  if (beside !== undefined) {
    await refuseHolding(at, beside, words);
  }
  const own = beside === undefined ? undefined : ownFolder(at, beside, real);
  const ownNames = own === undefined ? [] : await namesAt(at, own);
  const shared = beside === undefined || !makes ? [] : await namesAt(at, beside);
  const isIn = (from: string, goes: boolean) => (name: string) => ({
    from: paths.join(from, name),
    to: paths.join(grimspec, name),
    goes,
  });
  const takes = [
    ...shared.filter((name) => !NOT_SHARED.has(name)).map(isIn(beside!, others.length === 0)),
    ...ownNames.map(isIn(own!, true)),
  ];
  await refuseClash(at, beside, takes, words);
  const left = await unprovenLeft(at, grimspec, root);
  return {
    grimspec,
    inside,
    makes,
    git:
      (asked.git ?? (await isOutsideGit(files, paths.dirname(root)))) &&
      (makes || !(await isTaken(at, paths.join(grimspec, '.git')))),
    takes,
    beside,
    roots,
    leaves: [
      ...(way === 'wrap' ? [root] : []),
      ...takes.filter(({ goes }) => goes).map(({ from }) => from),
    ],
    warnings: [
      ...(way === 'wrap' ? await brokenLinks(at, root, words) : []),
      ...left.map((path) => words.leftBehind({ path })),
    ],
  };
}
