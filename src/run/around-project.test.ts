import * as path from 'node:path';
import { disk } from '@magicians/filesystem/disk';
import { commitFiles, initRepo } from '@magicians/test-utils/disk-repos';
import { describe, expect, it, vi } from 'vite-plus/test';
import { newFolder, outsideRepo, writeFiles } from '../../test/disk-project.ts';
import { aroundProject } from './around-project.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

describe('aroundProject', () => {
  it('gives the files that git tracks around the project, once for one work tree', async () => {
    const top = newFolder();
    await initRepo(top);
    await commitFiles(top, { 'tidy.sh': 'one' }, 'A tool');
    const grimspec = path.join(top, 'Book.grimspec');
    const scriv = path.join(grimspec, 'Book.scriv');
    writeFiles([[path.join(scriv, 'Book.scrivx'), 'not tracked']]);
    const { roots, tops, tracked } = await aroundProject({ scriv, grimspec }, disk);
    expect(roots).toEqual([scriv, grimspec, top]);
    expect(tops).toEqual([top]);
    expect(await tracked()).toEqual([path.join(top, 'tidy.sh')]);
  });

  it('gives each file in the project where no git holds it', async () => {
    const scriv = path.join(outsideRepo(), 'Book.scriv');
    writeFiles([[path.join(scriv, 'Files', 'a.rtf'), 'words']]);
    const { roots, tops, tracked } = await aroundProject({ scriv, grimspec: undefined }, disk);
    expect([roots, tops]).toEqual([[scriv], []]);
    expect(await tracked()).toEqual([path.join(scriv, 'Files', 'a.rtf')]);
  });
});
