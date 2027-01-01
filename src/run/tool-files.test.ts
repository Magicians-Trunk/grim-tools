import { dirname, join } from 'node:path';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import type { AsBytes, AsText } from '@magicians/filesystem/file-calls';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ProjectFiles } from './project-files.ts';
import type { ProjectCopy } from './project-copy.ts';
import type { ProjectReads } from './project-reads.ts';

/** The read of an empty file, whatever its path. */
function readNothing(path: string, options?: AsBytes): Promise<Uint8Array>;
function readNothing(path: string, options: AsText): Promise<string>;
async function readNothing(_: string, options?: AsBytes | AsText): Promise<Uint8Array | string> {
  return options === undefined ? new Uint8Array() : '';
}

/** A clone on a disk in memory with these files, each with its path as its text. */
function cloneOf(files: readonly string[]) {
  const disk = memoryFileSystem({
    '/outside/x.lua': 'x',
    '/repo/B.grimspec/B.scriv': null,
    '/repo/B.grimspec/uncompile/1/grimspec': null,
    ...Object.fromEntries(files.map((file) => [`/repo/${file}`, file])),
  }).promises;
  const top = '/repo';
  const project = join(top, 'B.grimspec', 'B.scriv');
  const write = async (file: string, text = file) => {
    await disk.mkdir(dirname(join(top, file)), { recursive: true });
    await disk.writeFile(join(top, file), text);
  };
  let copy: ProjectCopy | undefined;
  const given = {
    roots: [top],
    project,
    grimspec: join(top, 'B.grimspec'),
    copy: () => copy,
    tracked: vi.fn<() => Promise<string[]>>(async () => files.map((file) => join(top, file))),
    fileSystem: disk,
  };
  const found = new ProjectFiles(given);
  /** The files that a run names, by their paths in the clone. */
  const named = async (program: string, args: string[], environment = {}) => {
    const look = await found.look();
    const run = { program, args, place: { folder: top, environment } };
    return (await look.namedBy(run, [])).map(({ real }) => real.replace(`${top}/`, ''));
  };
  const copied = (to: string) =>
    void (copy = { project: to, grimspec: join(dirname(to), 'grimspec') });
  return { disk, top, project, write, given, found, named, copied };
}

describe('ProjectFiles', () => {
  it('reads what git tracks once', async () => {
    const { named, given } = cloneOf(['a.sh']);
    await named('/bin/sh', ['a.sh']);
    await named('/bin/sh', ['a.sh']);
    expect(given.tracked).toHaveBeenCalledOnce();
  });

  it('follows each link on the way, and gives the real path', async () => {
    const { disk, top, named } = cloneOf(['deep/x/o', 'deep/b.lua', 'b.lua']);
    await disk.symlink(join(top, 'deep/x'), join(top, 'way'));
    expect(await named('/bin/tool', ['way/../b.lua'])).toEqual(['deep/b.lua']);
    expect(await named('/bin/tool', ['./b.lua'])).toEqual(['b.lua']);
  });

  it('counts a file outside that a link in the project leads to, and no other', async () => {
    const { disk, top, named } = cloneOf(['a']);
    const outside = '/outside';
    await disk.symlink(join(outside, 'x.lua'), join(top, 'x.lua'));
    expect(await named('/bin/tool', ['x.lua'])).toEqual([join(outside, 'x.lua')]);
    expect(await named('/bin/tool', [join(outside, 'x.lua')])).toEqual([]);
    expect(await named('/bin/sh', [outside, `${outside}/*`])).toEqual([]);
  });

  it('gives each file of a folder that an interpreter gets, and the tracked ones under it', async () => {
    const { named, write } = cloneOf(['t/index.js', 't/lib/x.js']);
    await write('t/untracked.js');
    await write('t/lib/untracked.js');
    expect((await named('/bin/node', ['t'])).toSorted()).toEqual([
      't/index.js',
      't/lib/x.js',
      't/untracked.js',
    ]);
    expect(await named('/bin/tool', ['t'])).toEqual([]);
  });

  it('gives what a name pattern of an interpreter matches', async () => {
    const { named } = cloneOf(['t/a.txt', 't/b.js', 'c.txt']);
    expect(await named('/bin/sh', ['t/*.txt'])).toEqual(['t/a.txt']);
    expect(await named('/bin/sh', ['*.txt'])).toEqual(['c.txt']);
    expect(await named('/bin/sh', ['none/*.txt'])).toEqual([]);
    expect(await named('/bin/sh', ['*'.repeat(5000)])).toEqual([]);
  });

  it("gives a tracked file by its name, but no file that is gone or that isn't one", async () => {
    const { disk, top, named } = cloneOf(['t/a.sh', 't/gone.sh']);
    await disk.unlink(join(top, 't/gone.sh'));
    expect(await named('/bin/sh', ['-c', 'cd t; ./a.sh; ./gone.sh'])).toEqual(['t/a.sh']);
  });

  it('leaves out the documents of the project, unless one can start', async () => {
    const own = ['B.grimspec/B.scriv/a.rtf', 'B.grimspec/grimspec.compile.json'];
    const { disk, top, named, write } = cloneOf([...own, 'B.grimspec/scripts/a.md']);
    const all = async () => (await named('/bin/python3', ['B.grimspec'])).toSorted();
    expect(await all()).toEqual(['B.grimspec/scripts/a.md']);
    await write(own[0]!, '#!/bin/sh');
    expect(await all()).toEqual([own[0], 'B.grimspec/scripts/a.md']);
    await disk.chmod(join(top, own[1]!), 0o755);
    expect(await all()).toEqual([own[0], own[1], 'B.grimspec/scripts/a.md']);
  });

  it('leaves out a document of the project that is gone', async () => {
    const file = 'B.grimspec/B.scriv/a.rtf';
    const { disk, top, named } = cloneOf([file]);
    await disk.unlink(join(top, file));
    expect(await named('/bin/python3', ['a.rtf'])).toEqual([]);
  });

  it('gives a file of the copy of the project as the one that it is a copy of', async () => {
    const { top, named, write, copied } = cloneOf(['B.grimspec/B.scriv/run.sh']);
    await write('B.grimspec/uncompile/1/B.scriv/run.sh');
    await write('B.grimspec/uncompile/1/B.scriv/a.rtf');
    const copy = join(top, 'B.grimspec/uncompile/1/B.scriv');
    copied(copy);
    expect(await named('/bin/sh', [copy])).toEqual(['B.grimspec/B.scriv/run.sh']);
  });

  it('counts a changed file of the copy by the original, but a script there by itself', async () => {
    const { top, found, write, copied } = cloneOf(['B.grimspec/B.scriv/run.sh']);
    const hashes = async (args: string[]) => {
      const look = await found.look();
      const place = { folder: top, environment: {} };
      const files = await look.namedBy({ program: '/bin/sh', args, place }, []);
      return files.map(({ hash }) => hash);
    };
    const original = await hashes(['-x', 'a.none', 'B.grimspec/B.scriv/run.sh']);
    const copy = 'B.grimspec/uncompile/1/B.scriv';
    await write(`${copy}/run.sh`, 'changed');
    await write(`${copy}/new.sh`);
    await write('first.sh');
    copied(join(top, copy));
    const [first, ...rest] = await hashes(['first.sh', `${copy}/run.sh`, `${copy}/new.sh`]);
    expect(rest).toEqual(original);
    const twice = await hashes([`${copy}/run.sh`, `${copy}/run.sh`]);
    expect(twice).toHaveLength(1);
    expect([first, ...original]).not.toContain(twice[0]);
  });

  it('works with no .grimspec, and knows a file from a link to one', async () => {
    const { disk, top, given } = cloneOf(['a.sh']);
    const found = new ProjectFiles({ ...given, grimspec: undefined });
    const run = { program: '/bin/sh', args: ['.'], place: { folder: top, environment: {} } };
    expect(await (await found.look()).namedBy(run, [])).toHaveLength(1);
    await disk.symlink(join(top, 'a.sh'), join(top, 'b.sh'));
    expect(await found.isStill(join(top, 'a.sh'))).toBe(true);
    expect(await found.isStill(join(top, 'b.sh'))).toBe(false);
    expect(await found.isStill(join(top, 'none'))).toBe(false);
  });

  it('counts nothing that is neither a file nor a folder', async () => {
    const { disk, given, top } = cloneOf(['pipe']);
    const found = await disk.stat(join(top, 'pipe'));
    vi.spyOn(disk, 'stat').mockResolvedValue({ ...found, isFile: () => false });
    const look = await new ProjectFiles(given).look();
    const run = { program: '/bin/sh', args: ['pipe'], place: { folder: top, environment: {} } };
    expect(await look.namedBy(run, [])).toEqual([]);
  });

  it('reads a path of Windows with either slash', async () => {
    const { disk, top } = cloneOf(['t/a.lua']);
    // The disk in memory has no drives, so C: stands for the top of the clone.
    const inMemory = (at: string) => at.replaceAll('\\', '/').replace(/^C:\/?/, `${top}/`);
    const fileSystem: ProjectReads = {
      ...disk,
      realpath: async (at) =>
        (await disk.realpath(inMemory(at))).replace(/^\/repo\/?/, 'C:\\').replaceAll('/', '\\'),
      stat: (at) => disk.stat(inMemory(at)),
      readFile: readNothing,
    };
    const found = new ProjectFiles({
      roots: ['C:\\'],
      project: 'C:\\B.grimspec\\B.scriv',
      tracked: async () => [],
      fileSystem,
    });
    const place = { folder: 'C:\\t', environment: {} };
    const look = await found.look();
    const named = await look.namedBy({ program: 'C:\\x.exe', args: ['..\\t\\a.lua'], place }, []);
    expect(named.map(({ real }) => real)).toEqual(['C:/t/a.lua']);
  });
});
