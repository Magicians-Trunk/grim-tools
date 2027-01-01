import type { FileCalls } from '@magicians/filesystem/file-calls';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { currentBranch, init } from 'isomorphic-git';
import * as paths from 'pathe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ownFilesIgnored } from '../grimspec/kept-files.ts';
import { SCRIV_LIST } from '../grimspec/scriv-list.ts';
import { writeScrivList } from '../grimspec/track-scriv.ts';
import type { ConvertFiles } from './convert-files.ts';
import { checkConvert } from './check-convert.ts';
import type { ConvertAsked, ConvertWay } from './check-convert.ts';
import { convertScriv } from './convert-scriv.ts';
import type { ConvertWords } from './convert-words.ts';
import { exportScriv } from './export-scriv.ts';
import { CONVERT_MARK, STAGED } from './run-names.ts';
import { trackersBeside } from './tracked-beside.ts';

const ROOT = '/work/Notes.scriv';
const GRIMSPEC = '/work/Notes.grimspec';
const INSIDE = `${GRIMSPEC}/Notes.scriv`;

/** The home folder of the person who converts, with git's own config. */
const HOME = '/person';
const DOCS = '/docs/Docs.grimspec';
const OTHER = '/work/Other.scriv';

/** The words of the tests: what stops the call, and the paths that it names. */
const WORDS: ConvertWords = {
  alreadyThere: ({ path }) => `there: ${path}`,
  inOne: ({ path }) => `in one: ${path}`,
  isLink: ({ path, to }) => `link: ${path} to ${to}`,
  scrivenerHolds: ({ path }) => `held: ${path}`,
  tracksOthers: ({ grimspec, others }) => `tracks: ${grimspec}, ${others.join(' ')}`,
  intoItself: ({ copy, path }) => `into itself: ${copy}, ${path}`,
  intoGrimspec: ({ copy, grimspec }) => `into: ${grimspec}, ${copy}`,
  holdsProject: ({ grimspec, projects }) => `holds: ${grimspec}, ${projects.join(' ')}`,
  holdsLink: ({ path, to }) => `no file: ${path} to ${to}`,
  linkLeaves: ({ path, to, folder }) => `leaves ${folder}: ${path} to ${to}`,
  notBack: ({ failed, name, path }) => `${String(failed)}, and ${name} is at ${path}`,
  linkBreaks: ({ path, to }) => `breaks: ${path} to ${to}`,
  staysBehind: ({ path }) => `stays: ${path}`,
  leftBehind: ({ path }) => `left: ${path}`,
};

/** The files of the project that each test starts from. */
const PROJECT = {
  [`${ROOT}/Notes.scrivx`]: 'binder',
  [`${ROOT}/Files/Data/a/content.rtf`]: 'words',
  [`${ROOT}/Files/Data/b/picture.png`]: 'pixels',
};

/** The calls that change a file system. */
const CHANGES = ['mkdir', 'writeFile', 'copyFile', 'rename', 'rm', 'rmdir'] as const;

/** A failure of the system, by its code. */
const failure = (code: string) => Object.assign(new Error(`${code}: refused`), { code });

/** A disk in memory that holds these files, and the empty folder Snapshots of the project. */
function diskWith(tree: Record<string, string>) {
  const { promises: files } = memoryFileSystem({ ...PROJECT, ...tree });
  /** Every file and folder outside git's own files, with what each file holds. */
  async function held(folder = '/'): Promise<Record<string, string>> {
    const found: Record<string, string> = {};
    for (const entry of await files.readdir(folder, { recursive: true, withFileTypes: true })) {
      const path = paths.join(entry.parentPath, entry.name);
      found[path] = entry.isFile() ? await files.readFile(path, 'utf8') : 'a folder';
    }
    return found;
  }
  const at = (calls: FileCalls = files, movesByCopy = false): ConvertFiles => ({
    files: calls,
    paths,
    async changeWhole(file, change) {
      const changed = change(await calls.readFile(file, 'utf8').catch(() => ''));
      if (changed !== undefined) {
        await calls.writeFile(file, changed);
      }
    },
    fullPaths: true,
    sync: async () => {},
    movesByCopy,
  });
  return { files, held, at };
}

/**
 * The calls on `files`, whose change number `which` fails: that one alone, or with `gone` that one
 * and each call after it, as on a drive that went, or in a program that was killed.
 */
function failingAt(files: FileCalls, which: number, gone: boolean) {
  const calls: FileCalls = Object.create(files);
  let made = 0;
  for (const name of CHANGES) {
    Object.assign(calls, {
      [name]: async (...given: unknown[]) => {
        made += 1;
        if (made === which || (gone && made > which)) {
          throw failure('ENOSPC');
        }
        return await Reflect.apply(files[name], files, given);
      },
    });
  }
  return { calls, changes: () => made };
}

/** What a convert takes in these tests, with its `.grimspec` beside the `.scriv`, if any. */
const asked = (way: ConvertWay, beside?: string): ConvertAsked => ({
  root: ROOT,
  way,
  beside,
  words: WORDS,
});

/** What each start of a convert adds to the project, by its name. */
const STARTS: Record<string, { tree: Record<string, string>; beside?: string; tracks?: string[] }> =
  {
    'no .grimspec': { tree: {} },
    'a .grimspec elsewhere that tracks it alone': {
      tree: {
        [`${DOCS}/grimspec.spelling.json`]: 'spelling',
        [`${DOCS}/proposals/fix.patch`]: 'patch',
        [`${DOCS}/views/work/Notes/grimspec.tabs.json`]: 'tabs',
        [`${DOCS}/views/work/Notes/.gitignore`]: '/grimspec.tabs.json\n',
      },
      beside: DOCS,
      tracks: [ROOT],
    },
    'a .grimspec elsewhere that tracks another too': {
      tree: {
        [`${DOCS}/proposals/fix.patch`]: 'patch',
        [`${DOCS}/views/work/Notes/preview/README.md`]: 'preview',
        [`${DOCS}/views/work/Other/grimspec.tabs.json`]: 'tabs of the other',
        [`${OTHER}/Other.scrivx`]: 'binder',
      },
      beside: DOCS,
      tracks: [ROOT, OTHER],
    },
    'a .grimspec of its name beside it': {
      tree: {
        [`${GRIMSPEC}/proposals/fix.patch`]: 'patch',
        [`${GRIMSPEC}/views/Notes/grimspec.tabs.json`]: 'tabs',
        [`${GRIMSPEC}/views/Notes/.gitignore`]: '/grimspec.tabs.json\n',
        [`${GRIMSPEC}/.gitignore`]: '/mine\n',
      },
      beside: GRIMSPEC,
      tracks: [ROOT],
    },
  };

/** A disk as one of the starts has it. */
async function startOf(name: string) {
  const { tree, beside, tracks } = STARTS[name]!;
  const disk = diskWith(tree);
  await disk.files.mkdir(`${ROOT}/Snapshots`);
  if (beside !== undefined && tracks !== undefined) {
    await writeScrivList(disk.at(), beside, tracks);
  }
  return { ...disk, beside, before: await disk.held() };
}

/** The code that the system refused a call with: of the failure, or of what caused it. */
const refusedWith = (call: Promise<unknown>): Promise<unknown> =>
  call.then(
    () => 'done',
    ({ kind, code, cause }: { kind?: string; code?: string; cause?: { code?: string } }) =>
      kind ?? code ?? cause?.code,
  );

/** Each start, with each way. */
const EACH = Object.keys(STARTS).flatMap((start) =>
  (['wrap', 'copy'] as const).map((way) => [way, start] as const),
);

/** Each start, with the way of each of two converts. */
const PAIRS = EACH.flatMap(([way, start]) =>
  (['wrap', 'copy'] as const).map((other) => [way, other, start] as const),
);

/** Runs a convert that is killed before the first change that `isLast` names: nothing changes from there on. */
async function killedAt(
  files: FileCalls,
  at: (calls: FileCalls) => ConvertFiles,
  asking: ConvertAsked,
  isLast: (call: string, path: string) => boolean,
) {
  const calls: FileCalls = Object.create(files);
  let isGone = false;
  for (const name of CHANGES) {
    Object.assign(calls, {
      [name]: async (...given: [string]) => {
        isGone ||= isLast(name, given[0]);
        if (isGone) {
          throw failure('ENOSPC');
        }
        return await Reflect.apply(files[name], files, given);
      },
    });
  }
  await expect(convertScriv(at(calls), asking)).rejects.toThrow('ENOSPC');
}

/** The calls on `files`, which wait before change number `which` until they may go on. */
function pausingAt(files: FileCalls, which: number) {
  const calls: FileCalls = Object.create(files);
  const reached = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  let made = 0;
  for (const name of CHANGES) {
    Object.assign(calls, {
      [name]: async (...given: unknown[]) => {
        made += 1;
        if (made === which) {
          reached.resolve();
          await gate.promise;
        }
        return await Reflect.apply(files[name], files, given);
      },
    });
  }
  return { calls, paused: reached.promise, goOn: () => gate.resolve() };
}

/** A path as the disk keeps its name, where it was asked for in other letter case. */
const asKept = (path: unknown) =>
  typeof path === 'string' ? path.replace('notes.grimspec', 'Notes.grimspec') : path;

/** Whether a path is the list of a `.grimspec`, or the `.gitignore` that goes with it. */
const isList = (path: string) => [SCRIV_LIST, '.gitignore'].includes(paths.basename(path));

/** Each file outside git's own. */
const outsideGit = (held: Record<string, string>) =>
  Object.fromEntries(Object.entries(held).filter(([path]) => !path.includes('/.git/')));

beforeEach(() => {
  vi.stubEnv('HOME', HOME);
  vi.stubEnv('XDG_CONFIG_HOME', `${HOME}/.config`);
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('a convert that stops', () => {
  it.each(EACH)(
    'leaves every file as it was, whichever change to the disk fails: %s, with %s',
    async (way, start) => {
      const whole = await startOf(start);
      const all = failingAt(whole.files, 0, false);
      await convertScriv(whole.at(all.calls), asked(way, whole.beside));
      const ended = await whole.held();
      const ends: unknown[] = [];
      for (let which = 1; which <= all.changes(); which += 1) {
        const { files, at, held, beside, before } = await startOf(start);
        const { calls } = failingAt(files, which, false);
        const end = await refusedWith(convertScriv(at(calls), asked(way, beside)));
        const now = await held();
        // isomorphic-git makes a write again that failed, and an old file that can't go stays, so a
        // convert can end all the same.
        const stays = Object.entries(now).filter(([path]) => ended[path] === undefined);
        expect(now, `change ${which}: ${String(end)}`).toEqual(
          end === 'done' ? { ...ended, ...Object.fromEntries(stays) } : before,
        );
        expect(stays.every(([path, text]) => before[path] === text)).toBe(true);
        ends.push(end);
      }
      expect(ends.filter((end) => end === 'ENOSPC').length).toBeGreaterThan(ends.length / 2);
    },
  );

  it.each(EACH)(
    'loses no file where nothing more can change, and the next one ends it: %s, with %s',
    async (way, start) => {
      const whole = await startOf(start);
      const all = failingAt(whole.files, 0, false);
      const project = await whole.held(ROOT);
      await convertScriv(whole.at(all.calls), asked(way, whole.beside));
      const ended = outsideGit(await whole.held());
      for (let which = 1; which <= all.changes(); which += 1) {
        const { files, at, held, beside, before } = await startOf(start);
        const { calls } = failingAt(files, which, true);
        expect(['ENOSPC', 'notBack', 'done']).toContain(
          await refusedWith(convertScriv(at(calls), asked(way, beside))),
        );
        const left = await held();
        const moved = left[ROOT] === undefined;
        for (const [path, holds] of Object.entries(project)) {
          expect(left[moved ? path.replace(ROOT, INSIDE) : path], `change ${which}`).toBe(holds);
        }
        const texts = Object.values(left);
        for (const [path, text] of Object.entries(before)) {
          // The list is as it was, or as a whole convert writes it.
          const kept = isList(path)
            ? [text, ended[path]].includes(left[path])
            : texts.includes(text);
          expect(kept, `change ${which}: ${path}`).toBe(true);
        }
        if (moved) {
          continue;
        }
        const again = await convertScriv(at(), asked(way, beside)).then(
          () => 'done',
          (failed: unknown) => String(failed),
        );
        // A copy that is whole in its .grimspec is not made again.
        const isWhole = left[`${INSIDE}/Notes.scrivx`] === 'binder';
        const kept = isWhole && /(there|holds): \/work\/Notes\.grimspec/.test(again);
        expect(again === 'done' || kept, `change ${which}: ${again}`).toBe(true);
        const now = outsideGit(await held());
        expect(now[`${INSIDE}/Files/Data/a/content.rtf`]).toBe('words');
        expect(now[`${GRIMSPEC}/proposals/fix.patch`]).toBe(
          ended[`${GRIMSPEC}/proposals/fix.patch`],
        );
      }
    },
  );

  it.each(['wrap', 'copy'] as const)('takes a stop between two files: %s', async (way) => {
    const { files, at, held, before } = await startOf('no .grimspec');
    const ending = new AbortController();
    const calls: FileCalls = Object.create(files);
    calls.mkdir = async (...given) => {
      ending.abort(new Error('by the person'));
      return await files.mkdir(...given);
    };
    const running = convertScriv(at(calls), { ...asked(way), stop: ending.signal });
    await expect(running).rejects.toThrow('by the person');
    expect(await held()).toEqual(before);
  });

  it('keeps a copy in the .grimspec that holds more than the project', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    const calls: FileCalls = Object.create(files);
    calls.rename = async (from, to) => {
      if (from !== ROOT) {
        return await files.rename(from, to);
      }
      // As a browser moves a folder: it copies all of it, then can't remove it all.
      await files.mkdir(`${to}/Files/Data/a`, { recursive: true });
      await files.copyFile(`${from}/Files/Data/a/content.rtf`, `${to}/Files/Data/a/content.rtf`);
      await files.rm(`${from}/Files/Data/a/content.rtf`);
      throw failure('EBUSY');
    };
    await expect(convertScriv(at(calls, true), asked('wrap'))).rejects.toThrow('EBUSY');
    expect((await held())[`${INSIDE}/Files/Data/a/content.rtf`]).toBe('words');
  });

  it('takes away the part that a move by copy left', async () => {
    const { files, at, held, before } = await startOf('no .grimspec');
    const calls: FileCalls = Object.create(files);
    calls.rename = async (from, to) => {
      if (from !== ROOT) {
        return await files.rename(from, to);
      }
      await files.mkdir(to);
      await files.copyFile(`${from}/Notes.scrivx`, `${to}/Notes.scrivx`);
      throw failure('EBUSY');
    };
    await expect(convertScriv(at(calls, true), asked('wrap'))).rejects.toThrow('EBUSY');
    expect(await held()).toEqual(before);
  });

  it.each<[string, (files: FileCalls) => Promise<void>]>([
    ['changed', (files) => files.writeFile(`${GRIMSPEC}/grimspec.spelling.json`, 'a week of it')],
    ['of the same size', (files) => files.writeFile(`${INSIDE}/Files/Data/a/content.rtf`, 'sword')],
    ['added', (files) => files.writeFile(`${GRIMSPEC}/proposals/mine.patch`, 'mine')],
    ['missing', (files) => files.rm(`${GRIMSPEC}/proposals/fix.patch`)],
  ])('keeps what a killed one left, once a file is %s', async (_what, edit) => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    await killedAt(
      files,
      at,
      asked('copy', beside),
      (call, path) => call === 'rm' && path.endsWith(CONVERT_MARK),
    );
    expect(await files.readFile(`${INSIDE}/Files/Data/a/content.rtf`, 'utf8')).toBe('words');
    await edit(files);
    const left = await held();
    for (const again of [asked('copy', beside), asked('copy'), asked('wrap', beside)]) {
      await expect(convertScriv(at(), again)).rejects.toThrow(`there: ${GRIMSPEC}`);
      expect(await held()).toEqual(left);
    }
  });

  it('clears what a killed one left whole, and names what it can not prove', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    await killedAt(
      files,
      at,
      asked('copy'),
      (call, path) => call === 'rename' && path.endsWith(STAGED),
    );
    expect(Object.keys(await held()).some((path) => path.endsWith(STAGED))).toBe(true);
    const first = await convertScriv(at(), { ...asked('copy'), git: false });
    expect(first.warnings).toEqual([]);
    expect(Object.keys(await held()).filter((path) => path.includes(STAGED))).toEqual([]);
    const other = await startOf('no .grimspec');
    await killedAt(other.files, other.at, asked('copy'), (call) => call === 'copyFile');
    const { warnings } = await convertScriv(other.at(), asked('wrap'));
    const [part] = Object.keys(await other.held('/work')).filter((path) => path.endsWith(STAGED));
    expect(warnings).toEqual([`left: ${part}`]);
  });

  it.each([
    ['ends over the part that a move by copy left', 'words', 'done'],
    ['keeps that part, once a person changed it', 'sword', `there: ${GRIMSPEC}`],
  ])('%s', async (_what, text, end) => {
    const { files, at, held } = await startOf('no .grimspec');
    const calls: FileCalls = Object.create(files);
    calls.rename = async (from, to) => {
      if (from !== ROOT) {
        return await files.rename(from, to);
      }
      await files.mkdir(`${to}/Files/Data/a`, { recursive: true });
      await files.copyFile(`${from}/Files/Data/a/content.rtf`, `${to}/Files/Data/a/content.rtf`);
      calls.rm = () => Promise.reject(failure('EIO'));
      throw failure('EIO');
    };
    await expect(convertScriv(at(calls, true), asked('wrap'))).rejects.toMatchObject({
      kind: 'notBack',
      scriv: ROOT,
    });
    await files.writeFile(`${INSIDE}/Files/Data/a/content.rtf`, text);
    const again = await convertScriv(at(files, true), asked('wrap')).then(
      () => 'done',
      (failed: unknown) => String(failed),
    );
    expect(again).toContain(end);
    expect((await held())[`${INSIDE}/Files/Data/a/content.rtf`]).toBe(text);
  });

  it.each([
    ['puts the list back', undefined],
    ['leaves what another program wrote in the list', 'of another program'],
  ])('%s, where it stops once the list is written', async (_what, text) => {
    const { files, at, held, before, beside } = await startOf(
      'a .grimspec elsewhere that tracks another too',
    );
    const list = `${DOCS}/${SCRIV_LIST}`;
    const calls: FileCalls = Object.create(files);
    calls.writeFile = async (path, data, options) => {
      await files.writeFile(path, data, options);
      if (path === list) {
        calls.writeFile = files.writeFile.bind(files);
        await files.writeFile(list, text ?? data);
        throw failure('EIO');
      }
    };
    await expect(convertScriv(at(calls), asked('wrap', beside))).rejects.toThrow('Could not write');
    expect(await held()).toEqual({ ...before, [list]: text ?? before[list] });
  });

  it('keeps what a killed one left, where a file in it does not read', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    await killedAt(
      files,
      at,
      asked('copy'),
      (call, path) => call === 'rm' && path.endsWith(CONVERT_MARK),
    );
    const left = await held();
    const calls: FileCalls = Object.create(files);
    const readFile = async (...given: Parameters<FileCalls['readFile']>) => {
      if (given[0] === `${INSIDE}/Notes.scrivx`) {
        throw failure('EACCES');
      }
      return await files.readFile(...given);
    };
    Object.assign(calls, { readFile });
    await expect(convertScriv(at(calls), asked('wrap'))).rejects.toThrow(`there: ${GRIMSPEC}`);
    expect(await held()).toEqual(left);
  });

  it('takes a folder into the .grimspec of its name, and back where the move fails', async () => {
    const { files, at, held } = await startOf('a .grimspec of its name beside it');
    await files.mkdir(`${GRIMSPEC}/views/Notes/preview`);
    await files.writeFile(`${GRIMSPEC}/views/Notes/preview/README.md`, 'preview');
    const before = await held();
    const asking = { ...asked('wrap', GRIMSPEC), git: false };
    const calls: FileCalls = Object.create(files);
    calls.rename = async (from, to) => {
      if (from === ROOT) {
        throw failure('EBUSY');
      }
      await files.rename(from, to);
    };
    await expect(convertScriv(at(calls), asking)).rejects.toThrow('EBUSY');
    expect(await held()).toEqual(before);
    await convertScriv(at(), asking);
    expect((await held())[`${GRIMSPEC}/preview/README.md`]).toBe('preview');
  });

  it('writes over no file that came to be in the .grimspec of its name as it ran', async () => {
    const { files, at, held } = await startOf('a .grimspec of its name beside it');
    const tabs = `${GRIMSPEC}/grimspec.tabs.json`;
    const late = at();
    const calls: FileCalls = Object.create(files);
    calls.mkdir = async (...given) => {
      await files.writeFile(tabs, 'of a person');
      return await files.mkdir(...given);
    };
    late.files = calls;
    const asking = { ...asked('wrap', GRIMSPEC), git: true };
    await expect(convertScriv(late, asking)).rejects.toThrow(`there: ${tabs}`);
    const now = await held();
    expect(now[tabs]).toBe('of a person');
    expect(now[`${GRIMSPEC}/views/Notes/grimspec.tabs.json`]).toBe('tabs');
    expect(now[`${ROOT}/Notes.scrivx`]).toBe('binder');
  });

  it('names the .grimspec where it can not see the .scriv for a moment', async () => {
    const { files, at } = await startOf('no .grimspec');
    const calls: FileCalls = Object.create(files);
    calls.rename = async (from, to) => {
      await files.rename(from, to === ROOT ? '/work/aside' : to);
      if (to === ROOT) {
        throw failure('EIO');
      }
    };
    calls.rm = async (path, options) => {
      if (path.endsWith(CONVERT_MARK)) {
        throw failure('EIO');
      }
      await files.rm(path, options);
    };
    await expect(convertScriv(at(calls), asked('wrap'))).rejects.toMatchObject({ scriv: INSIDE });
  });

  it('gives a warning for each old file that can not go, and ends well', async () => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    const calls: FileCalls = Object.create(files);
    calls.rm = async (path, options) => {
      if (path.includes('proposals')) {
        throw failure('EPERM');
      }
      await files.rm(path, options);
    };
    const { inside, removed, warnings } = await convertScriv(at(calls), asked('wrap', beside));
    expect(inside).toBe(INSIDE);
    expect(warnings).toEqual([`stays: ${DOCS}/proposals`]);
    expect(removed).toContain(ROOT);
    expect(removed).not.toContain(`${DOCS}/proposals`);
    const now = await held();
    expect(now[`${DOCS}/proposals/fix.patch`]).toBe('patch');
    expect(now[`${GRIMSPEC}/proposals/fix.patch`]).toBe('patch');
    expect(now[`${DOCS}/grimspec.spelling.json`]).toBeUndefined();
  });

  it('keeps an old file that changed once its copy was made', async () => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    const slow = at();
    slow.sync = async () => await files.writeFile(`${DOCS}/proposals/fix.patch`, 'a newer patch');
    const { warnings } = await convertScriv(slow, asked('wrap', beside));
    expect(warnings).toEqual([`stays: ${DOCS}/proposals`]);
    expect((await held())[`${DOCS}/proposals/fix.patch`]).toBe('a newer patch');
  });

  it('says where the .scriv is where it can not go back, and takes back all else', async () => {
    const { files, at, held, beside, before } = await startOf(
      'a .grimspec elsewhere that tracks it alone',
    );
    const calls: FileCalls = Object.create(files);
    calls.rename = async (from, to) => {
      if (to === ROOT) {
        throw failure('EPERM');
      }
      await files.rename(from, to);
    };
    calls.rm = async (path, options) => {
      if (path.endsWith(SCRIV_LIST)) {
        await files.rm(path, options);
        throw failure('EACCES');
      }
      await files.rm(path, options);
    };
    await expect(convertScriv(at(calls), asked('wrap', beside))).rejects.toMatchObject({
      kind: 'notBack',
      scriv: INSIDE,
      message: expect.stringContaining(`Notes.scriv is at ${INSIDE}`),
    });
    const now = await held();
    expect(now[`${INSIDE}/Files/Data/a/content.rtf`]).toBe('words');
    const inDocs = Object.entries(before).filter(([path]) => path.startsWith(DOCS));
    expect(now).toMatchObject(Object.fromEntries(inDocs));
  });

  it('names the place in an error, and never the name that it had until it was whole', async () => {
    for (const way of ['wrap', 'copy'] as const) {
      const { files, at, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
      const calls: FileCalls = Object.create(files);
      calls.copyFile = (from, to) =>
        Promise.reject(
          Object.assign(new Error(`EACCES: copyfile '${from}' -> '${to}'`), {
            path: from,
            dest: to,
          }),
        );
      const failed: Error & { dest?: string } = await convertScriv(
        at(calls),
        asked(way, beside),
      ).then(
        () => new Error('done'),
        (thrown: Error) => thrown,
      );
      expect(failed.message).toContain(`-> '${GRIMSPEC}/`);
      expect(`${failed.message} ${failed.dest}`).not.toContain(STAGED);
    }
  });
});

/** Runs two converts: each waits before one of its changes, and the first ends before the second goes on. */
async function twoAt(start: string, ways: [ConvertWay, ConvertWay], stops: [number, number]) {
  const { files, at, held, beside, before } = await startOf(start);
  const [one, other] = [pausingAt(files, stops[0]), pausingAt(files, stops[1])];
  const run = (calls: FileCalls, way: ConvertWay) =>
    convertScriv(at(calls), { ...asked(way, beside), git: false }).then(
      () => 'done',
      (failed: unknown) => String(failed),
    );
  const first = run(one.calls, ways[0]);
  await Promise.race([first, one.paused]);
  const second = run(other.calls, ways[1]);
  await Promise.race([second, other.paused]);
  one.goOn();
  const ends = [await first];
  other.goOn();
  ends.push(await second);
  return { now: await held(), before, ends };
}

/** How many changes a convert makes, and some more, so that one of two can also run whole. */
async function changesOf(start: string, way: ConvertWay) {
  const { files, at, beside } = await startOf(start);
  const all = failingAt(files, 0, false);
  await convertScriv(at(all.calls), { ...asked(way, beside), git: false });
  return all.changes() + 1;
}

/**
 * Every fourth change of the first convert with every third of the other, from each of the first
 * ones, so that each two changes have a test and no test is long.
 */
const EVERY = 4;
const EVERY_OTHER = 3;
const STOPS = PAIRS.flatMap((pair) =>
  Array.from(
    { length: EVERY * EVERY_OTHER },
    (_, at) => [...pair, (at % EVERY) + 1, Math.floor(at / EVERY) + 1] as const,
  ),
);

describe('two converts at once', () => {
  it.each(STOPS)(
    'keep the .scriv once with all its bytes, whichever steps meet: %s beside %s, with %s, from changes %i and %i',
    async (way, other, start, from, fromOther) => {
      const [count, others] = [await changesOf(start, way), await changesOf(start, other)];
      expect(count).toBeGreaterThanOrEqual(EVERY);
      expect(others).toBeGreaterThanOrEqual(EVERY_OTHER);
      for (let one = from; one <= count; one += EVERY) {
        for (let two = fromOther; two <= others; two += EVERY_OTHER) {
          const { now, before, ends } = await twoAt(start, [way, other], [one, two]);
          const what = `${one} and ${two}: ${ends.join(' + ')}`;
          const at = Object.keys(now).filter((path) => path.endsWith('/Notes.scriv'));
          const isWhole = (path: string) =>
            Object.entries(PROJECT).every(([file, text]) => now[file.replace(ROOT, path)] === text);
          const texts = Object.values(now);
          const lost = Object.entries(before).filter(
            ([path, text]) => !isList(path) && !texts.includes(text),
          );
          const isOnce = way === 'wrap' && other === 'wrap' ? at.length === 1 : at.length <= 2;
          expect({ what, isOnce, isWhole: at.some(isWhole), lost }).toEqual({
            what,
            isOnce: true,
            isWhole: true,
            lost: [],
          });
        }
      }
    },
  );

  it('gives a folder back with a number, where another program took its name', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    await killedAt(
      files,
      at,
      asked('copy'),
      (call, path) => call === 'rm' && path.endsWith(CONVERT_MARK),
    );
    const calls: FileCalls = Object.create(files);
    calls.rename = async (from, to) => {
      await files.rename(from, to);
      if (from === GRIMSPEC) {
        await files.writeFile(`${to}/mine.txt`, 'mine');
        await files.mkdir(`${GRIMSPEC}/theirs`, { recursive: true });
      }
    };
    await expect(convertScriv(at(calls), asked('wrap'))).rejects.toThrow(`there: ${GRIMSPEC}`);
    const now = await held();
    expect(now['/work/Notes 2.grimspec/mine.txt']).toBe('mine');
    expect(now[`${GRIMSPEC}/theirs`]).toBe('a folder');
    expect(now[`${ROOT}/Notes.scrivx`]).toBe('binder');
  });
});

describe('a convert', () => {
  it('wraps the .scriv, with a repository on the branch that the config of git names', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    await files.mkdir(HOME);
    await files.writeFile(`${HOME}/.gitconfig`, '[init]\n\tdefaultBranch = main\n');
    expect(await convertScriv(at(), asked('wrap'))).toEqual({
      inside: INSIDE,
      removed: [ROOT],
      warnings: [],
    });
    expect(await currentBranch({ fs: { promises: files }, dir: GRIMSPEC })).toBe('main');
    const now = await held('/work');
    expect(now[ROOT]).toBeUndefined();
    expect(now[`${INSIDE}/Snapshots`]).toBe('a folder');
    expect(Object.keys(now).filter((path) => path.endsWith(CONVERT_MARK))).toEqual([]);
  });

  it('makes no repository in another one, or where the caller says no, and one where it says yes', async () => {
    const inOne = await startOf('no .grimspec');
    await init({ fs: { promises: inOne.files }, dir: '/work' });
    await convertScriv(inOne.at(), asked('copy'));
    expect((await inOne.held())[`${GRIMSPEC}/.git`]).toBeUndefined();
    const told = await startOf('no .grimspec');
    await convertScriv(told.at(), { ...asked('copy'), git: false });
    expect((await told.held())[`${GRIMSPEC}/.git`]).toBeUndefined();
  });

  it('keeps the branch of a repository that the .grimspec of its name has', async () => {
    const { files, at } = await startOf('a .grimspec of its name beside it');
    const fs = { promises: files };
    await init({ fs, dir: GRIMSPEC, defaultBranch: 'work' });
    await files.mkdir(HOME);
    await files.writeFile(`${HOME}/.gitconfig`, '[init]\n\tdefaultBranch = main\n');
    await convertScriv(at(), asked('wrap', GRIMSPEC));
    expect(await currentBranch({ fs, dir: GRIMSPEC })).toBe('work');
  });

  it('takes in the files of the .grimspec elsewhere, and leaves the lock out of a copy', async () => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    await files.writeFile(`${ROOT}/Files/user.lock`, 'lock');
    await convertScriv(at(), asked('copy', beside));
    const now = outsideGit(await held());
    expect(now[`${GRIMSPEC}/grimspec.tabs.json`]).toBe('tabs');
    expect(now[`${GRIMSPEC}/proposals/fix.patch`]).toBe('patch');
    expect(now[`${INSIDE}/Files/user.lock`]).toBeUndefined();
    expect(Object.keys(now).filter((path) => path.startsWith(`${DOCS}/`))).toEqual([]);
  });

  it('leaves the files that another .scriv shares, and that one on the list', async () => {
    const { at, held, beside } = await startOf('a .grimspec elsewhere that tracks another too');
    await convertScriv(at(), asked('wrap', beside));
    const now = await held();
    expect(now[`${GRIMSPEC}/preview/README.md`]).toBe('preview');
    expect(now[`${GRIMSPEC}/.gitignore`]).toBe(ownFilesIgnored(''));
    expect(now[`${DOCS}/proposals/fix.patch`]).toBe('patch');
    expect(now[`${DOCS}/views/work/Notes`]).toBeUndefined();
    expect(now[`${DOCS}/views/work/Other/grimspec.tabs.json`]).toBe('tabs of the other');
    expect(now[`${DOCS}/${SCRIV_LIST}`]).not.toContain('Notes.scriv');
  });

  it('joins the lines of the two .gitignore files', async () => {
    const { at, held, beside } = await startOf('a .grimspec of its name beside it');
    await convertScriv(at(), asked('wrap', beside));
    expect((await held())[`${GRIMSPEC}/.gitignore`]).toBe('/mine\n/grimspec.tabs.json\n');
  });

  it.each([
    ['a .grimspec of its name beside it', `${GRIMSPEC}/views/Notes/proposals`],
    ['a .grimspec elsewhere that tracks it alone', `${DOCS}/views/work/Notes/proposals`],
  ])('refuses two files of one name, and changes nothing: %s', async (start, clash) => {
    const { files, at, held, beside } = await startOf(start);
    await files.mkdir(clash);
    await files.writeFile(`${clash}/fix.patch`, 'another patch');
    const before = await held();
    await expect(checkConvert(at(), asked('wrap', beside))).rejects.toMatchObject({
      kind: 'alreadyThere',
      message: `there: ${GRIMSPEC}/proposals`,
    });
    expect(await held()).toEqual(before);
  });

  it('refuses before it changes anything', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    const inOne = convertScriv(at(), { ...asked('wrap'), root: '/a/b.grimspec/c.scriv' });
    await expect(inOne).rejects.toMatchObject({ kind: 'inOne' });
    await files.mkdir('/linked/p.grimspec/p.scriv', { recursive: true });
    await files.symlink('/linked/p.grimspec/p.scriv', '/work/Link.scriv');
    const linked = convertScriv(at(), { ...asked('wrap'), root: '/work/Link.scriv' });
    await expect(linked).rejects.toThrow('in one: /work/Link.scriv');
    await files.writeFile(`${ROOT}/Files/user.lock`, 'lock');
    await expect(convertScriv(at(), asked('wrap'))).rejects.toThrow(`held: ${ROOT}`);
    await files.mkdir(GRIMSPEC);
    const before = await held();
    await expect(convertScriv(at(), asked('copy'))).rejects.toMatchObject({
      kind: 'alreadyThere',
      message: `there: ${GRIMSPEC}`,
    });
    expect(await held()).toEqual(before);
  });

  it.each(['../real/Notes.scriv', '/real/Notes.scriv'])(
    'refuses to wrap a link, and copies what it leads to: %s',
    async (to) => {
      const { files, at, held } = diskWith({ '/real/Notes.scriv/Notes.scrivx': 'the real one' });
      await files.rm(ROOT, { recursive: true });
      await files.symlink(to, ROOT);
      const before = await held();
      await expect(convertScriv(at(), asked('wrap'))).rejects.toMatchObject({
        kind: 'isLink',
        message: `link: ${ROOT} to /real/Notes.scriv`,
      });
      expect(await held()).toEqual(before);
      await convertScriv(at(), asked('copy'));
      expect(await files.readFile(`${INSIDE}/Notes.scrivx`, 'utf8')).toBe('the real one');
    },
  );

  it('wraps a .scriv in a folder that a link leads to', async () => {
    const { files, at } = await startOf('no .grimspec');
    await files.symlink('/work', '/linked');
    const { inside } = await convertScriv(at(), {
      ...asked('wrap'),
      root: '/linked/Notes.scriv',
    });
    expect(inside).toBe('/linked/Notes.grimspec/Notes.scriv');
    expect(await files.readFile(`${INSIDE}/Notes.scrivx`, 'utf8')).toBe('binder');
  });

  it('refuses a .grimspec of its name that tracks others or holds a .scriv of its name', async () => {
    const { files, at } = await startOf('a .grimspec of its name beside it');
    await files.mkdir(INSIDE);
    await expect(convertScriv(at(), asked('wrap', GRIMSPEC))).rejects.toThrow(`there: ${INSIDE}`);
    await files.mkdir(OTHER);
    await writeScrivList(at(), GRIMSPEC, [ROOT, OTHER]);
    await expect(convertScriv(at(), asked('wrap', GRIMSPEC))).rejects.toThrow(
      `tracks: ${GRIMSPEC}, ${OTHER}`,
    );
  });

  it('refuses a file of its own there that would go over a shared one', async () => {
    const { files, at, held } = await startOf('a .grimspec of its name beside it');
    await files.writeFile(`${GRIMSPEC}/grimspec.tabs.json`, 'mine');
    const before = await held();
    await expect(convertScriv(at(), asked('wrap', GRIMSPEC))).rejects.toThrow(
      `there: ${GRIMSPEC}/grimspec.tabs.json`,
    );
    expect(await held()).toEqual(before);
  });

  it('writes over nothing that came to be there while it copied', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    const calls: FileCalls = Object.create(files);
    calls.copyFile = async (...given) => {
      await files.mkdir(GRIMSPEC, { recursive: true });
      await files.copyFile(...given);
    };
    await expect(convertScriv(at(calls), asked('copy'))).rejects.toThrow(`there: ${GRIMSPEC}`);
    const now = await held('/work');
    expect(Object.keys(now).filter((path) => path.startsWith(GRIMSPEC))).toEqual([GRIMSPEC]);
  });

  it('takes the files of a .grimspec that has no list', async () => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    await files.rm(`${DOCS}/${SCRIV_LIST}`);
    await convertScriv(at(), asked('wrap', beside));
    const now = await held();
    expect(now[`${GRIMSPEC}/proposals/fix.patch`]).toBe('patch');
    expect(now[`${DOCS}/${SCRIV_LIST}`]).toBeUndefined();
  });

  it('refuses to take the files of a .grimspec that holds a .scriv', async () => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    await files.mkdir(`${DOCS}/Own.scriv`);
    await files.writeFile(`${DOCS}/Note.scriv`, 'a file');
    const before = await held();
    await expect(convertScriv(at(), asked('wrap', beside))).rejects.toMatchObject({
      kind: 'holdsProject',
      message: `holds: ${DOCS}, Own.scriv`,
    });
    expect(await held()).toEqual(before);
  });

  it("takes in the project's own files through a linked folder", async () => {
    const { files, at, held } = await startOf('a .grimspec elsewhere that tracks it alone');
    await files.symlink('/docs', '/work/alias');
    await files.symlink('/work', '/linked');
    const given = { ...asked('wrap', '/work/alias/Docs.grimspec'), root: '/linked/Notes.scriv' };
    expect((await convertScriv(at(), given)).warnings).toEqual([]);
    const now = await held('/work');
    expect(now[`${GRIMSPEC}/grimspec.tabs.json`]).toBe('tabs');
    expect(now[`${GRIMSPEC}/proposals/fix.patch`]).toBe('patch');
    expect(await held('/docs')).toEqual({ [DOCS]: 'a folder' });
  });

  it('takes the .grimspec of its name in other letter case, where the disk ignores case', async () => {
    const { files, at, held } = await startOf('a .grimspec of its name beside it');
    const calls: FileCalls = Object.create(files);
    for (const name of [...CHANGES, 'access', 'stat', 'lstat', 'readdir', 'readFile'] as const) {
      Object.assign(calls, {
        [name]: (...given: unknown[]) => Reflect.apply(files[name], files, given.map(asKept)),
      });
    }
    calls.realpath = async (path) => path;
    await convertScriv(at(calls), asked('wrap', '/work/notes.grimspec'));
    expect((await held())[`${INSIDE}/Notes.scrivx`]).toBe('binder');
  });

  it('refuses a link to no file where it copies, and names it', async () => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    await files.symlink('/docs', `${ROOT}/Files/Folder`);
    await files.symlink('a/content.rtf', `${ROOT}/Files/Data/to-a-file.rtf`);
    const before = await held();
    const said = `no file: ${ROOT}/Files/Folder to /docs`;
    await expect(convertScriv(at(), asked('copy'))).rejects.toThrow(said);
    const to = '/work/Shared.scriv';
    await expect(exportScriv(at(), { root: ROOT, to, words: WORDS })).rejects.toThrow(said);
    await files.symlink('nowhere', `${DOCS}/proposals/gone.patch`);
    await expect(convertScriv(at(), asked('wrap', beside))).rejects.toThrow(
      `no file: ${DOCS}/proposals/gone.patch to nowhere`,
    );
    await files.rm(`${DOCS}/proposals/gone.patch`);
    expect(await held()).toEqual(before);
  });

  it('refuses a link to a file outside where it copies, and copies one to a file inside', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    await files.writeFile('/work/secret.txt', 'secret');
    await files.symlink('Data/a/content.rtf', `${ROOT}/Files/in.rtf`);
    const out = `${ROOT}/Files/out.txt`;
    await files.symlink('../../secret.txt', out);
    const before = await held();
    const said = `leaves ${ROOT}: ${out} to /work/secret.txt`;
    const to = '/work/Shared.scriv';
    await expect(convertScriv(at(), asked('copy'))).rejects.toThrow(said);
    await expect(exportScriv(at(), { root: ROOT, to, words: WORDS })).rejects.toThrow(said);
    expect(await held()).toEqual(before);
    await files.rm(out);
    await exportScriv(at(), { root: ROOT, to, words: WORDS });
    expect((await held())[`${to}/Files/in.rtf`]).toBe('words');
  });

  it.each([
    ['a file', 'grimspec.linked.json', '/work/secret/key.txt', 'grimspec.linked.json'],
    ['a folder', 'linked', '/work/secret', 'linked'],
    [
      'a file in a folder',
      'proposals/linked.patch',
      '/work/secret/key.txt',
      'proposals/linked.patch',
    ],
  ])('refuses %s of the .grimspec that is a link out of it', async (_, name, to, link) => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    await files.mkdir('/work/secret');
    await files.writeFile('/work/secret/key.txt', 'secret');
    await files.symlink(to, `${DOCS}/${name}`);
    const before = await held();
    await expect(convertScriv(at(), asked('wrap', beside))).rejects.toThrow(
      `leaves ${DOCS}: ${DOCS}/${link} to ${to}`,
    );
    expect(await held()).toEqual(before);
  });

  it('says that a link of the .grimspec leads to no file, where it leads to nothing', async () => {
    const { files, at, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    await files.symlink('nowhere', `${DOCS}/grimspec.linked.json`);
    await expect(convertScriv(at(), asked('wrap', beside))).rejects.toThrow(
      `no file: ${DOCS}/grimspec.linked.json to nowhere`,
    );
  });

  it.each([
    ['of the .scriv', `${ROOT}/Files/Data/b/picture.png`],
    ['of the .grimspec', `${DOCS}/grimspec.spelling.json`],
  ])(
    'copies nothing through a link that takes the place of a file %s in the copy',
    async (_, file) => {
      const { files, at, held, beside } = await startOf(
        'a .grimspec elsewhere that tracks it alone',
      );
      await files.writeFile('/work/secret.txt', 'secret');
      const calls: FileCalls = Object.create(files);
      calls.mkdir = async (...given) => {
        calls.mkdir = files.mkdir.bind(files);
        await files.rm(file);
        await files.symlink('/work/secret.txt', file);
        return await files.mkdir(...given);
      };
      await expect(convertScriv(at(calls), asked('copy', beside))).rejects.toThrow(
        `${file} to /work/secret.txt`,
      );
      expect(Object.keys(await held()).filter((path) => path.startsWith(GRIMSPEC))).toEqual([]);
    },
  );

  it('takes a link of the .grimspec to a different folder in it', async () => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    await files.symlink('../grimspec.spelling.json', `${DOCS}/proposals/words.json`);
    await convertScriv(at(), asked('wrap', beside));
    expect((await held())[`${GRIMSPEC}/proposals/words.json`]).toBe('spelling');
  });

  it('warns of a relative link that leads out of the .scriv, which the move breaks', async () => {
    const { files, at } = await startOf('no .grimspec');
    await files.writeFile('/work/pic.png', 'pixels');
    await files.symlink('../../pic.png', `${ROOT}/Files/out.png`);
    await files.symlink('/work/pic.png', `${ROOT}/Files/full.png`);
    await files.symlink('Data/a/content.rtf', `${ROOT}/Files/in.rtf`);
    const said = [`breaks: ${ROOT}/Files/out.png to ../../pic.png`];
    expect((await checkConvert(at(), asked('wrap'))).warnings).toEqual(said);
    expect((await convertScriv(at(), asked('wrap'))).warnings).toEqual(said);
  });

  it('finds each .grimspec beside the .scriv that tracks it', async () => {
    const { files, at } = await startOf('no .grimspec');
    for (const name of ['Docs', 'Empty', 'Broken', 'Other']) {
      await files.mkdir(`/work/${name}.grimspec`);
    }
    await writeScrivList(at(), '/work/Docs.grimspec', [OTHER, ROOT]);
    await writeScrivList(at(), '/work/Other.grimspec', [OTHER]);
    await files.writeFile(`/work/Broken.grimspec/${SCRIV_LIST}`, 'no list');
    await files.writeFile('/work/File.grimspec', 'a file');
    expect(await trackersBeside(at(), ROOT)).toEqual(['/work/Docs.grimspec']);
  });

  it('says where the .scriv goes, and writes nothing, for a preview', async () => {
    const { at, held, before } = await startOf('no .grimspec');
    expect(await checkConvert(at(), asked('wrap'))).toMatchObject({
      grimspec: GRIMSPEC,
      inside: INSIDE,
      git: true,
      leaves: [ROOT],
    });
    expect(await held()).toEqual(before);
    const other = await startOf('a .grimspec elsewhere that tracks it alone');
    const { leaves } = await checkConvert(other.at(), asked('copy', DOCS));
    expect(leaves).toEqual(
      expect.arrayContaining([
        `${DOCS}/proposals`,
        `${DOCS}/grimspec.spelling.json`,
        `${DOCS}/views/work/Notes/grimspec.tabs.json`,
      ]),
    );
    expect(leaves).not.toContain(ROOT);
  });
});

describe('an export', () => {
  const TO = '/work/Shared.scriv';
  const asking = { root: ROOT, to: TO, words: WORDS };

  it('writes the .scriv alone, without the lock, and gives the copy its ending', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    await files.writeFile(`${ROOT}/Files/user.lock`, 'lock');
    expect(await exportScriv(at(), { ...asking, to: '/work/Shared' })).toBe(TO);
    const { [`${ROOT}/Files/user.lock`]: lock, ...project } = await held(ROOT);
    expect(lock).toBe('lock');
    const copied = Object.entries(project).map(([path, text]) => [path.replace(ROOT, TO), text]);
    expect(await held(TO)).toEqual(Object.fromEntries(copied));
    expect(await exportScriv(at(), { ...asking, to: '/work/Other.SCRIV' })).toBe(
      '/work/Other.SCRIV',
    );
  });

  it('refuses a place in the project, the project itself, and one that is there', async () => {
    const { files, at, held, before } = await startOf('no .grimspec');
    const inside = `${ROOT}/Files/Copy.scriv`;
    for (const to of [inside, ROOT]) {
      await expect(exportScriv(at(), { ...asking, to })).rejects.toThrow(
        `into itself: ${to}, ${ROOT}`,
      );
    }
    expect(await held()).toEqual(before);
    await files.mkdir(TO);
    await expect(exportScriv(at(), asking)).rejects.toMatchObject({ kind: 'alreadyThere' });
  });

  it("refuses a place in the project's own .grimspec, around it or beside it", async () => {
    const { files, at, held, beside } = await startOf('a .grimspec elsewhere that tracks it alone');
    const before = await held();
    const to = `${DOCS}/Shared.scriv`;
    await expect(exportScriv(at(), { ...asking, beside, to })).rejects.toMatchObject({
      kind: 'intoGrimspec',
      message: `into: ${DOCS}, ${to}`,
    });
    expect(await held()).toEqual(before);
    await convertScriv(at(), asked('wrap', beside));
    const within = { ...asking, root: INSIDE, to: `${GRIMSPEC}/Shared` };
    await expect(exportScriv(at(), within)).rejects.toThrow(`into: ${GRIMSPEC}`);
    expect(await files.readdir(GRIMSPEC)).not.toContain('Shared.scriv');
  });

  it('leaves nothing where a change to the disk fails, and ends once the disk takes it', async () => {
    const whole = await startOf('no .grimspec');
    const all = failingAt(whole.files, 0, false);
    await exportScriv(whole.at(all.calls), asking);
    for (let which = 1; which <= all.changes(); which += 1) {
      const { files, at, held, before } = await startOf('no .grimspec');
      const failing = failingAt(files, which, false);
      expect(await refusedWith(exportScriv(at(failing.calls), asking))).toBe('ENOSPC');
      expect(await held(), `change ${which}`).toEqual(before);
      const gone = failingAt(files, which, true);
      expect(await refusedWith(exportScriv(at(gone.calls), asking))).toBe('ENOSPC');
      expect((await held())[TO]).toBeUndefined();
      await exportScriv(at(), asking);
      expect((await held())[`${TO}/Files/Data/a/content.rtf`]).toBe('words');
    }
  });

  it('writes over nothing that came to be there while it copied', async () => {
    const { files, at, held } = await startOf('no .grimspec');
    const calls: FileCalls = Object.create(files);
    calls.copyFile = async (...given) => {
      await files.mkdir(TO, { recursive: true });
      await files.copyFile(...given);
    };
    await expect(exportScriv(at(calls), asking)).rejects.toThrow(`there: ${TO}`);
    expect(Object.keys(await held('/work')).filter((path) => path.includes('Shared'))).toEqual([
      TO,
    ]);
  });

  it('takes a stop between two files', async () => {
    const { at, held, before } = await startOf('no .grimspec');
    const stop = AbortSignal.abort(new Error('by the person'));
    await expect(exportScriv(at(), { ...asking, stop })).rejects.toThrow('by the person');
    expect(await held()).toEqual(before);
  });
});
