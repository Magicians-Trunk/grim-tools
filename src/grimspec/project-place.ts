/**
 * The project that a path names, and the `.grimspec` that keeps GrimSpec's files for it. The path is
 * a `.scriv` folder, the `.scrivx` file in one, or a `.grimspec` that holds or tracks the `.scriv`.
 */
import * as path from 'pathe';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { isProjectFile, isThere } from 'scriv-tools';
import {
  grimspecAround,
  GrimSpecContentsError,
  isGrimSpecFolder,
  NotTrackedError,
  projectsInGrimSpec,
} from './grimspec-format.ts';
import { isFolder, placeOf } from './scriv-list.ts';
import { trackedBy } from './track-scriv.ts';

/** A project's place: the `.scriv` for scriv-tools to open, and the `.grimspec` of the project. */
export interface ProjectPlace {
  /** The `.scriv` folder. */
  scriv: string;
  /** The `.grimspec` that holds or tracks it. None for a `.scriv` with none. */
  grimspec: string | undefined;
}

/** The `.scriv` folders at the top of a `.grimspec`, by path, in the order of their names. */
async function heldIn(grimspec: string, files: FileCalls): Promise<string[]> {
  const folders: string[] = [];
  for (const name of await files.readdir(grimspec)) {
    if (await isFolder({ files }, path.join(grimspec, name))) {
      folders.push(name);
    }
  }
  return projectsInGrimSpec(folders).map((name) => path.join(grimspec, name));
}

/** The place of each `.scriv` that the list of a `.grimspec` names, in the order of the list. */
async function placesOnList(grimspec: string, files: FileCalls): Promise<string[]> {
  const tracked = await trackedBy({ files, paths: path }, grimspec);
  return await Promise.all(
    tracked.map((entry) => placeOf({ files, paths: path }, grimspec, entry)),
  );
}

/**
 * Every Scrivener project of a `.grimspec`: the `.scriv` folders at its top, then each `.scriv` that
 * its `grimspec.scriv.json` tracks, there or not.
 *
 * @param grimspec - The `.grimspec` folder.
 * @param files - The file system that holds it, in the promise form of @magicians/filesystem.
 * @returns The path of each `.scriv`, once.
 * @throws ScrivListFileError When the file system refuses a read of its list.
 * @throws NotAListError When its list is no list.
 */
export async function projectsOf(grimspec: string, files: FileCalls): Promise<string[]> {
  const held = await heldIn(grimspec, files);
  return [...new Set([...held, ...(await placesOnList(grimspec, files))])];
}

/** A path with each link in it followed, or the path itself where nothing is there. */
const realPath = async (files: FileCalls, at: string): Promise<string> =>
  (await isThere(files, at)) ? await files.realpath(at) : at;

/** Whether a `.grimspec` holds or tracks a `.scriv`, each by its real path. */
async function keeps(grimspec: string, scriv: string, files: FileCalls): Promise<boolean> {
  const wanted = await realPath(files, scriv);
  const projects = await projectsOf(grimspec, files);
  const real = await Promise.all(projects.map((project) => realPath(files, project)));
  return real.includes(wanted);
}

/**
 * The project that a path names, with its `.grimspec`: the one that the path names, the one around
 * the `.scriv` or around the real one that a link leads to, or `beside`.
 *
 * @param input - A `.grimspec` or `.scriv` folder, or the `.scrivx` file in a `.scriv`, from the
 *   working folder.
 * @param files - The file system that holds it, in the promise form of @magicians/filesystem.
 * @param beside - The `.grimspec` beside the `.scriv` that tracks it.
 * @returns The project's place. A path where nothing is stays as it is, for the open to refuse.
 * @throws {@link GrimSpecContentsError} When a `.grimspec` has no `.scriv`, or more than one.
 * @throws {@link NotTrackedError} When `beside` neither holds nor tracks the `.scriv`.
 */
export async function projectPlace(
  input: string,
  files: FileCalls,
  beside?: string,
): Promise<ProjectPlace> {
  const resolved = path.resolve(input);
  let place: ProjectPlace;
  if (isGrimSpecFolder(resolved) && (await isFolder({ files }, resolved))) {
    const projects = await projectsOf(resolved, files);
    const [only] = projects;
    if (only === undefined || projects.length > 1) {
      throw new GrimSpecContentsError(resolved, projects);
    }
    place = { scriv: only, grimspec: resolved };
  } else {
    const scriv = isProjectFile(resolved) ? path.dirname(resolved) : resolved;
    place = { scriv, grimspec: grimspecAround([scriv, await realPath(files, scriv)]) };
  }
  if (beside === undefined || !(await isThere(files, place.scriv))) {
    return place;
  }
  const keeper = path.resolve(beside);
  if (!(await isFolder({ files }, keeper)) || !(await keeps(keeper, place.scriv, files))) {
    throw new NotTrackedError(keeper, place.scriv);
  }
  return { scriv: place.scriv, grimspec: keeper };
}
