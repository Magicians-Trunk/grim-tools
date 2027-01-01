/**
 * The files on the disk that something else changed since a compile wrote them or an ingest took them
 * in, such as another editor. A compile replaces none of them with no word.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { bytesIfThere, sameBytes, textBytes } from 'scriv-tools';
import { projectsOf } from '../grimspec/project-place.ts';
import { hashOf } from '../run/hash-of.ts';
import { realPath } from '../run/real-paths.ts';
import { statusIn } from './git-status.ts';
import { withoutLook } from './updated-files.ts';
import { writtenFoldersOf, writtenPlace } from './written-record.ts';
import type { WrittenPlace } from './written-record.ts';

/** Whether git has a file committed with these bytes, which it has on the disk now. */
type CommittedLook = (file: string, now: Uint8Array) => Promise<boolean>;

/**
 * The look at what git has committed. It asks git once, at its first call, of all the files. A file that
 * changed since then has other bytes than git was asked of, so it counts as not committed. So does each
 * file where git can't be read, as with an index of a version that isomorphic-git does not know.
 *
 * @param files - The full path of each file that a call can ask of.
 */
export function committedLook(
  fileSystem: FileCalls,
  folder: string,
  files: readonly string[],
): CommittedLook {
  async function asked(): Promise<Map<string, Uint8Array>> {
    const held = new Map<string, Uint8Array>();
    for (const file of files) {
      const bytes = await bytesIfThere(fileSystem, file);
      if (bytes !== undefined) {
        held.set(path.relative(folder, file), bytes);
      }
    }
    const status = await statusIn(fileSystem, folder, [...held.keys()]).catch(() => undefined);
    return new Map([...held].filter(([file]) => status?.get(file)));
  }
  let committed: ReturnType<typeof asked> | undefined;
  return async (file, now) => {
    const was = (await (committed ??= asked())).get(path.relative(folder, file));
    return was !== undefined && sameBytes(was, now);
  };
}

/**
 * The hashes that the records of the `.grimspec` have of each file, by its real path. What an ingest took
 * in counts only while the project holds an item that the ingest made from it. A file whose changes came
 * into items counts only while the project holds them.
 */
async function recordedHashes(
  { fileSystem, scriv, grimspec, folder }: WrittenPlace,
  items: ReadonlySet<string>,
): Promise<Map<string, Set<string>>> {
  const own = await realPath(fileSystem, scriv);
  const hashes = new Map<string, Set<string>>();
  for (const each of await projectsOf(grimspec, fileSystem)) {
    const isOwn = (await realPath(fileSystem, each)) === own;
    const place = await writtenPlace({ scriv: each, grimspec }, folder, fileSystem);
    const isWithout = withoutLook(place);
    for (const [at, files] of await writtenFoldersOf(place)) {
      for (const [file, entry] of files) {
        const { hash, items: made } = entry;
        // Changes of the project's metadata belong to no item.
        const isIn = !made?.length || (isOwn && made.some((id) => items.has(id)));
        if (isIn && !(await isWithout(entry))) {
          const real = await realPath(fileSystem, path.join(at, file));
          hashes.set(real, (hashes.get(real) ?? new Set()).add(hash));
        }
      }
    }
  }
  return hashes;
}

/** Whether something else changed a file that a compile is about to write, by its full path. */
export type ChangedLook = (file: string, content: string | Uint8Array) => Promise<boolean>;

/** The look where no record knows a file: a file that is there changed unless git has it committed. */
export function uncommittedLook(
  fileSystem: FileCalls,
  folder: string,
  files: readonly string[],
): ChangedLook {
  const isCommitted = committedLook(fileSystem, folder, files);
  return async (file) => {
    const now = await bytesIfThere(fileSystem, file);
    return now !== undefined && !(await isCommitted(file, now));
  };
}

/**
 * Looks at the files that a compile is about to write. A file with the bytes that the compile writes,
 * and one that is not there, did not change. With no record of a file, it changed unless git has it
 * committed as it is.
 *
 * @param place - The folder that the compile writes to, and where the record is.
 * @param items - The IDs of the items that the project holds, as `itemIds` gives them.
 * @param files - The full path of each file that the compile writes.
 * @returns The look at one file. It reads the file again at each call.
 */
export async function changedLook(
  place: WrittenPlace,
  items: ReadonlySet<string>,
  files: readonly string[],
): Promise<ChangedLook> {
  const { fileSystem } = place;
  const isCommitted = committedLook(fileSystem, place.folder, files);
  const recorded = await recordedHashes(place, items);
  return async (file, content) => {
    const now = await bytesIfThere(fileSystem, file);
    const bytes = typeof content === 'string' ? textBytes(content) : content;
    if (now === undefined || sameBytes(now, bytes)) {
      return false;
    }
    const hashes = recorded.get(await realPath(fileSystem, file));
    return hashes === undefined ? !(await isCommitted(file, now)) : !hashes.has(await hashOf(now));
  };
}
