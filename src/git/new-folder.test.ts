import type { FileCalls } from '@magicians/filesystem/file-calls';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import * as paths from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import type { ConvertFiles } from '../convert/convert-files.ts';
import { STAGED } from '../convert/run-names.ts';
import { SCRIV_LIST, trackedIn } from '../grimspec/scriv-list.ts';
import { writeScrivList } from '../grimspec/track-scriv.ts';
import { moveToNewFolder, planNewFolder } from './new-folder.ts';
import type { NewFolderWords } from './new-folder.ts';

const ROOT = '/work/Notes.scriv';
const BESIDE = '/work/Notes.grimspec';
const FOLDER = '/work/Notes';
const MOVED = `${FOLDER}/Notes.scriv`;

/** The words of the tests: what stops the move, and the paths that it names. */
const WORDS: NewFolderWords = {
  alreadyThere: ({ path }) => `there: ${path}`,
  inOne: ({ path }) => `in one: ${path}`,
  isLink: ({ path, to }) => `link: ${path} to ${to}`,
  scrivenerHolds: ({ path }) => `held: ${path}`,
  tracksOthers: ({ grimspec, others }) => `tracks: ${grimspec}, ${others.join(' ')}`,
  keptElsewhere: ({ grimspec }) => `elsewhere: ${grimspec}`,
  intoItself: () => 'into itself',
  intoGrimspec: () => 'into a .grimspec',
  holdsProject: () => 'holds a project',
  holdsLink: ({ path, to }) => `no file: ${path} to ${to}`,
  linkLeaves: ({ path, to, folder }) => `leaves ${folder}: ${path} to ${to}`,
  notBack: ({ failed, path }) => `${String(failed)}, and it is at ${path}`,
  linkBreaks: ({ path, to }) => `breaks: ${path} to ${to}`,
  staysBehind: ({ path }) => `stays: ${path}`,
  leftBehind: ({ path }) => `left: ${path}`,
};

/** The files in the `.scriv`, by their paths in it. */
const PROJECT = {
  'Notes.scrivx': 'binder',
  'Files/Data/a/content.rtf': 'words',
  'Files/Data/b/picture.png': 'pixels',
};

/** The files that the `.grimspec` beside it keeps, besides its list. */
const KEPT = {
  'grimspec.spelling.json': 'spelling',
  'proposals/fix.patch': 'patch',
  'views/Notes/grimspec.tabs.json': 'tabs',
};

/** The calls that change a file system. */
const CHANGES = ['mkdir', 'writeFile', 'copyFile', 'rename', 'rm', 'rmdir'] as const;

/** `files` in a folder, each by its full path. */
const under = (folder: string, files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([name, text]) => [`${folder}/${name}`, text]));

/** The disk of a move, over these calls. */
const over = (files: FileCalls): ConvertFiles => ({
  files,
  paths,
  changeWhole: async (file, change) => {
    const changed = change(await files.readFile(file, 'utf8').catch(() => ''));
    if (changed !== undefined) {
      await files.writeFile(file, changed);
    }
  },
  fullPaths: true,
  sync: async () => {},
  movesByCopy: false,
});

/** A disk with the project, another file beside it, and the `.grimspec` that tracks it, if wanted. */
async function start(isKept: boolean, more: Record<string, string> = {}) {
  const { promises: files } = memoryFileSystem({
    ...under(ROOT, PROJECT),
    '/work/Taxes.txt': 'not the project',
    ...(isKept ? under(BESIDE, KEPT) : {}),
    ...more,
  });
  if (isKept) {
    await writeScrivList(over(files), BESIDE, [ROOT]);
  }
  return { files, place: { scriv: ROOT, grimspec: isKept ? BESIDE : undefined } };
}

/** What a folder holds, by path in it: none where it is not there. */
async function heldIn(files: FileCalls, folder: string) {
  const held: Record<string, string> = {};
  const entries = await files
    .readdir(folder, { recursive: true, withFileTypes: true })
    .catch(() => []);
  for (const entry of entries) {
    if (entry.isFile()) {
      const path = paths.join(entry.parentPath, entry.name);
      held[paths.relative(folder, path)] = await files.readFile(path, 'utf8');
    }
  }
  return held;
}

/** The calls on `files` whose change number `which` fails: it alone, or with each after it. */
function failingAt(files: FileCalls, which: number, isKilled: boolean) {
  const calls: FileCalls = Object.create(files);
  let made = 0;
  for (const name of CHANGES) {
    Object.assign(calls, {
      [name]: async (...given: unknown[]) => {
        made += 1;
        if (made === which || (isKilled && made > which)) {
          throw Object.assign(new Error('ENOSPC: refused'), { code: 'ENOSPC' });
        }
        return await Reflect.apply(files[name], files, given);
      },
    });
  }
  return { calls, changes: () => made };
}

/** How many changes a whole move makes. */
async function changesOfMove(isKept: boolean) {
  const { files, place } = await start(isKept);
  const { calls, changes } = failingAt(files, 0, false);
  await moveToNewFolder(over(calls), place, WORDS);
  return changes();
}

/** Checks that the project is whole in one place, with each file that its `.grimspec` keeps. */
async function expectWhole(files: FileCalls, isKept: boolean) {
  const [before, after] = [await heldIn(files, ROOT), await heldIn(files, MOVED)];
  const hasMoved = Object.keys(before).length === 0;
  expect([before, after]).toEqual(hasMoved ? [{}, PROJECT] : [PROJECT, {}]);
  const keeper = await heldIn(files, hasMoved ? `${FOLDER}/Notes.grimspec` : BESIDE);
  const { [SCRIV_LIST]: list = '{}', ...kept } = keeper;
  expect({ kept, tracked: trackedIn(list).map(({ relative }) => relative) }).toMatchObject(
    isKept ? { kept: KEPT, tracked: ['../Notes.scriv'] } : { kept: {}, tracked: [] },
  );
  expect(await files.readFile('/work/Taxes.txt', 'utf8')).toBe('not the project');
  return hasMoved;
}

/** The names in the folder around the project that a stopped move left. */
const leftIn = async (files: FileCalls) =>
  (await files.readdir('/work')).filter((name) => name.endsWith(STAGED));

describe('the move into a new project folder', () => {
  it.each([[false], [true]])(
    'moves the project, and the .grimspec that tracks it: %s',
    async (isKept) => {
      const { files, place } = await start(isKept);
      const done = await moveToNewFolder(over(files), place, WORDS);
      const grimspec = isKept ? `${FOLDER}/Notes.grimspec` : undefined;
      expect(done).toEqual({ folder: FOLDER, scriv: MOVED, grimspec, warnings: [] });
      expect(await expectWhole(files, isKept)).toBe(true);
      expect((await files.readdir('/work')).toSorted()).toEqual(['Notes', 'Taxes.txt']);
    },
  );

  it('keeps the full path of the project in the list of its .grimspec', async () => {
    const { files, place } = await start(true);
    await moveToNewFolder(over(files), place, WORDS);
    const list = await files.readFile(`${FOLDER}/Notes.grimspec/${SCRIV_LIST}`, 'utf8');
    expect(trackedIn(list)).toEqual([{ relative: '../Notes.scriv', absolute: MOVED }]);
  });

  it.each([[false], [true]])(
    'leaves the project whole where it is killed before any change, and then moves it, with a .grimspec: %s',
    async (isKept) => {
      const most = await changesOfMove(isKept);
      expect(most).toBeGreaterThan(1);
      const ends = new Set<boolean>();
      for (let which = 1; which <= most; which += 1) {
        const { files, place } = await start(isKept);
        await moveToNewFolder(over(failingAt(files, which, true).calls), place, WORDS).catch(
          () => undefined,
        );
        const hasMoved = await expectWhole(files, isKept);
        ends.add(hasMoved);
        await (hasMoved ? undefined : moveToNewFolder(over(files), place, WORDS));
        expect(await expectWhole(files, isKept)).toBe(true);
        expect(hasMoved ? [] : await leftIn(files)).toEqual([]);
      }
      expect(ends).toEqual(new Set(isKept ? [false, true] : [false]));
    },
  );

  it.each([[false], [true]])(
    'takes each step back where one change fails, with a .grimspec: %s',
    async (isKept) => {
      const most = await changesOfMove(isKept);
      for (let which = 1; which <= most; which += 1) {
        const { files, place } = await start(isKept);
        const calls = over(failingAt(files, which, false).calls);
        const done = await moveToNewFolder(calls, place, WORDS).catch((failed: Error) => failed);
        const hasMoved = await expectWhole(files, isKept);
        expect(hasMoved).toBe(!(done instanceof Error));
        expect(done instanceof Error ? String(done) : done.warnings).toEqual(
          hasMoved ? [`stays: ${BESIDE}`] : 'Error: ENOSPC: refused',
        );
        expect((await files.readdir('/work')).includes('Notes')).toBe(hasMoved);
        expect(await leftIn(files)).toEqual([]);
      }
    },
  );

  it('says where the project is where it can not take a step back', async () => {
    const { files, place } = await start(false);
    const calls: FileCalls = Object.create(files);
    calls.rename = async () => {
      throw new Error('EIO');
    };
    calls.rm = async () => {
      throw new Error('EIO');
    };
    await expect(moveToNewFolder(over(calls), place, WORDS)).rejects.toMatchObject({
      kind: 'notBack',
      scriv: ROOT,
      message: `Error: EIO, and it is at ${ROOT}`,
    });
    expect(await heldIn(files, ROOT)).toEqual(PROJECT);
  });

  it('takes nothing away that another program put in the new folder', async () => {
    const { files, place } = await start(false);
    const calls: FileCalls = Object.create(files);
    calls.rename = async (from, to) => {
      if (from === ROOT) {
        await files.writeFile(`${FOLDER}/mine.txt`, 'mine');
        throw new Error('EIO');
      }
      await files.rename(from, to);
    };
    await expect(moveToNewFolder(over(calls), place, WORDS)).rejects.toThrow('EIO');
    expect(await heldIn(files, FOLDER)).toEqual({ 'mine.txt': 'mine' });
    expect(await heldIn(files, ROOT)).toEqual(PROJECT);
  });

  it('keeps the old .grimspec where a file of it changed after its copy', async () => {
    const { files, place } = await start(true);
    const calls: FileCalls = Object.create(files);
    calls.rename = async (from, to) => {
      await files.rename(from, to);
      if (from === ROOT) {
        await files.writeFile(`${BESIDE}/proposals/fix.patch`, 'newer');
      }
    };
    const { warnings } = await moveToNewFolder(over(calls), place, WORDS);
    expect(warnings).toEqual([`stays: ${BESIDE}`]);
    expect(await files.readFile(`${BESIDE}/proposals/fix.patch`, 'utf8')).toBe('newer');
  });
});

/** The plan of a move, or why the project can't move. */
const planned = async (place: Parameters<typeof planNewFolder>[1], files: FileCalls) =>
  planNewFolder(over(files), place, WORDS).catch((failed: Error) => failed.message);

describe('what stops the move into a new project folder', () => {
  it('goes on in an empty folder of the name, and stops at one that holds anything', async () => {
    const { files, place } = await start(false);
    await files.mkdir(FOLDER);
    expect(await planned(place, files)).toMatchObject({ folder: FOLDER });
    await files.writeFile(`${FOLDER}/mine.txt`, 'mine');
    expect(await planned(place, files)).toBe(`there: ${FOLDER}`);
  });

  it('stops at a file of the name, and at a different .grimspec there', async () => {
    const taken = await start(false, { [FOLDER]: 'a file' });
    expect(await planned(taken.place, taken.files)).toBe(`there: ${FOLDER}`);
    const other = await start(true, { [`${FOLDER}/Notes.grimspec/proposals/fix.patch`]: 'other' });
    expect(await planned(other.place, other.files)).toBe(`there: ${FOLDER}`);
  });

  it('stops for a project in a .grimspec, a link, and one that Scrivener has open', async () => {
    const inside = '/work/All.grimspec/Notes.scriv';
    const { files, place } = await start(false, under(inside, PROJECT));
    expect(await planned({ scriv: inside, grimspec: undefined }, files)).toBe(`in one: ${inside}`);
    await files.symlink(ROOT, '/work/Link.scriv');
    expect(await planned({ scriv: '/work/Link.scriv', grimspec: undefined }, files)).toBe(
      `link: /work/Link.scriv to ${ROOT}`,
    );
    await files.writeFile(`${ROOT}/Files/user.lock`, '');
    expect(await planned(place, files)).toBe(`held: ${ROOT}`);
  });

  it('stops where the .grimspec keeps files for another project, or is elsewhere', async () => {
    const other = '/work/Other.scriv';
    const { files, place } = await start(true, { [`${other}/Other.scrivx`]: 'binder' });
    await writeScrivList(over(files), BESIDE, [ROOT, other]);
    expect(await planned(place, files)).toBe(`tracks: ${BESIDE}, ${other}`);
    const far = '/docs/Docs.grimspec';
    await files.mkdir(far, { recursive: true });
    await writeScrivList(over(files), far, [ROOT]);
    expect(await planned({ scriv: ROOT, grimspec: far }, files)).toBe(`elsewhere: ${far}`);
  });

  it('keeps the links of git as links, copies nothing behind them, and warns of one that breaks', async () => {
    const { files, place } = await start(true, {
      '/work/shared.sh': 'shared',
      [`${BESIDE}/.git/HEAD`]: 'ref',
    });
    const links = { full: '/work/shared.sh', relative: '../../shared.sh', gone: '/nowhere' };
    for (const [name, to] of Object.entries(links)) {
      await files.symlink(to, `${BESIDE}/.git/${name}`);
    }
    const at = over(files);
    const synced: string[] = [];
    at.sync = async (file) => void synced.push(paths.basename(file));
    expect((await moveToNewFolder(at, place, WORDS)).warnings).toEqual([
      `breaks: ${BESIDE}/.git/relative to ../../shared.sh`,
    ]);
    for (const [name, to] of Object.entries(links)) {
      expect(await files.readlink(`${FOLDER}/Notes.grimspec/.git/${name}`)).toBe(to);
      expect(synced).not.toContain(name);
    }
    expect((await files.readdir('/work')).toSorted()).toEqual(['Notes', 'Taxes.txt', 'shared.sh']);
  });

  it('warns of each full-path link into what moves, from git and from the project', async () => {
    const { files, place } = await start(true, {
      [`${BESIDE}/.git/HEAD`]: 'ref',
      [`${BESIDE}/hooks/check.sh`]: 'check',
    });
    const links = {
      [`${BESIDE}/.git/own`]: `${BESIDE}/hooks/check.sh`,
      [`${BESIDE}/.git/project`]: `${ROOT}/Notes.scrivx`,
      [`${ROOT}/own.txt`]: `${ROOT}/Notes.scrivx`,
    };
    for (const [link, to] of Object.entries(links)) {
      await files.symlink(to, link);
    }
    // The copy holds the file itself, so nothing breaks.
    await files.symlink(`${BESIDE}/hooks/check.sh`, `${BESIDE}/copied.sh`);
    expect((await planNewFolder(over(files), place, WORDS)).warnings.toSorted()).toEqual(
      Object.entries(links)
        .map(([link, to]) => `breaks: ${link} to ${to}`)
        .toSorted(),
    );
  });

  it('keeps a folder of the name whose link of git leads elsewhere', async () => {
    const { files, place } = await start(true, { [`${BESIDE}/.git/HEAD`]: 'ref' });
    await files.symlink('/nowhere', `${BESIDE}/.git/hook`);
    await files.mkdir(`${FOLDER}/Notes.grimspec/.git`, { recursive: true });
    await files.symlink('/elsewhere', `${FOLDER}/Notes.grimspec/.git/hook`);
    expect(await planned(place, files)).toBe(`there: ${FOLDER}`);
  });

  it('stops at a link that leads out of the .grimspec', async () => {
    const { files, place } = await start(true, { '/work/secret.txt': 'secret' });
    await files.symlink('../secret.txt', `${BESIDE}/linked.txt`);
    expect(await planned(place, files)).toBe(
      `leaves ${BESIDE}: ${BESIDE}/linked.txt to /work/secret.txt`,
    );
  });

  it('warns of a link out of the project that the move breaks', async () => {
    const { files, place } = await start(false);
    await files.symlink('../Taxes.txt', `${ROOT}/link.txt`);
    expect(await planned(place, files)).toMatchObject({
      warnings: [`breaks: ${ROOT}/link.txt to ../Taxes.txt`],
    });
  });
});
