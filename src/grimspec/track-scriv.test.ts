import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as paths from 'pathe';
import { memoryFiles, textBytes } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { featureText } from './grimspec-format.ts';
import { isScrivList, SCRIV_LIST } from './scriv-list.ts';
import {
  NotAListError,
  othersTracked,
  SameOwnFolderError,
  ScrivListFileError,
  trackedBy,
  trackScriv,
  untrackScriv,
  writeScrivList,
} from './track-scriv.ts';
import type { ListFiles } from './track-scriv.ts';

/** The `.grimspec` beside the `.scriv` files, and its list. */
const GRIMSPEC = '/work/Guide.grimspec';
const LIST = paths.join(GRIMSPEC, SCRIV_LIST);

/** A `.scriv` there, by its full path, which holds a file so that its folder is there. */
const scriv = (name: string) => `/work/${name}.scriv`;
const holdsScriv = (name: string) =>
  [paths.join(scriv(name), `${name}.scrivx`), textBytes('')] as const;

/** What a change of a whole file made of each file it changed, by its path. */
type Changes = Map<string, string | undefined>;

/** The list's place: files in memory that hold each `.scriv` named, and this list text if any. */
function listIn(names: string[], list?: string, fullPaths = true) {
  const entries = names.map(holdsScriv);
  const files = memoryFiles(list === undefined ? entries : [...entries, [LIST, textBytes(list)]]);
  const changes: Changes = new Map();
  const at: ListFiles = {
    files: files.promises,
    paths,
    changeWhole: async (file, change) => {
      const changed = change(await files.promises.readFile(file, 'utf8').catch(() => ''));
      changes.set(file, changed);
      if (changed !== undefined) {
        await files.promises.writeFile(file, changed);
      }
    },
    fullPaths,
  };
  return { at, changes };
}

/** A failure of the file layer, with its code. */
const failure = (code: string) => Object.assign(new Error(code), { code });

/** The list's place, where one call of the file layer fails with this failure. */
function failingIn(call: keyof FileCalls, failed: Error, list?: string): ListFiles {
  const { at } = listIn([], list);
  const files: FileCalls = Object.create(at.files);
  const failing = () => Promise.reject(failed);
  Object.assign(files, { [call]: failing });
  return { ...at, files, ...(call === 'writeFile' ? { changeWhole: failing } : {}) };
}

describe('the .scriv files a .grimspec tracks', () => {
  it('are none where it has no list', async () => {
    expect(await trackedBy(listIn([]).at, GRIMSPEC)).toEqual([]);
  });

  it('are those of its list', async () => {
    const list = featureText({ scriv: [{ relative: '../Guide.scriv' }] });
    expect(await trackedBy(listIn(['Guide'], list).at, GRIMSPEC)).toEqual([
      { relative: '../Guide.scriv' },
    ]);
  });

  it('stop the call where the list is no JSON, or the file layer refuses its read', async () => {
    await expect(trackedBy(listIn([], '{no').at, GRIMSPEC)).rejects.toThrow(
      new NotAListError(GRIMSPEC),
    );
    const refused = failure('EACCES');
    const stopped = await trackedBy(failingIn('readFile', refused), GRIMSPEC).catch(
      (failed: unknown) => failed,
    );
    expect(stopped).toBeInstanceOf(ScrivListFileError);
    expect(stopped).toMatchObject({ file: LIST, doing: 'read', cause: refused });
  });
});

describe('the list a .grimspec writes', () => {
  it("keeps each .scriv's path from it and its full path, and writes no .gitignore", async () => {
    const { at, changes } = listIn(['Guide'], featureText({ scriv: [] }));
    await writeScrivList(at, GRIMSPEC, [scriv('Guide')]);
    expect(await at.files.readFile(LIST, 'utf8')).toBe(
      featureText({ scriv: [{ relative: '../Guide.scriv', absolute: scriv('Guide') }] }),
    );
    expect([...changes.keys()]).toEqual([LIST]);
  });

  it('keeps no full path in a browser', async () => {
    const { at } = listIn(['Guide'], featureText({ scriv: [] }), false);
    await writeScrivList(at, GRIMSPEC, [scriv('Guide')]);
    expect(await at.files.readFile(LIST, 'utf8')).toBe(
      featureText({ scriv: [{ relative: '../Guide.scriv' }] }),
    );
  });

  it('goes with none on it', async () => {
    const { at } = listIn(['Guide'], featureText({ scriv: [] }));
    await writeScrivList(at, GRIMSPEC, []);
    await expect(at.files.stat(LIST)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('is written whole, in one step, never in its place', async () => {
    const { at } = listIn(['Guide'], featureText({ scriv: [] }));
    const files: FileCalls = Object.create(at.files);
    Object.assign(files, { writeFile: () => Promise.reject(failure('EIO')) });
    await writeScrivList({ ...at, files }, GRIMSPEC, [scriv('Guide')]);
    expect(await trackedBy(at, GRIMSPEC)).toHaveLength(1);
  });

  it('stops the call where the file layer refuses its write or its removal', async () => {
    const refused = failure('EROFS');
    await expect(
      writeScrivList(failingIn('writeFile', refused), GRIMSPEC, [scriv('Guide')]),
    ).rejects.toMatchObject({ file: LIST, doing: 'write', cause: refused });
    await expect(writeScrivList(failingIn('rm', refused), GRIMSPEC, [])).rejects.toMatchObject({
      file: LIST,
      doing: 'remove',
      cause: refused,
    });
  });
});

/** The text of a list that tracks each `.scriv` named, beside the `.grimspec`. */
const tracking = (...names: string[]) =>
  featureText({ scriv: names.map((name) => ({ relative: `../${name}.scriv` })) });

describe('a .scriv on the list of a .grimspec', () => {
  it('goes after those it tracks, once, and leaves the .gitignore there as it is', async () => {
    const { at, changes } = listIn(['Guide', 'Notes'], tracking('Guide'));
    await trackScriv(at, GRIMSPEC, scriv('Notes'));
    await trackScriv(at, GRIMSPEC, scriv('Guide'));
    expect(await othersTracked(at, GRIMSPEC, [])).toEqual([scriv('Guide'), scriv('Notes')]);
    expect(new Set(changes.keys())).toEqual(new Set([LIST]));
  });

  it("stops where another's own folder there would be its own", async () => {
    const { at } = listIn(['Guide'], tracking('Guide'));
    await expect(trackScriv(at, GRIMSPEC, '/Guide.scriv')).rejects.toThrow(
      new SameOwnFolderError('Guide.grimspec', scriv('Guide')),
    );
  });

  it('comes off it, and the others stay', async () => {
    const { at } = listIn(['Guide', 'Notes'], tracking('Guide', 'Notes'));
    await untrackScriv(at, GRIMSPEC, ['/work/./Guide.scriv']);
    expect(await othersTracked(at, GRIMSPEC, [])).toEqual([scriv('Notes')]);
  });
});

describe('the name of the list', () => {
  it('tells it from the other files of a .grimspec, and is in the error of one that is no list', () => {
    expect(isScrivList('grimspec.scriv.json')).toBe(true);
    expect(isScrivList('grimspec.styles.json')).toBe(false);
    expect(new NotAListError(GRIMSPEC).list).toBe('grimspec.scriv.json');
  });
});
