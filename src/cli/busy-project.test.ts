import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { takeMachineLock } from 'scriv-tools/machine-lock';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ran } from '../../test/cli-streams.ts';
import { newFolder, writeProject } from '../../test/disk-project.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { moveToNewFolder } from '../git/new-folder.ts';
import { DISK, WORDS } from './convert.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** A project in a `.grimspec`, and a copy of it with an edit, in a folder of their own. */
function start() {
  const where = newFolder();
  const grimspec = path.join(where, 'Notes.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Notes.scriv'));
  const copy = writeProject(path.join(where, 'copy', 'Notes.scriv'));
  fs.writeFileSync(path.join(copy, 'Files', 'new.txt'), 'new\n');
  return { where, grimspec, scriv, copy, plain: writeProject(path.join(where, 'Plain.scriv')) };
}

/** Each file and folder under a folder, by its path in it. */
const namesIn = (folder: string) =>
  fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).toSorted();

/** `graph bypass` of a step, which writes the graph's file. */
const bypass = (grimspec: string) => ['graph', 'bypass', grimspec, 'transformations'];

beforeEach(() => {
  vi.mocked(takeMachineLock).mockReset();
});

describe('a command on a project that another process writes', () => {
  it.each<[string, (made: ReturnType<typeof start>) => string[]]>([
    ['graph bypass', ({ grimspec }) => bypass(grimspec)],
    ['project convert', ({ plain }) => ['project', 'convert', plain, '--yes']],
    [
      'project export',
      ({ plain, where }) => ['project', 'export', plain, '-o', path.join(where, 'Out.scriv')],
    ],
    [
      'grimspec propose',
      ({ grimspec, copy }) => ['grimspec', 'propose', grimspec, copy, '--name', 'fix'],
    ],
  ])('stops %s, which writes nothing and says which project is busy', async (_name, args) => {
    const made = start();
    const before = namesIn(made.where);
    vi.mocked(takeMachineLock).mockResolvedValue({ busy: { pid: 9 } });
    const { exit, stderr } = await ran(...args(made));
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toMatch(/Another program, process 9, writes \S+ now, so nothing was written\./);
    expect(namesIn(made.where)).toEqual(before);
  });

  it('stops the move into a new folder, and leaves the project where it is', async () => {
    const { where, plain } = start();
    const before = namesIn(where);
    vi.mocked(takeMachineLock).mockResolvedValue({ busy: { pid: 9 } });
    const words = { ...WORDS, keptElsewhere: () => '', leftBehind: () => '' };
    await expect(
      moveToNewFolder(DISK, { scriv: plain, grimspec: undefined }, words),
    ).rejects.toThrow('nothing was written');
    expect(namesIn(where)).toEqual(before);
  });

  it('stops a graph command where another one wrote the graph while it waited', async () => {
    const { grimspec } = start();
    const file = path.join(grimspec, COMPILE_GRAPH_FILE);
    vi.mocked(takeMachineLock).mockImplementationOnce(async () => {
      fs.writeFileSync(file, 'theirs');
      return { release: async () => {} };
    });
    const { exit, stderr } = await ran(...bypass(grimspec));
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('changed after the command read it, so the command wrote nothing');
    expect(fs.readFileSync(file, 'utf8')).toBe('theirs');
  });

  it('locks the .grimspec too, since each .scriv that it tracks shares its graph', async () => {
    const { grimspec } = start();
    await ran(...bypass(grimspec));
    expect(vi.mocked(takeMachineLock).mock.calls.length).toBe(3);
  });
});
