/** Reads of a project's files, with their real paths in one form on every system. */
import type { FileCalls } from '@magicians/filesystem/file-calls';

/** The calls that find the files and read them. */
export type ProjectReads = Pick<
  FileCalls,
  'lstat' | 'open' | 'readFile' | 'readdir' | 'realpath' | 'stat'
>;

/** What a path of Windows starts with. */
export const DRIVE = /^[A-Za-z]:|^[\\/]{2}/;

/** The bits of a file's mode that let it run. */
const RUNS = 0o111;

/** What a script that the system can start begins with. */
const SCRIPT_START = [0x23, 0x21];

/** A path with `/` between its parts. Only a path of Windows changes: elsewhere `\` is in a name. */
export const slashed = (at: string) => (DRIVE.test(at) ? at.replaceAll('\\', '/') : at);

/** The real path of a file, with `/` between its parts on every system. */
export const realOf = async (fileSystem: ProjectReads, at: string) =>
  slashed(await fileSystem.realpath(at));

/** Whether the system could start a file: it has the bit for it, or a script's first mark. */
export async function canStart(fileSystem: ProjectReads, at: string): Promise<boolean> {
  const { mode } = await fileSystem.stat(at);
  if ((mode & RUNS) !== 0) {
    return true;
  }
  const start = new Uint8Array(SCRIPT_START.length);
  const file = await fileSystem.open(at, 'r');
  try {
    await file.read(start, 0, start.length, 0);
  } finally {
    await file.close();
  }
  return SCRIPT_START.every((byte, index) => start[index] === byte);
}
