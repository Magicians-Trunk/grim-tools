/**
 * The files of the real output folder, as a run on copies takes them: each by its path in the folder,
 * with what it holds.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { linkOutOf, sameBytes } from 'scriv-tools';
import { folded } from './file-names.ts';
import { isIn, realPath } from './real-paths.ts';
import { shownText } from './tool-lines.ts';

/** The bytes of a megabyte. */
const MEGABYTE = 1_000_000;

/** The most megabytes that the copies of one node hold together. */
export const COPY_LIMIT_MB = 10;

/** The most bytes that the copies of one node hold together. */
export const COPY_LIMIT = COPY_LIMIT_MB * MEGABYTE;

/** The parts of a megabyte that a size rounds up to. */
const TENTHS = 10;

/** A size in megabytes, as a line says it. */
export const megabytes = (size: number) => `${Math.ceil((size / MEGABYTE) * TENTHS) / TENTHS} MB`;

/** The bits of a file's mode that say who may read, write and run it. */
const PERMISSIONS = 0o777;

/** The mode of a file that only the last commit has. */
const PLAIN_MODE = 0o644;

/** What reads a file as the last commit of its repository has it. None where git doesn't track it. */
export type CommittedReader = (file: string) => Promise<Uint8Array | undefined>;

/** The real places that a run reads files from. */
export interface RealPlaces {
  fileSystem: FileCalls;
  /** The output folder, as given and with its links followed. */
  output: { given: string; real: string };
  /** The path that the compile saves to, without its extension. */
  outputName: string;
  /** The project's own files, which a placeholder of the run names. */
  own: string[];
  committed?: CommittedReader | undefined;
}

/** A file of the output folder that a run copies. */
export interface OutputFile {
  /** Its path in the output folder. */
  inside: string;
  /** Its full path. */
  real: string;
  /** How many bytes it holds. */
  size: number;
  /** What it holds. None for a file over the limit. */
  bytes?: Uint8Array;
  /** Who may read, write and run it. */
  mode: number;
  /** Where it leads, where it is a link. */
  leadsTo?: string;
  /** How the last commit differs from the disk, where the copy holds what the commit has. */
  committed?: 'changed' | 'gone';
}

/** The path of a file from the output folder, or none for one outside it. */
export async function insideOutput(
  { fileSystem, output }: RealPlaces,
  at: string,
): Promise<string | undefined> {
  const real = path.join(await realPath(fileSystem, path.dirname(at)), path.basename(at));
  for (const [folder, file] of [
    [output.given, at],
    [output.real, real],
  ] as const) {
    if (isIn(folder, file)) {
      // Letter case can differ, so the length of the folder says where the file's own path starts.
      return file.split('/').slice(folder.split('/').length).join('/');
    }
  }
  return undefined;
}

/**
 * The first link on the way to a file of the output folder that leads out of the folder, as a line
 * says it.
 */
export async function leavingLink(
  { fileSystem, output }: RealPlaces,
  inside: string,
): Promise<string | undefined> {
  const leaving = await linkOutOf(fileSystem, output.real, path.join(output.real, inside));
  return (
    leaving &&
    `${shownText(leaving.link)} is a link out of the output folder, to ${shownText(leaving.to)}`
  );
}

/**
 * Reads a file of the output folder, or gives nothing where neither the disk nor the last commit has a
 * file there.
 *
 * @throws Where the disk has the file, and can't read it.
 */
export async function outputFile(
  { fileSystem, output, committed }: RealPlaces,
  inside: string,
): Promise<OutputFile | undefined> {
  const real = path.join(output.real, inside);
  const stats = await fileSystem.stat(real).catch(() => undefined);
  if (stats === undefined) {
    const bytes = await committed?.(real);
    return (
      bytes && { inside, real, size: bytes.length, bytes, mode: PLAIN_MODE, committed: 'gone' }
    );
  }
  if (!stats.isFile()) {
    return undefined;
  }
  const target = await realPath(fileSystem, real);
  const kept = await committed?.(target);
  const size = kept?.length ?? stats.size;
  // A disk that ignores letter case gives the name as it keeps it, which is no link.
  const leadsTo = folded(target) === folded(real) ? {} : { leadsTo: target };
  const found = { inside, real, size, mode: stats.mode & PERMISSIONS, ...leadsTo };
  if (size > COPY_LIMIT) {
    return found;
  }
  if (kept === undefined) {
    return { ...found, bytes: await fileSystem.readFile(target) };
  }
  const isChanged =
    stats.size !== kept.length || !sameBytes(kept, await fileSystem.readFile(target));
  return { ...found, bytes: kept, ...(isChanged ? { committed: 'changed' } : {}) };
}
