/**
 * The folder that one run of the graph's tools works in, in the `.grimspec`: a copy of the project, a
 * copy of the formats' scripts, and the files that a whole compile writes. The run removes it when it ends.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { z } from 'zod';
import { bytesIfThere, linkOutOf, sameBytes, writeFileWholeAsync } from 'scriv-tools';
import type { Project } from 'scriv-tools';
import { UnchangedError } from '../compile/compile-graph-error.ts';
import { scriptsHeld } from '../grimspec/kept-scripts.ts';
import { GRIMSPEC_IGNORES, UNCOMPILE_FOLDER, uncompileIgnored } from '../grimspec/kept-files.ts';
import { reasonOf } from './tools.ts';

/** Where one run works. */
export interface RunPlace {
  /** The run's own folder, which holds the others. */
  own: string;
  /** The copy of the `.scriv`. */
  project: string;
  /** The folder that takes the compiled files. */
  output: string;
  /** What the tools get in place of the `.grimspec`: a folder with a copy of its `scripts/` alone. */
  grimspec?: string | undefined;
}

/** The folder of one run. */
export interface RunFolder extends RunPlace {
  /**
   * Removes the folder, with all in it, and what the run added to the `.gitignore`. Where it can't, it
   * warns with the folder that stays.
   */
  remove(): Promise<void>;
}

/** What tools changed in a copy of a project, each file by its path inside the `.scriv`. */
export interface FolderChanges {
  /** The files that are new, or that hold something else now. */
  written: [string, Uint8Array][];
  /** The files that are gone. */
  removed: string[];
}

/** The file in a run's folder that says which program made it, and in which process. */
export const RUN_MARK = 'grimspec-run.json';

/** What marks the folder of a run, so that its own program can remove it after a crash. */
const runMark = z.strictObject({
  /** The program that runs the tools. */
  app: z.string(),
  /** The ID of its process. */
  pid: z.number().int().positive(),
  /** The computer's name, since two can share one folder. */
  host: z.string(),
});

/** What marks the folder of a run, so that its own program can remove it after a crash. */
export interface RunMark extends z.infer<typeof runMark> {}

/** The error of a removal of the folder of all the runs, by what it says of the folder. */
const FOLDER_IS = { inUse: 'ENOTEMPTY', gone: 'ENOENT' } as const;

/**
 * Makes the `.gitignore` of the `.grimspec` list the folder of the runs.
 *
 * @returns What takes back the lines that it added, unless the file changed since.
 */
async function ignoreRuns(grimspec: string, fileSystem: FileCalls): Promise<() => Promise<void>> {
  const file = path.join(grimspec, GRIMSPEC_IGNORES);
  const read = () => bytesIfThere(fileSystem, file);
  const before = await read();
  const ignoring = uncompileIgnored(new TextDecoder().decode(before));
  if (ignoring !== undefined) {
    await writeFileWholeAsync(fileSystem, file, ignoring);
  }
  return async () => {
    if (ignoring === undefined || new TextDecoder().decode(await read()) !== ignoring) {
      return;
    }
    await (before === undefined
      ? fileSystem.rm(file)
      : writeFileWholeAsync(fileSystem, file, before));
  };
}

/** Writes a file, with the folders that it is in. */
export async function writeInto(
  fileSystem: FileCalls,
  file: string,
  data: Uint8Array | string,
  mode?: number,
): Promise<void> {
  await fileSystem.mkdir(path.dirname(file), { recursive: true });
  await fileSystem.writeFile(file, data, mode === undefined ? undefined : { mode });
}

/** The path of each file of a project in the files that hold it, with those not read in yet. */
export const filesOf = ({ dir, files }: Pick<Project, 'dir' | 'files'>): string[] =>
  [...files.all().keys(), ...files.unread()].filter((file) => file.startsWith(`${dir}/`));

/** The files of a project, with the `.grimspec` that keeps the scripts of its formats. */
export type HeldProject = Pick<Project, 'dir' | 'files'> & {
  /** The full path of the `.grimspec`. */
  grimspec: string;
  /** Leaves the scripts out of the copy, for a run whose nodes take none. */
  withoutScripts?: boolean;
};

/** Copies the project and its formats' scripts to a run's folder, as the files in memory hold them. */
async function copyProject(
  held: HeldProject,
  { project, grimspec }: Pick<Required<RunPlace>, 'project'> & { grimspec: string },
  fileSystem: FileCalls,
): Promise<void> {
  const { dir, files } = held;
  const copies = [
    ...filesOf(held).map((file) => [file, path.join(project, path.relative(dir, file))] as const),
    ...(held.withoutScripts ? [] : scriptsHeld(files, held.grimspec)).map(
      (file) => [file, path.join(grimspec, path.relative(held.grimspec, file))] as const,
    ),
  ];
  await fileSystem.mkdir(grimspec, { recursive: true });
  await fileSystem.mkdir(project, { recursive: true });
  for (const [file, to] of copies) {
    await writeInto(fileSystem, to, await files.promises.readFile(file));
  }
}

/**
 * What tools changed in a copy of a project. A link is no file of the project's, so it counts for
 * nothing.
 *
 * @param project - The project as it was copied, in memory.
 * @param copy - The folder of the copy.
 * @param fileSystem - Where the copy is.
 * @returns The files written and removed there.
 */
export async function changesIn(
  project: Pick<Project, 'dir' | 'files'>,
  copy: string,
  fileSystem: FileCalls,
): Promise<FolderChanges> {
  const inside = (file: string) => path.relative(project.dir, file);
  const before = new Set(filesOf(project).map(inside));
  const entries = await fileSystem.readdir(copy, { withFileTypes: true, recursive: true });
  const written: FolderChanges['written'] = [];
  for (const entry of entries.filter((each) => each.isFile())) {
    const file = path.relative(copy, path.join(entry.parentPath, entry.name));
    const now = await fileSystem.readFile(path.join(copy, file));
    const was = before.delete(file)
      ? await project.files.promises.readFile(path.join(project.dir, file))
      : undefined;
    if (!sameBytes(was, now)) {
      written.push([file, now]);
    }
  }
  return { written, removed: [...before] };
}

/** The names in a run's folder. None where the folder is gone, as when another open removed it. */
async function namesIn(own: string, fileSystem: FileCalls): Promise<string[]> {
  try {
    return await fileSystem.readdir(own);
  } catch (failed) {
    if (Reflect.get(Object(failed), 'code') === FOLDER_IS.gone) {
      return [];
    }
    throw failed;
  }
}

/**
 * Removes a run's folder, and its mark last. So a removal that a quit breaks off leaves a folder that
 * the next one still knows.
 */
async function removeOwn(own: string, fileSystem: FileCalls): Promise<void> {
  for (const name of await namesIn(own, fileSystem)) {
    if (name !== RUN_MARK) {
      await fileSystem.rm(path.join(own, name), { recursive: true, force: true });
    }
  }
  await fileSystem.rm(own, { recursive: true, force: true });
}

/**
 * Removes a run's folder, and the folder of all the runs once it is empty. It then takes back what the
 * run added to the `.gitignore`, which a run beside it still needs.
 */
async function removeRun(
  own: string,
  fileSystem: FileCalls,
  takeBack: () => Promise<void>,
): Promise<void> {
  await removeOwn(own, fileSystem);
  try {
    await fileSystem.rmdir(path.dirname(own));
  } catch (failed) {
    const code: unknown = Reflect.get(Object(failed), 'code');
    if (code === FOLDER_IS.inUse) {
      return;
    }
    if (code !== FOLDER_IS.gone) {
      throw failed;
    }
  }
  await takeBack();
}

/** Where a new run works, in the `.grimspec` that keeps the graph. It makes nothing there. */
export function runPlace(
  grimspec: string,
  project: Pick<Project, 'dir'>,
): RunPlace & {
  /** The folder that stands in for the `.grimspec`. A new run always has one. */
  grimspec: string;
} {
  const own = path.join(grimspec, UNCOMPILE_FOLDER, crypto.randomUUID());
  return {
    own,
    project: path.join(own, 'project', path.basename(project.dir)),
    output: path.join(own, 'output'),
    grimspec: path.join(own, 'grimspec'),
  };
}

/**
 * Makes the folder of one run, with a copy of the project and of its formats' scripts in it, and an
 * empty folder for the files
 * that the compile writes.
 *
 * @param place - Where the run works, as `runPlace` gives it.
 * @param project - The project, in memory, with the `.grimspec` that keeps the graph.
 * @param fileSystem - Where the folder goes.
 * @param warn - Takes the line that says which folder stays, where it can't be removed.
 * @param mark - What marks the folder, for a program that removes the folders of its ended runs.
 * @returns The folder.
 * @throws UnchangedError Where a link leads the folder, or the `.gitignore`, out of the `.grimspec`.
 */
export async function makeRunFolder(
  place: ReturnType<typeof runPlace>,
  project: HeldProject,
  fileSystem: FileCalls,
  warn: (line: string) => void,
  mark?: RunMark,
): Promise<RunFolder> {
  for (const at of [place.own, path.join(project.grimspec, GRIMSPEC_IGNORES)]) {
    const leaving = await linkOutOf(fileSystem, project.grimspec, at);
    if (leaving !== undefined) {
      throw new UnchangedError(
        `${leaving.link} is a link that leads out of ${project.grimspec}, to ${leaving.to}`,
        ' Remove the link, then run it again.',
      );
    }
  }
  const takeBack = await ignoreRuns(project.grimspec, fileSystem);
  const remove = () =>
    removeRun(place.own, fileSystem, takeBack).catch((failed: unknown) =>
      warn(
        `The folder ${place.own} stays, because its removal failed: ${reasonOf(failed)} Remove it yourself.`,
      ),
    );
  try {
    await fileSystem.mkdir(place.output, { recursive: true });
    if (mark !== undefined) {
      await fileSystem.writeFile(path.join(place.own, RUN_MARK), JSON.stringify(mark));
    }
    await copyProject(project, place, fileSystem);
  } catch (failed) {
    await remove();
    throw failed;
  }
  return { ...place, remove };
}

/** The mark in a run's folder. None where the folder has none, or a file that is no mark. */
async function markIn(own: string, fileSystem: FileCalls): Promise<RunMark | undefined> {
  const text = await bytesIfThere(fileSystem, path.join(own, RUN_MARK));
  try {
    return runMark.parse(JSON.parse(new TextDecoder().decode(text)));
  } catch {
    // aislop-ignore-next-line ai-slop/hidden-fallback -- a folder with no mark is another program's
    return undefined;
  }
}

/**
 * Removes the folder of each run that ended with no removal, as in a crash. A folder with no mark
 * stays, and so does one of another program's.
 *
 * @param grimspec - The `.grimspec` whose runs it looks at.
 * @param fileSystem - Where it is.
 * @param isEnded - Whether the run of a mark has ended, by the mark and the run's folder. It ends first
 *   what that run left half way.
 */
export async function removeEndedRuns(
  grimspec: string,
  fileSystem: FileCalls,
  isEnded: (mark: RunMark, own: string) => boolean | Promise<boolean>,
): Promise<void> {
  const [folder] = (await fileSystem.readdir(grimspec, { withFileTypes: true })).filter(
    (entry) => entry.name === UNCOMPILE_FOLDER && entry.isDirectory(),
  );
  if (folder === undefined) {
    return;
  }
  const runs = path.join(grimspec, UNCOMPILE_FOLDER);
  const entries = await fileSystem.readdir(runs, { withFileTypes: true });
  for (const entry of entries.filter((each) => each.isDirectory())) {
    const own = path.join(runs, entry.name);
    const mark = await markIn(own, fileSystem);
    if (mark !== undefined && (await isEnded(mark, own))) {
      await removeRun(own, fileSystem, async () => {});
    }
  }
}
