/** The fixture project on the disk in memory, for the tests of commands. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fixtureCopy } from './fixture-project.ts';
import { DISK_FOLDER } from './memory-node-fs.ts';

/** Writes files, with the folders they are in. */
export function writeFiles(files: Iterable<readonly [string, string | Uint8Array]>): void {
  for (const [file, content] of files) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

/** A new folder on the disk in memory. */
export const newFolder = (): string => fs.mkdtempSync(path.join(DISK_FOLDER, 'project-'));

/** Writes the fixture project to a `.scriv` folder, and gives the folder back. */
export function writeProject(scriv: string): string {
  writeFiles(fixtureCopy(scriv));
  return scriv;
}

/**
 * A new folder that git takes for no repository: its `.git` names no git folder, so git looks no
 * further up.
 */
export function outsideRepo(): string {
  const folder = newFolder();
  fs.writeFileSync(path.join(folder, '.git'), 'gitdir: no-such-git-folder\n');
  return folder;
}
