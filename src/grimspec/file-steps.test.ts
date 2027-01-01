import { memoryFiles, textBytes } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { namesIn } from './file-steps.ts';

/** Files that hold one by its path alone, and each read of it that their origin was asked for. */
function byPath() {
  const read = vi.fn<(file: string) => Promise<Uint8Array>>(async () => textBytes('there'));
  const files = memoryFiles([['/p/kept/a.patch', textBytes('a')]], ['/p/kept/b.patch'], { read });
  return { files, read };
}

describe("the steps on a project's files", () => {
  it('list a folder, and read no file of it', async () => {
    const { files, read } = byPath();
    expect((await namesIn(files.promises, '/p/kept')).toSorted()).toEqual(['a.patch', 'b.patch']);
    expect(read).not.toHaveBeenCalled();
  });

  it('list no names where no folder is, or a file is in its place', async () => {
    const { files } = byPath();
    expect(await namesIn(files.promises, '/p/none')).toEqual([]);
    expect(await namesIn(files.promises, '/p/kept/a.patch')).toEqual([]);
  });

  it('pass on any other failure of a list', async () => {
    const refused = Object.assign(new Error('EACCES: /p/kept'), { code: 'EACCES' });
    await expect(namesIn({ readdir: () => Promise.reject(refused) }, '/p/kept')).rejects.toBe(
      refused,
    );
  });
});
