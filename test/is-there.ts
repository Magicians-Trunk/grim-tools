/** Whether a project's files hold a file or a folder, for the tests that look at what a call kept. */
import type { FileCalls } from '@magicians/filesystem/file-calls';

/** Nothing is there for a path that the files do not hold. Any other failure again. */
function notHeld(failed: unknown): false {
  if (Reflect.get(Object(failed), 'code') !== 'ENOENT') {
    throw failed;
  }
  return false;
}

/** Whether something is at a path of the files. It reads no file. */
export const isThere = (files: Pick<FileCalls, 'access'>, at: string): Promise<boolean> =>
  files.access(at).then(() => true, notHeld);
