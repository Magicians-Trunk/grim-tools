/**
 * The disk in memory of grim-tools' tests: a `MemoryDisk` under {@link DISK_FOLDER}. A test file
 * puts it in the place of `node:fs` and `node:fs/promises`, and so no test writes to the real disk.
 * A call outside the folder reaches the real module, for what a test only reads. It imports no
 * module of the library's, so a test file can load it while it mocks one.
 */
import * as path from 'node:path';
import { MemoryDisk } from '@magicians/test-utils/memory-disk';

/** The made-up folder that the disk in memory holds. */
export const DISK_FOLDER = path.join(path.sep, 'memory-disk');

const disk = new MemoryDisk(DISK_FOLDER);

/** `node:fs`, with each call in {@link DISK_FOLDER} answered by the disk in memory. */
export const nodeFs = (real: typeof import('node:fs')) => disk.sync(real);

/** `node:fs/promises`, with each call in {@link DISK_FOLDER} answered by the disk in memory. */
export const nodePromises = (real: typeof import('node:fs/promises')) => disk.promises(real);
