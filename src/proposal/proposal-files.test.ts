import { disk } from '@magicians/filesystem/disk';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { chosenName, copyProposal, proposalTimes } from './proposal-files.ts';

const memory = await vi.hoisted(async () =>
  (await import('@magicians/test-utils/memory-fs')).memoryFs(),
);
vi.mock('@magicians/filesystem/disk', () => ({ disk: memory.calls }));
const { calls } = memory;

let grimspec: string;
let chosen: string;

beforeEach(async () => {
  const place = memory.folder();
  grimspec = `${place}/Notes.grimspec`;
  chosen = `${place}/fix.diff`;
  await calls.mkdir(grimspec);
  await calls.writeFile(chosen, 'patch');
});

describe('a patch from anywhere, copied into the proposals', () => {
  it('goes by the name of its file, with no extension', () => {
    expect(chosenName('/elsewhere/fix.diff')).toBe('fix');
  });

  it('takes the first name that no proposal has, and no marks are kept under', async () => {
    expect(await copyProposal(disk, grimspec, chosen)).toBe('fix');
    expect(await copyProposal(disk, grimspec, chosen)).toBe('fix 2');
    await calls.writeFile(`${grimspec}/proposals/fix 3.marks.json`, '{}');
    expect(await copyProposal(disk, grimspec, chosen)).toBe('fix 4');
    expect(await calls.readdir(`${grimspec}/proposals`)).toEqual([
      'fix 2.patch',
      'fix 3.marks.json',
      'fix 4.patch',
      'fix.patch',
    ]);
    expect(
      new TextDecoder().decode(await calls.readFile(`${grimspec}/proposals/fix 4.patch`)),
    ).toBe('patch');
  });

  it('says why where the patch is not there', async () => {
    await expect(copyProposal(disk, grimspec, '/gone.patch')).rejects.toThrow('ENOENT');
  });
});

describe('when each proposal came about', () => {
  it('is the time that its file was made, and never that of its marks', async () => {
    await copyProposal(disk, grimspec, chosen);
    await calls.writeFile(`${grimspec}/proposals/fix.marks.json`, '{}');
    const { birthtimeMs } = await calls.stat(`${grimspec}/proposals/fix.patch`);
    expect(await proposalTimes(disk, grimspec)).toEqual([['fix', birthtimeMs]]);
  });

  it('is none where the .grimspec has no proposals', async () => {
    expect(await proposalTimes(disk, grimspec)).toEqual([]);
  });
});
