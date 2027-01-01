import * as path from 'node:path';
import { memoryFiles, textBytes } from 'scriv-tools';
import { expect, it } from 'vite-plus/test';
import { ignoreOwnFiles } from './ignored-files.ts';
import { ownFilesIgnored } from './kept-files.ts';

const IGNORES = '/work/Book.grimspec/.gitignore';

it("lists every file of one computer once in the .gitignore, after the person's own lines", async () => {
  const files = memoryFiles([[IGNORES, textBytes('/mine/\n')]]).promises;
  const at = {
    paths: path.posix,
    async changeWhole(file: string, change: (text: string) => string | undefined) {
      const changed = change(await files.readFile(file, 'utf8'));
      if (changed !== undefined) {
        await files.writeFile(file, changed);
      }
    },
  };
  await ignoreOwnFiles(at, '/work/Book.grimspec');
  const once = await files.readFile(IGNORES, 'utf8');
  expect(once).toBe(ownFilesIgnored('/mine/\n'));
  await ignoreOwnFiles(at, '/work/Book.grimspec');
  expect(await files.readFile(IGNORES, 'utf8')).toBe(once);
});
