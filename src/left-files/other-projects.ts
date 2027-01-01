/** The files of the other projects that a `.grimspec` holds or tracks, which no compile of one takes away. */
import * as path from 'pathe';
import { isThere, openProject, projectDocuments } from 'scriv-tools';
import { keptCompiledFolder } from '../grimspec/feature-files.ts';
import { projectsOf } from '../grimspec/project-place.ts';
import { realPath } from '../run/real-paths.ts';
import { namedFiles } from './named-files.ts';
import { writtenFoldersOf, writtenPlace } from './written-record.ts';
import type { WrittenPlace } from './written-record.ts';

/** Each file that a project's items name. A project that is not on this computer names none. */
async function namesOf({ fileSystem, scriv }: WrittenPlace): Promise<ReadonlySet<string>> {
  if (!(await isThere(fileSystem, scriv))) {
    return new Set();
  }
  const { dir, files, binder } = await openProject(scriv, fileSystem);
  return (await namedFiles({ binder }, projectDocuments(dir, files).promises)).files;
}

/**
 * Each folder that a project can compile to: those of its record, the one that the `.grimspec` keeps,
 * the one that it shares with the compile, and the folders that hold the `.scriv` and the `.grimspec`.
 */
async function foldersOf(place: WrittenPlace, recorded: Iterable<string>): Promise<Set<string>> {
  const { fileSystem, scriv, grimspec, folder } = place;
  const kept = await keptCompiledFolder(fileSystem, path.join(grimspec, path.basename(scriv)));
  return new Set([
    ...recorded,
    ...(kept === undefined ? [] : [path.resolve(grimspec, kept)]),
    folder,
    path.dirname(scriv),
    path.dirname(grimspec),
  ]);
}

/**
 * The real path of each file that another project of the `.grimspec` wrote on this computer, or that
 * one of its items names.
 *
 * @param place - The project whose compile asks, and the folder that it writes to.
 * @throws What the file system or the read of a project gave, where one of them can't be read.
 */
export async function filesOfOthers(place: WrittenPlace): Promise<Set<string>> {
  const { fileSystem, grimspec, folder } = place;
  const own = await realPath(fileSystem, place.scriv);
  const found = new Set<string>();
  for (const scriv of await projectsOf(grimspec, fileSystem)) {
    if ((await realPath(fileSystem, scriv)) === own) {
      continue;
    }
    const other = await writtenPlace({ scriv, grimspec }, folder, fileSystem);
    const recorded = await writtenFoldersOf(other);
    for (const [at, files] of recorded) {
      for (const file of files.keys()) {
        found.add(await realPath(fileSystem, path.join(at, file)));
      }
    }
    const names = await namesOf(other);
    for (const at of await foldersOf(other, recorded.keys())) {
      for (const file of names) {
        found.add(await realPath(fileSystem, path.join(at, file)));
      }
    }
  }
  return found;
}
