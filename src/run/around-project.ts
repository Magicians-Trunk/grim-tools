/** What is around a project, as a yes to its tools looks at it: its folders, and the files that git tracks. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { at, openRepository } from '@magicians/git-repository';
import { listFiles } from 'isomorphic-git';
import * as path from 'pathe';
import type { ProjectPlace } from '../grimspec/project-place.ts';

/** Where a project is: the folders that hold it, and the files that git tracks around it. */
export interface AroundProject {
  /** The project, its `.grimspec`, and the top of the git work tree of each. */
  roots: string[];
  /** The top of each git work tree that holds it. None for a project in no repository. */
  tops: string[];
  /** The full path of each file that git tracks there, or without git, of each file in the project. */
  tracked: () => Promise<string[]>;
}

/** Each file in a folder, and in each folder in it. */
async function filesUnder(folder: string, fileSystem: FileCalls): Promise<string[]> {
  const entries = await fileSystem.readdir(folder, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map(({ parentPath, name }) => path.join(parentPath, name));
}

/**
 * Where a project is, with the git work trees that hold it and its `.grimspec`.
 *
 * @param place - The project's `.scriv`, and the `.grimspec` that keeps its files, if one does.
 * @param fileSystem - The file system that holds them.
 */
export async function aroundProject(
  { scriv, grimspec }: ProjectPlace,
  fileSystem: FileCalls,
): Promise<AroundProject> {
  const folders = [scriv, ...(grimspec === undefined ? [] : [grimspec])];
  const opened = await Promise.all(folders.map((each) => openRepository(each, fileSystem)));
  const repositories = [
    ...new Map(opened.flatMap((each) => (each === undefined ? [] : [[each.top, each]]))).values(),
  ];
  const tops = repositories.map(({ top }) => top);
  return {
    roots: [...folders, ...tops],
    tops,
    async tracked() {
      const listed = await Promise.all(
        repositories.length > 0
          ? repositories.map(async (repository) =>
              (await listFiles({ ...at(repository) })).map((file) =>
                path.join(repository.top, file),
              ),
            )
          : folders.map((folder) => filesUnder(folder, fileSystem)),
      );
      return listed.flat();
    },
  };
}
