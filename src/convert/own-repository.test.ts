import type { FileCalls } from '@magicians/filesystem/file-calls';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { getConfig } from 'isomorphic-git';
import { describe, expect, it, vi } from 'vite-plus/test';
import { makeRepository } from './own-repository.ts';

const FOLDER = '/work';

/** What the config of a new repository says that this disk can do. */
async function made(files: FileCalls) {
  await files.mkdir(FOLDER, { recursive: true });
  await makeRepository(files, FOLDER);
  const read = (key: string) =>
    getConfig({ fs: { promises: files }, dir: FOLDER, path: `core.${key}` });
  return {
    filemode: await read('filemode'),
    symlinks: await read('symlinks'),
    ignorecase: await read('ignorecase'),
    precomposeunicode: await read('precomposeunicode'),
    left: (await files.readdir(`${FOLDER}/.git`)).toSorted(),
  };
}

/** What isomorphic-git makes of a repository, and nothing that a try of the disk left. */
const MADE = ['HEAD', 'config', 'hooks', 'info', 'objects', 'refs'];

/** A disk with some calls of its own over one in memory. */
function diskWith(own: (memory: FileCalls) => Partial<FileCalls>): FileCalls {
  const memory = memoryFileSystem({}).promises;
  return Object.assign(Object.create(memory), own(memory));
}

describe('the config of a new repository', () => {
  it('says that the disk keeps links and which files run, as git init does', async () => {
    expect(await made(memoryFileSystem({}).promises)).toEqual({
      filemode: true,
      symlinks: undefined,
      ignorecase: undefined,
      precomposeunicode: undefined,
      left: MADE,
    });
  });

  it("says that a Mac's disk takes a name in either case, and with its accents either way", async () => {
    const files = diskWith((memory) => ({
      lstat: (file) =>
        memory.lstat(file.endsWith('CoNfIg') ? file.toLowerCase() : file.normalize()),
    }));
    expect(await made(files)).toMatchObject({
      filemode: true,
      symlinks: undefined,
      ignorecase: true,
      precomposeunicode: 'true',
      left: MADE,
    });
  });

  it('says that a disk keeps neither', async () => {
    const files = diskWith(() => ({
      chmod: vi.fn<FileCalls['chmod']>(async () => undefined),
      symlink: vi.fn<FileCalls['symlink']>(async () => {
        throw new Error('EPERM');
      }),
    }));
    expect(await made(files)).toMatchObject({ filemode: false, symlinks: false });
  });
});
