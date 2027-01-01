import * as fs from 'node:fs';
import * as path from 'node:path';
import { disk } from '@magicians/filesystem/disk';
import { openRepository } from '@magicians/git-repository';
import { commitOf } from '@magicians/git-repository/revision';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import {
  flatten,
  namesFile,
  openProject,
  readModel,
  saveProject,
  setCustomField,
  TARGET_FILE_FIELD,
} from 'scriv-tools';
import type { ItemMetadata } from 'scriv-tools';
import { takeMachineLock } from 'scriv-tools/machine-lock';
import { describe, expect, it, vi } from 'vite-plus/test';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { fixtureModel } from '../../test/fixture-project.ts';
import { fixtureGraph } from '../../test/graphs.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { keepCameIn, takenIn } from './came-in.ts';
import { changedLook } from './changed-since.ts';
import { keepIngested } from './ingested-files.ts';
import { keepWritten, oldFiles, settleLeft } from './left-files.ts';
import type { CompiledPages } from './left-files.ts';
import { leftQuestion } from './left-words.ts';
import { madeItems, namedFiles, takenFiles } from './named-files.ts';
import type { NamedFiles } from './named-files.ts';
import { forgetUpdated, heldBefore, keepUpdated } from './updated-files.ts';
import { COMPILE_CHOICES_FILE } from '../grimspec/preview-place.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { changedPages, isWritten, keepIfWhole, projectState } from './written-state.ts';
import {
  keepState,
  lastWrittenFolder,
  readTexts,
  readWritten,
  writeWritten,
  writtenPages,
  writtenPlace,
} from './written-record.ts';
import type { WrittenPlace } from './written-record.ts';
import { writeCompiledFolder } from '../grimspec/feature-files.ts';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';
import { SCRIV_LIST } from '../grimspec/scriv-list.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** A person's answer whether these files go. */
type Choose = Parameters<typeof settleLeft>[2];

/** What the items of a project name, and the items that it holds. */
const names = (files: Iterable<string>, items: string[] = []): NamedFiles => ({
  files: new Set(files),
  items: new Set(items),
});

/** What a project names whose own compile takes each file that it names. */
const allTaken = (files: string[]) => ({ named: names(files), taken: new Set(files) });

const bytes = (text: string) => new TextEncoder().encode(text);

/** A person who agrees, and one who does not. */
const YES = async () => true;
const NO = async () => false;

/** Where a path leads on a disk that holds `Two.md` and ignores case. */
const sameFile: typeof disk.realpath = async (at) => at.replace(/two\.md$/i, 'Two.md');

/** A `.grimspec` with a project, beside a folder of compiled files. */
function opened() {
  const top = newFolder();
  const keeper = path.join(top, 'Book.grimspec');
  const folder = path.join(top, 'docs');
  fs.mkdirSync(keeper);
  fs.mkdirSync(folder);
  const scriv = writeProject(path.join(keeper, 'Book.scriv'));
  const place = { fileSystem: disk, scriv, grimspec: keeper, keeper, folder, isTracked: false };
  /** Compiles these files, whose pages an item names, and settles what is left. */
  async function compiled(
    files: Record<string, string>,
    choose: Choose = NO,
    more: { named?: string[]; items?: string[]; dryRun?: boolean } & Pick<
      CompiledPages,
      'compiled' | 'known' | 'state'
    > = {},
  ) {
    const written = new Map(Object.entries(files));
    if (!more.dryRun) {
      writeFiles([...written].map(([file, text]) => [path.join(folder, file), text]));
    }
    const { named = [...written.keys()].filter(namesFile), items, dryRun, ...pages } = more;
    const given = { written, named: names(named, items), taken: new Set(named), ...pages };
    return await settleLeft({ ...place, dryRun }, given, choose);
  }
  const there = (file: string) => fs.existsSync(path.join(folder, file));
  return { top, keeper, folder, place, compiled, there };
}

describe('settleLeft', () => {
  it('asks to remove the file of a page that moved, and removes it on a yes', async () => {
    const { compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const choose = vi.fn<Choose>(YES);
    const settled = await compiled({ 'one.md': 'One', 'guide/two.md': 'Two' }, choose);
    expect(choose.mock.calls).toEqual([[['two.md'], []]]);
    expect(settled).toEqual({
      removed: ['two.md'],
      stay: [],
      tracked: [],
      changed: [],
      failed: [],
      broken: [],
    });
    expect([there('two.md'), there('one.md'), there('guide/two.md')]).toEqual([false, true, true]);
    const again = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'One', 'guide/two.md': 'Two' }, again);
    expect(again).not.toHaveBeenCalled();
  });

  it('leaves each file on a no, and asks again at the next compile', async () => {
    const { compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const settled = await compiled({ 'one.md': 'One' });
    expect(settled).toMatchObject({ removed: [], stay: ['two.md'], changed: [] });
    expect(there('two.md')).toBe(true);
    expect((await compiled({ 'one.md': 'One' }, YES)).removed).toEqual(['two.md']);
  });

  it('asks nothing with no record, as after a fresh clone', async () => {
    const { folder, compiled, there } = opened();
    writeFiles([[path.join(folder, 'old.md'), 'Old']]);
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'One' }, choose);
    expect(choose).not.toHaveBeenCalled();
    expect(there('old.md')).toBe(true);
  });

  it('reads a record of another form as none, and starts it anew', async () => {
    const { keeper, compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const at = path.join(keeper, WRITTEN_FILES);
    const { version, ...unversioned } = JSON.parse(fs.readFileSync(at, 'utf8'));
    fs.writeFileSync(at, JSON.stringify(unversioned));
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'One' }, choose);
    expect(choose).not.toHaveBeenCalled();
    expect(JSON.parse(fs.readFileSync(at, 'utf8'))).toMatchObject({ version });
  });

  it('reads a record that is no record as none', async () => {
    const { keeper, compiled } = opened();
    for (const text of ['{no', '{"projects":[]}']) {
      fs.writeFileSync(path.join(keeper, WRITTEN_FILES), text);
      const choose = vi.fn<Choose>(YES);
      await compiled({ 'one.md': 'One' }, choose);
      expect(choose).not.toHaveBeenCalled();
    }
  });

  it('never offers a file that someone changed since, and names it', async () => {
    const { folder, compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    fs.writeFileSync(path.join(folder, 'two.md'), 'My own words');
    const choose = vi.fn<Choose>(YES);
    const settled = await compiled({ 'one.md': 'One' }, choose);
    expect(choose).not.toHaveBeenCalled();
    expect(settled).toMatchObject({ removed: [], stay: [], changed: ['two.md'] });
    expect(there('two.md')).toBe(true);
  });

  it('keeps a file that someone changes while the question shows', async () => {
    const { folder, compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const settled = await compiled({ 'one.md': 'One' }, async () => {
      fs.writeFileSync(path.join(folder, 'two.md'), 'My own words');
      return true;
    });
    expect(settled).toMatchObject({ removed: [], stay: [], changed: ['two.md'] });
    expect(there('two.md')).toBe(true);
  });

  it('forgets a file that is gone from the folder', async () => {
    const { folder, compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    fs.rmSync(path.join(folder, 'two.md'));
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'One' }, choose);
    writeFiles([[path.join(folder, 'two.md'), 'Two']]);
    await compiled({ 'one.md': 'One' }, choose);
    expect(choose).not.toHaveBeenCalled();
  });

  it('never offers a file that a page still names, though this compile leaves it out', async () => {
    const { compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'One' }, choose, { named: ['one.md', './two.md'] });
    expect(choose).not.toHaveBeenCalled();
  });

  it('offers nothing for two pages that swap their files', async () => {
    const { folder, compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'Two', 'two.md': 'One' }, choose);
    expect(choose).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(folder, 'two.md'), 'utf8')).toBe('One');
  });

  it('never offers an old name that leads to a file of a page, as on a disk that ignores case', async () => {
    const { folder, place, compiled, there } = opened();
    await compiled({ 'Two.md': 'Two' });
    writeFiles([[path.join(folder, 'two.md'), 'Two']]);
    const fileSystem = Object.assign(Object.create(disk), { realpath: sameFile });
    const choose = vi.fn<Choose>(YES);
    const pages = { written: new Map([['two.md', 'Two']]), ...allTaken(['two.md']) };
    await settleLeft({ ...place, fileSystem }, pages, choose);
    expect(choose).not.toHaveBeenCalled();
    expect(there('Two.md')).toBe(true);
  });

  it('offers an old name that differs only in case where the disk holds both files', async () => {
    const { compiled, there } = opened();
    await compiled({ 'Two.md': 'Two' });
    expect((await compiled({ 'two.md': 'Two' }, YES)).removed).toEqual(['Two.md']);
    expect(there('two.md')).toBe(true);
  });

  it('never offers a link, or a file that a link leads out of the folder', async () => {
    const { top, folder, compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two', 'guide/three.md': 'Three' });
    writeFiles([
      [path.join(top, 'away/two.md'), 'Two'],
      [path.join(top, 'away/three.md'), 'Three'],
    ]);
    fs.rmSync(path.join(folder, 'two.md'));
    fs.symlinkSync(path.join(top, 'away/two.md'), path.join(folder, 'two.md'));
    fs.rmSync(path.join(folder, 'guide'), { recursive: true });
    fs.symlinkSync(path.join(top, 'away'), path.join(folder, 'guide'));
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'One' }, choose);
    expect(choose).not.toHaveBeenCalled();
  });

  it('never offers a path of the record that leads out of the folder', async () => {
    const { top, keeper, compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const record = path.join(keeper, WRITTEN_FILES);
    fs.writeFileSync(record, fs.readFileSync(record, 'utf8').replace('"two.md"', '"../two.md"'));
    writeFiles([[path.join(top, 'two.md'), 'Two']]);
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'One' }, choose);
    expect(choose).not.toHaveBeenCalled();
  });

  it('never offers a file that git ignores, and offers one that git tracks', async () => {
    const { top, compiled } = opened();
    await initRepo(top);
    await compiled({ 'one.md': 'One', 'two.md': 'Two', 'three.md': 'Three' });
    await commitFiles(top, { '.gitignore': 'docs/two.md\n' }, 'The ignores');
    const choose = vi.fn<Choose>(YES);
    expect((await compiled({ 'one.md': 'One' }, choose)).removed).toEqual(['three.md']);
    expect(choose.mock.calls).toEqual([[['three.md'], []]]);
  });

  it('offers an image only once each page is written again', async () => {
    const { compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two', 'cat.png': 'cat' });
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'One' }, choose, { named: ['one.md', 'two.md'] });
    expect(choose).not.toHaveBeenCalled();
    expect((await compiled({ 'one.md': 'One', 'two.md': 'Two' }, YES)).removed).toEqual([
      'cat.png',
    ]);
  });

  it('keeps a record of its own for each folder', async () => {
    const { top, compiled, place } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const other = { ...place, folder: path.join(top, 'site') };
    writeFiles([[path.join(top, 'site/one.md'), 'One']]);
    const choose = vi.fn<Choose>(YES);
    const pages = { written: new Map([['one.md', 'One']]), ...allTaken(['one.md']) };
    await settleLeft(other, pages, choose);
    expect(choose).not.toHaveBeenCalled();
    expect((await compiled({ 'one.md': 'One' }, YES)).removed).toEqual(['two.md']);
  });

  it('makes no .grimspec again that a person moved, for its record', async () => {
    const { keeper, compiled } = opened();
    fs.renameSync(keeper, `${keeper}-moved`);
    await expect(compiled({ 'one.md': 'One' })).rejects.toThrow('ENOENT');
    expect(fs.existsSync(keeper)).toBe(false);
  });

  it('writes no .gitignore for its record', async () => {
    const { keeper, compiled } = opened();
    await compiled({ 'one.md': 'One' });
    expect(fs.readdirSync(keeper).filter((file) => file !== 'Book.scriv')).toEqual([WRITTEN_FILES]);
  });

  it('says which file did not go and why, and removes the others', async () => {
    const { place, compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'three.md': 'Three', 'two.md': 'Two' });
    const rm = vi
      .fn<typeof disk.rm>()
      .mockRejectedValueOnce(new Error('EPERM'))
      .mockImplementationOnce((...asked) => disk.rm(...asked));
    const fileSystem = Object.assign(Object.create(disk), { rm });
    const pages = { written: new Map([['one.md', '[a](three.md)']]), ...allTaken(['one.md']) };
    expect(await settleLeft({ ...place, fileSystem }, pages, YES)).toMatchObject({
      removed: ['two.md'],
      failed: [{ file: 'three.md', why: 'EPERM' }],
      broken: [],
    });
    expect([there('three.md'), there('two.md')]).toEqual([true, false]);
    expect((await compiled({ 'one.md': 'One' }, YES)).removed).toEqual(['three.md']);
  });

  it('writes and removes nothing in a dry run, and says what would go', async () => {
    const { keeper, compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const record = fs.readFileSync(path.join(keeper, WRITTEN_FILES), 'utf8');
    const settled = await compiled({ 'one.md': 'Other' }, YES, { dryRun: true });
    expect(settled.removed).toEqual(['two.md']);
    expect(there('two.md')).toBe(true);
    expect(fs.readFileSync(path.join(keeper, WRITTEN_FILES), 'utf8')).toBe(record);
  });
});

/** Settles `deep/two words.md` where `one.md` holds this text. */
async function linked(text: string, choose: Choose = YES) {
  const { compiled } = opened();
  await compiled({ 'one.md': 'One', 'deep/two words.md': 'Two' });
  return await compiled({ 'one.md': text, 'cat.png': '[a](deep/two%20words.md)' }, choose);
}

/** Has another command keep a file in the record, right before this one gets the lock. */
function otherKeeps(place: WrittenPlace) {
  vi.mocked(takeMachineLock).mockImplementationOnce(async () => {
    await keepIngested(place, new Map([['theirs.md', { bytes: bytes('Theirs'), items: ['X'] }]]));
    return { release: async () => {} };
  });
}

describe('two commands that write one record', () => {
  it.each<[string, (made: ReturnType<typeof opened>) => Promise<unknown>]>([
    ['a compile', ({ compiled }) => compiled({ 'one.md': 'One' })],
    [
      'a compile to one file',
      ({ place }) =>
        keepWritten(place, { written: new Map([['one.md', 'One']]), named: names(['one.md']) }),
    ],
    [
      'an ingest',
      ({ place }) =>
        keepIngested(place, new Map([['one.md', { bytes: bytes('One'), items: ['A'] }]])),
    ],
    [
      'an ingest of changes',
      ({ place }) =>
        keepUpdated(place, new Map([['one.md', { bytes: bytes('One'), items: [], before: {} }]])),
    ],
    [
      'an undo',
      ({ place }) =>
        forgetUpdated(place, { files: new Map([['one.md', undefined]]), texts: new Map() }),
    ],
    ['a state', ({ place }) => keepState(place, 'state')],
  ])('keep the entries of each other: %s', async (what, run) => {
    const made = opened();
    writeFiles([
      [path.join(made.folder, 'one.md'), 'One'],
      [path.join(made.folder, 'theirs.md'), 'Theirs'],
    ]);
    if (what === 'an undo') {
      const changed = { bytes: bytes('One'), items: [], before: {} };
      await keepUpdated(made.place, new Map([['one.md', changed]]));
    }
    otherKeeps(made.place);
    await run(made);
    expect([...(await readWritten(made.place)).keys()]).toContain('theirs.md');
  });

  it('never removes a file that another compile wrote while the question showed', async () => {
    const { place, compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const settled = await compiled({ 'one.md': 'One' }, async () => {
      await keepWritten(place, { written: new Map([['two.md', 'Two']]), named: names(['two.md']) });
      return true;
    });
    expect(settled).toMatchObject({ removed: [], changed: [], failed: [] });
    expect(there('two.md')).toBe(true);
    expect([...(await readWritten(place)).keys()]).toEqual(['one.md', 'two.md']);
  });
});

describe('the plain links of the pages to a file left', () => {
  it('come with the question, and with the removal', async () => {
    const source = '[the second](./deep/two%20words.md#part)';
    const link = { page: 'one.md', file: 'deep/two words.md', source };
    const choose = vi.fn<Choose>(YES);
    const { broken } = await linked(`See ${source}.`, choose);
    expect(choose).toHaveBeenCalledWith(['deep/two words.md'], [link]);
    expect(broken).toEqual([link]);
    expect((await linked(`See ${source}.`, NO)).broken).toEqual([]);
  });

  it.each([
    ['an image', 'See ![a](deep/two%20words.md).', '![a](deep/two%20words.md)'],
    ['an image in a link', '[![a](deep/two%20words.md)](one.md)', '![a](deep/two%20words.md)'],
    [
      'the definition of a link and an image',
      'See [it][two] and ![it][two].\n\n[two]: deep/two%20words.md',
      '[two]: deep/two%20words.md',
    ],
    [
      'an HTML tag in a line',
      'See <a class="x" href="deep/two%20words.md">it</a>.',
      '<a class="x" href="deep/two%20words.md">',
    ],
    [
      'a tag in a block of HTML',
      "<p>\n<img alt='>' src='deep/two%20words.md'>\n</p>",
      "<img alt='>' src='deep/two%20words.md'>",
    ],
    ['a bare value of a tag', '<img src=deep/two%20words.md>', '<img src=deep/two%20words.md>'],
    [
      'a bare value of a tag in a line',
      'See <a href=deep/two%20words.md>it</a>.',
      '<a href=deep/two%20words.md>',
    ],
  ])('are %s too, as the page has it', async (_, text, source) => {
    const { broken } = await linked(`# A page\n\n${text}\n`);
    expect(broken).toEqual([{ page: 'one.md', file: 'deep/two words.md', source }]);
  });

  it('are none that go elsewhere', async () => {
    for (const address of ['https://a.b/deep/two%20words.md', '#two', '/deep/two.md', '100%.md']) {
      expect((await linked(`See [it](${address}).`)).broken).toEqual([]);
    }
  });

  it('are none in code, and none in a tag that a backslash makes text', async () => {
    for (const source of ['`<a href="deep/two%20words.md">`', '\\<a href="deep/two%20words.md">']) {
      expect((await linked(`See ${source}.`)).broken).toEqual([]);
    }
  });
});

describe('a compile to files', () => {
  it('reads the bytes of a file as its text', async () => {
    const { place, compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const written = new Map([['one.md', bytes('[two](two.md)')]]);
    const { broken } = await settleLeft(place, { written, ...allTaken(['one.md']) }, YES);
    expect(broken).toEqual([{ page: 'one.md', file: 'two.md', source: '[two](two.md)' }]);
  });

  it('removes nothing in a dry run, and says what would go', async () => {
    const { compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    const { removed } = await compiled({ 'one.md': 'One' }, YES, { dryRun: true });
    expect([removed, there('two.md')]).toEqual([['two.md'], true]);
  });

  it('asks of one file and of several', () => {
    expect(leftQuestion(['a.md'])).toBe('No page writes this file any more. Remove it?');
    expect(leftQuestion(['a.md', 'b.md'])).toBe(
      'No page writes these 2 files any more. Remove them?',
    );
  });

  it('takes no name from an item with no field, or with an empty one', async () => {
    const { project, documents } = await fixtureModel();
    const [page, heading, aside] = flatten(project.binder).filter(({ type }) => type === 'Text');
    page!.metadata!.custom = { targetfile: 'a.md' };
    heading!.metadata!.custom = { targetfile: '' };
    delete aside!.metadata;
    const { files, items } = await namedFiles(project, documents.promises);
    expect(files).toEqual(new Set(['a.md']));
    expect([...items]).toEqual(flatten(project.binder).map(({ id }) => id));
  });
});

/** Two files that an ingest took in, each of which made an item. */
const TAKEN = new Map([
  ['one.md', { bytes: bytes('One'), items: ['A'] }],
  ['two.md', { bytes: bytes('Two'), items: ['B'] }],
]);

describe('the files that an ingest took in', () => {
  it('are offered with the bytes that they came in with', async () => {
    const { folder, place, compiled } = opened();
    writeFiles([
      [path.join(folder, 'one.md'), 'One'],
      [path.join(folder, 'two.md'), 'Two'],
    ]);
    await keepIngested(place, TAKEN);
    const { removed } = await compiled({ 'one.md': 'One' }, YES, { items: ['B'] });
    expect(removed).toEqual(['two.md']);
  });

  it('stay where the project holds no item of theirs, as after an undo', async () => {
    const { folder, place, compiled, there } = opened();
    writeFiles([...TAKEN].map(([file, { bytes: held }]) => [path.join(folder, file), held]));
    await keepIngested(place, TAKEN);
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'new.md': 'New' }, choose, { items: ['N'] });
    expect(choose).not.toHaveBeenCalled();
    expect([there('one.md'), there('two.md')]).toEqual([true, true]);
    expect(await oldFiles(place, async () => names(['new.md']))).toEqual([]);
    // A redo brings the items back, and then a page can move.
    await compiled({ 'new.md': 'New' }, NO, { items: ['A', 'B'] });
    expect(await oldFiles(place, async () => names([], ['A', 'B']))).toEqual(['one.md', 'two.md']);
    // The files come in again once the project loses the items.
    expect(await oldFiles(place, async () => names([], ['B']))).toEqual(['two.md']);
  });

  it('go by the project once a compile wrote them', async () => {
    const { place, compiled } = opened();
    await keepIngested(place, TAKEN);
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    expect((await compiled({ 'one.md': 'One' }, YES)).removed).toEqual(['two.md']);
  });

  it('keep what the record has where they made no item', async () => {
    const { folder, place, compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    writeFiles([[path.join(folder, 'two.md'), 'Two, mine']]);
    await keepIngested(place, new Map([['two.md', { bytes: bytes('Two, mine'), items: [] }]]));
    const settled = await compiled({ 'one.md': 'One' }, YES);
    expect(settled).toMatchObject({ removed: [], changed: ['two.md'] });
  });

  it('are in the list of the files of pages, with the items of each, and with what a compile wrote', async () => {
    const { folder, place, compiled } = opened();
    expect(await writtenPages(place, disk)).toEqual(new Map());
    await compiled({ 'three.md': 'Three', 'art/a.png': 'Picture' }, NO, { named: ['three.md'] });
    await keepIngested(place, TAKEN);
    const real = fs.realpathSync(folder);
    // The one file of a compile to one file is no page.
    writeFiles([[path.join(folder, 'Book.md'), 'All']]);
    const one = { written: new Map([['Book.md', 'All']]), named: names(['Book.md']) };
    await keepWritten(place, one, true);
    // No item names the picture, so nothing says which page it is from.
    expect(await writtenPages(place, disk)).toEqual(
      new Map([
        [path.join(real, 'three.md'), []],
        [path.join(real, 'one.md'), ['A']],
        [path.join(real, 'two.md'), ['B']],
      ]),
    );
  });

  it('are by the items that the ingest made, and no others', async () => {
    const { project, documents } = await fixtureModel();
    const [page, heading, aside] = flatten(project.binder).filter(({ type }) => type === 'Text');
    page!.metadata!.custom = { targetfile: 'a.md' };
    heading!.metadata!.custom = { targetfile: 'b.md' };
    aside!.metadata!.custom = { targetfile: 'b.md' };
    const made = await madeItems(new Set([page!.id]), project, documents.promises);
    expect(made).toEqual(new Map([['b.md', [heading!.id, aside!.id]]]));
  });
});

/** A project whose item `INTRO` has text and `UNTITLED` has none, with a file that changes both. */
async function updated() {
  const made = opened();
  const { place, compiled } = made;
  /** Writes the text of the page, with the changes of the file or without them. */
  const saved = (text: string) =>
    writeFiles([
      [path.join(place.scriv, 'Files/Data/INTRO/content.rtf'), `{\\rtf1\\ansi ${text}}`],
    ]);
  saved('was');
  await compiled({ 'one.md': 'One' });
  writeFiles([[path.join(place.folder, 'one.md'), 'Mine']]);
  const held = await heldBefore(await openProject(place.scriv), [
    { file: 'one.md', items: ['INTRO', 'UNTITLED'] },
  ]);
  const taken = new Map([['one.md', { bytes: bytes('Mine'), ...held.get('one.md')! }]]);
  return { ...made, taken, saved };
}

describe('the files whose changes came into pages', () => {
  it('are left to remove while the project holds the changes, and not once it is as before', async () => {
    const { place, compiled, taken, saved } = await updated();
    saved('now');
    await keepUpdated(place, taken);
    const items = ['INTRO'];
    expect((await compiled({ 'two.md': 'Two' }, NO, { items })).stay).toEqual(['one.md']);
    saved('was');
    expect((await compiled({ 'two.md': 'Two' }, NO, { items })).stay).toEqual([]);
  });

  it('never go where the record names no item that holds the changes', async () => {
    const { place, compiled, taken, saved } = await updated();
    saved('now');
    await keepUpdated(place, taken);
    const record = await readWritten(place);
    const { hash, changes } = record.get('one.md')!;
    await writeWritten(place, new Map([['one.md', { hash, changes }]]));
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'two.md': 'Two' }, choose, { items: ['INTRO'] });
    expect(choose).not.toHaveBeenCalled();
  });

  it('give the record back what it had, but not over what a compile wrote since', async () => {
    const { place, compiled, taken, saved } = await updated();
    const was = await readWritten(place);
    saved('now');
    const more = { bytes: bytes('New'), items: [], before: {} };
    writeFiles([[path.join(place.folder, 'new.md'), 'New']]);
    const earlier = await keepUpdated(place, new Map([...taken, ['new.md', more]]));
    expect([...earlier.files.keys()]).toEqual(['one.md', 'new.md']);
    await forgetUpdated(place, earlier);
    expect(await readWritten(place)).toEqual(was);
    await keepUpdated(place, taken);
    await compiled({ 'one.md': 'One, later' });
    const now = await readWritten(place);
    await forgetUpdated(place, earlier);
    expect(await readWritten(place)).toEqual(now);
  });

  it('write no record that has nothing to give back, and keep the folder that it took last', async () => {
    const { place, top, compiled, taken, saved } = await updated();
    saved('now');
    const earlier = await keepUpdated(place, taken);
    const site = path.join(top, 'a-site');
    await keepWritten({ ...place, folder: site }, { written: new Map(), named: names([]) });
    await forgetUpdated(place, earlier);
    expect(await lastWrittenFolder(place)).toBe(site);
    await compiled({ 'one.md': 'One, later' });
    const rename = vi.spyOn(disk, 'rename');
    await forgetUpdated(place, earlier);
    expect(rename).not.toHaveBeenCalled();
    rename.mockRestore();
  });

  it('are none that changed since the ingest read them, or that a compile wrote so', async () => {
    const { place, folder, compiled, taken } = await updated();
    writeFiles([[path.join(folder, 'one.md'), 'Mine, later']]);
    expect((await keepUpdated(place, taken)).files.size).toBe(0);
    await compiled({ 'one.md': 'Mine' });
    expect((await keepUpdated(place, taken)).files.size).toBe(0);
  });
});

describe('the files that item ingest takes in', () => {
  it('are in the record with what changed in the project, but for one that left a change out', async () => {
    const { place } = opened();
    const files = ['one.md', 'two.md'];
    writeFiles(files.map((file) => [path.join(place.folder, file), file]));
    const changes = [
      { file: 'one.md', items: ['UNTITLED'], isWhole: true },
      { file: 'two.md', items: ['INTRO'], isWhole: false },
    ];
    const cameIn = await takenIn(place, files, changes, new Map([['one.md', 'blocks']]));
    const text = path.join(place.scriv, 'Files/Data/UNTITLED/content.rtf');
    writeFiles([[text, '{\\rtf1\\ansi changed}']]);
    await keepCameIn(place, cameIn);
    const record = await readWritten(place);
    expect([...record.keys()]).toEqual(['one.md']);
    expect(await readTexts(place)).toEqual(
      new Map([['one.md', { text: 'blocks', at: expect.any(Number) }]]),
    );
    const { brought, words } = record.get('one.md')!.changes!['UNTITLED/text']!;
    expect([Object.values(brought), Object.values(words)]).toEqual([[0], [0]]);
  });
});

describe('lastWrittenFolder', () => {
  it('is the folder of an ingest only while the project has none', async () => {
    const { top, place, folder, compiled } = opened();
    const notes = { ...place, folder: path.join(top, 'notes') };
    const more = { ...place, folder: path.join(top, 'more') };
    writeFiles([
      [path.join(notes.folder, 'one.md'), 'One'],
      [path.join(more.folder, 'two.md'), 'Two'],
    ]);
    const cameIn = new Map([['one.md', { bytes: bytes('One'), items: ['ONE'] }]]);
    await keepIngested(notes, cameIn);
    expect(await lastWrittenFolder(place)).toBe(notes.folder);
    await compiled({ 'one.md': 'One' });
    await keepIngested(more, cameIn);
    await keepState(more, 'a state');
    expect(await lastWrittenFolder(place)).toBe(folder);
    // The folder that the compile wrote to is gone, so the next ingest names its own.
    fs.rmSync(folder, { recursive: true });
    await keepIngested(more, cameIn);
    expect(await lastWrittenFolder(place)).toBe(more.folder);
  });

  it('is no folder of an ingest where the .grimspec keeps one', async () => {
    const { top, place } = opened();
    await writeCompiledFolder(disk, place.scriv, '../docs');
    const notes = { ...place, folder: path.join(top, 'notes') };
    await keepIngested(notes, new Map([['one.md', { bytes: bytes('One'), items: ['ONE'] }]]));
    expect(await lastWrittenFolder(place)).toBeUndefined();
  });

  it('is the folder of files that the record took last, and no project that a node made', async () => {
    const { top, place, compiled } = opened();
    expect(await lastWrittenFolder(place)).toBeUndefined();
    await compiled({ 'one.md': 'One' });
    const site = path.join(top, 'a-site');
    await keepWritten({ ...place, folder: site }, { written: new Map(), named: names([]) });
    expect(await lastWrittenFolder(place)).toBe(site);
    const made = path.join(top, 'Made.scriv');
    await keepWritten({ ...place, folder: made }, { written: new Map(), named: names([]) });
    expect(await lastWrittenFolder(place)).toBe(site);
  });
});

describe('oldFiles', () => {
  it('names each file that a compile left, until a page names it or it is gone', async () => {
    const { folder, place, compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two', 'three.md': 'Three' });
    expect(await oldFiles(place, async () => names(['one.md']))).toEqual([]);
    await compiled({ 'one.md': 'One' });
    fs.writeFileSync(path.join(folder, 'three.md'), 'My own words');
    expect(await oldFiles(place, async () => names(['one.md']))).toEqual(['three.md', 'two.md']);
    expect(await oldFiles(place, async () => names(['one.md', 'two.md']))).toEqual(['three.md']);
    fs.rmSync(path.join(folder, 'three.md'));
    expect(await oldFiles(place, async () => names(['one.md']))).toEqual(['two.md']);
  });

  it('is none for a file that comes in again', async () => {
    const { place, compiled } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    await compiled({ 'one.md': 'One' });
    await keepIngested(place, TAKEN);
    expect(await oldFiles(place, async () => names([], ['A', 'B']))).toEqual([]);
  });
});

describe('a file that no item named', () => {
  it('stays after a compile of a part, also with no record of the other pages', async () => {
    const { folder, compiled, there } = opened();
    writeFiles([[path.join(folder, 'two.md'), '![cat](cat.png)']]);
    const named = ['one.md', 'two.md'];
    await compiled({ 'one.md': '![cat](cat.png)', 'cat.png': 'cat' }, NO, { named });
    const choose = vi.fn<Choose>(YES);
    await compiled({ 'one.md': 'One' }, choose, { named });
    expect(choose).not.toHaveBeenCalled();
    expect(there('cat.png')).toBe(true);
  });

  it('goes where the page that is not compiled has no file', async () => {
    const { compiled } = opened();
    const named = ['one.md', 'unwritten.md'];
    await compiled({ 'one.md': '![cat](cat.png)', 'cat.png': 'cat' }, NO, { named });
    expect((await compiled({ 'one.md': 'One' }, YES, { named })).removed).toEqual(['cat.png']);
  });

  it('stays after a compile of a part whose script gives the pages its own names', async () => {
    for (const ending of ['html', 'mdx']) {
      const { compiled } = opened();
      const named = ['one.md', 'two.md'];
      const [one, two] = [`out-one.${ending}`, `out-two.${ending}`];
      await compiled({ [one]: 'One', [two]: 'Two' }, NO, { named, compiled: named });
      const choose = vi.fn<Choose>(YES);
      await compiled({ [one]: 'One' }, choose, { named, compiled: ['one.md'] });
      // A compile with the names of the items does not say that the script's pages are done.
      await compiled({ 'one.md': 'One' }, choose, { named });
      expect(choose).not.toHaveBeenCalled();
      const { removed } = await compiled({ [one]: 'One' }, YES, { named, compiled: named });
      expect(removed).toEqual([two]);
    }
  });
});

describe('a file that changes while the question shows', () => {
  it('stops nothing where one that was gone comes back', async () => {
    const { folder, compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two', 'three.md': 'Three' });
    fs.rmSync(path.join(folder, 'three.md'));
    const { removed } = await compiled({ 'one.md': 'One' }, async () => {
      writeFiles([[path.join(folder, 'three.md'), 'Three']]);
      return true;
    });
    expect(removed).toEqual(['two.md']);
    expect(there('three.md')).toBe(true);
  });
});

describe('a file that someone edited while the nodes ran', () => {
  it('is a changed file, so no later compile removes it', async () => {
    const { folder, compiled, there } = opened();
    await compiled({ 'one.md': 'One', 'two.md': 'Two' });
    await compiled({ 'one.md': 'One', 'two.md': 'Mine' }, NO, {
      known: new Map([['two.md', { bytes: bytes('Two') }]]),
    });
    const choose = vi.fn<Choose>(YES);
    expect(await compiled({ 'one.md': 'One' }, choose)).toMatchObject({
      stay: [],
      changed: ['two.md'],
    });
    expect(choose).not.toHaveBeenCalled();
    expect(there('two.md')).toBe(true);
    expect(fs.readFileSync(path.join(folder, 'two.md'), 'utf8')).toBe('Mine');
  });
});

/**
 * Two projects that one `.grimspec` holds, or with `tracked`, that it tracks beside it, the other one in
 * a folder of its own.
 */
function twoProjects({ tracked = false } = {}) {
  const top = newFolder();
  const grimspec = path.join(top, 'Book.grimspec');
  fs.mkdirSync(grimspec);
  const folder = path.join(top, 'docs');
  const mine = writeProject(path.join(tracked ? top : grimspec, 'Mine.scriv'));
  const other = writeProject(
    path.join(tracked ? path.join(top, 'guide') : grimspec, 'Other.scriv'),
  );
  if (tracked) {
    const scriv = ['../Mine.scriv', '../guide/Other.scriv'].map((relative) => ({ relative }));
    writeFiles([[path.join(grimspec, SCRIV_LIST), JSON.stringify({ scriv })]]);
  }
  /** Compiles these files from a project, and settles what is left. */
  async function compiled(
    scriv: string,
    files: string[],
    { choose = YES, at = folder }: { choose?: Choose; at?: string } = {},
  ) {
    writeFiles(files.map((file) => [path.join(at, file), file]));
    const place = await writtenPlace({ scriv, grimspec }, at, disk);
    const written = new Map(files.map((file) => [file, file]));
    return await settleLeft(place, { written, ...allTaken(files) }, choose);
  }
  return { top, grimspec, folder, mine, other, compiled };
}

/** Has an item of a project name a file. */
async function naming(scriv: string, file: string) {
  const project = await openProject(scriv);
  const page = flatten(project.binder).find(({ type }) => type === 'Text')!;
  setCustomField(project, page, TARGET_FILE_FIELD, file);
  await saveProject(project);
}

describe('two projects of one .grimspec', () => {
  it('never offer a file that the other wrote, until neither does', async () => {
    for (const tracked of [false, true]) {
      const { mine, other, compiled } = twoProjects({ tracked });
      await compiled(mine, ['a.md', 'both.md']);
      const choose = vi.fn<Choose>(YES);
      await compiled(other, ['b.md', 'both.md'], { choose });
      await compiled(mine, ['a.md'], { choose });
      expect(choose).not.toHaveBeenCalled();
      expect((await compiled(other, ['b.md'])).removed).toEqual(['both.md']);
    }
  });

  it('never offer a file that an item of the other names, from its folder or from the same one', async () => {
    const { top, mine, other, compiled } = twoProjects({ tracked: true });
    await naming(other, 'README.md');
    const choose = vi.fn<Choose>(YES);
    for (const file of ['guide/README.md', 'README.md']) {
      await compiled(mine, ['a.md', file], { at: top });
      await compiled(mine, ['a.md'], { at: top, choose });
    }
    expect(choose).not.toHaveBeenCalled();
  });

  it('never offer a file that the other names from the folder that the .grimspec keeps', async () => {
    const { top, grimspec, mine, other, compiled } = twoProjects();
    await naming(other, 'page.md');
    await writeCompiledFolder(disk, mine, '../site');
    await compiled(mine, ['a.md', 'site/page.md'], { at: top });
    const choose = vi.fn<Choose>(YES);
    await compiled(mine, ['a.md'], { at: top, choose });
    expect(choose).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(grimspec, WRITTEN_FILES))).toBe(true);
  });

  it('offer nothing where the other can not be read, and count one that is not there by its record', async () => {
    const { mine, other, compiled } = twoProjects({ tracked: true });
    await compiled(mine, ['a.md', 'old.md']);
    const [scrivx] = fs.readdirSync(other).filter((file) => file.endsWith('.scrivx'));
    const held = fs.readFileSync(path.join(other, scrivx!));
    fs.writeFileSync(path.join(other, scrivx!), '<broken');
    const choose = vi.fn<Choose>(YES);
    await compiled(mine, ['a.md'], { choose });
    expect(choose).not.toHaveBeenCalled();
    fs.writeFileSync(path.join(other, scrivx!), held);
    fs.renameSync(other, `${other}-away`);
    expect((await compiled(mine, ['a.md'])).removed).toEqual(['old.md']);
  });
});

describe('a compile that failed after its write', () => {
  it('knows its pages and images, and no file that is not as it wrote it', async () => {
    const { folder, place } = opened();
    writeFiles(
      ['one.md', 'cat.png', 'mine.md'].map((file) => [path.join(folder, file), file] as const),
    );
    const written = new Map<string, string | Uint8Array>([
      ['one.md', 'one.md'],
      ['cat.png', bytes('cat.png')],
      ['mine.md', 'Not mine'],
      ['gone.md', 'Gone'],
    ]);
    await keepWritten(place, { written, named: names(['one.md', 'mine.md']) });
    const look = await changedLook(
      place,
      new Set(),
      [...written.keys()].map((file) => path.join(folder, file)),
    );
    const isChanged = (file: string, content: string | Uint8Array) =>
      look(path.join(folder, file), content);
    expect(await isChanged('one.md', 'New')).toBe(false);
    expect(await isChanged('cat.png', bytes('New'))).toBe(false);
    expect(await isChanged('mine.md', 'New')).toBe(true);
    expect(await isChanged('gone.md', 'New')).toBe(false);
  });
});

/** A project whose compile wrote `one.md` and `two.md`, and a change of the project. */
async function wroteAll() {
  const { place, folder, compiled } = opened();
  const pages = { 'one.md': 'One', 'two.md': 'Two' };
  async function change(title: string) {
    const project = await openProject(place.scriv);
    flatten(project.binder)[0]!.title = title;
    await saveProject(project);
  }
  return { place, folder, compiled, pages, change };
}

/** The files of `wroteAll`, written and committed with their project, and a commit of each file as it is. */
async function committedAll() {
  const wrote = await wroteAll();
  const top = path.dirname(wrote.folder);
  await initRepo(top);
  await wrote.compiled(wrote.pages);
  const files = [
    'docs/one.md',
    'docs/two.md',
    ...['Fixture.scrivx', 'Files/Data/docs.checksum', 'Settings/compile.xml'].map((file) =>
      path.join('Book.grimspec/Book.scriv', file),
    ),
  ].filter((file) => fs.existsSync(path.join(top, file)));
  async function commitAll() {
    await stage(top, ...files);
    await commitFiles(top, {}, 'All of it');
  }
  await commitAll();
  const edit = (file: string, text: string) => writeFiles([[path.join(wrote.folder, file), text]]);
  const changed = () => changedPages(wrote.place, ['one.md', 'two.md']);
  return { ...wrote, top, commitAll, edit, changed };
}

/** The last commit of the repository, by its ID. */
const headOf = async (top: string) => commitOf((await openRepository(top))!, 'HEAD');

/** Writes git's log of HEAD: each move from one commit to another, with what git says of it. */
const logMoves = (top: string, moves: readonly (readonly [string, string, string])[]) =>
  writeFiles([
    [
      path.join(top, '.git/logs/HEAD'),
      moves
        .map(
          ([from, to, said]) => `${from} ${to} Ada <ada@example.com> 1767000000 +0000\t${said}\n`,
        )
        .join(''),
    ],
  ]);

/** The commit that git's log gives before the first one. */
const NO_COMMIT = '0'.repeat(40);

describe('whether the files of a project still have to be written', () => {
  it('is not known before the first write, and follows each change of the project after it', async () => {
    const { place, compiled, pages, change } = await wroteAll();
    expect(await isWritten(place)).toBeUndefined();
    await compiled(pages);
    expect(await isWritten(place)).toBe(true);
    await change('New');
    expect(await isWritten(place)).toBe(false);
    await compiled(pages);
    expect(await isWritten(place)).toBe(true);
  });

  it('is so after a write that left a page out, or a page that changed right after it', async () => {
    const { place, compiled, pages, change } = await wroteAll();
    await compiled(pages);
    await change('New');
    await compiled({ 'one.md': 'One' }, NO, { named: ['two.md'] });
    expect(await isWritten(place)).toBe(false);
    await compiled(pages, NO, { known: new Map([['one.md', { bytes: bytes('Before') }]]) });
    expect(await isWritten(place)).toBe(false);
  });

  it('goes by the project as the compile read it, where it is given', async () => {
    const { place, pages, compiled, change } = await wroteAll();
    const state = await projectState(place);
    await change('Typed meanwhile');
    await compiled(pages, NO, { state });
    expect(await isWritten(place)).toBe(false);
  });

  it('is not so after files came in, where they held all that the project has', async () => {
    const { place, change } = await wroteAll();
    writeFiles([[path.join(place.folder, 'one.md'), 'One']]);
    await keepIngested(place, new Map([['one.md', { bytes: bytes('One'), items: ['A'] }]]));
    await keepIfWhole(place, undefined, names(['one.md', 'never-written.md']), ['one.md']);
    expect(await isWritten(place)).toBeUndefined();
    await change('Edited, and in no file');
    await keepIfWhole(place, undefined, names(['one.md']), []);
    expect(await isWritten(place)).toBeUndefined();
    await keepIfWhole(place, undefined, names(['one.md']), ['one.md']);
    expect(await isWritten(place)).toBe(true);
    await change('New');
    await keepIfWhole(place, false, names(['one.md']), ['one.md']);
    expect(await isWritten(place)).toBe(false);
    await keepIfWhole(place, true, names(['one.md']), []);
    expect(await isWritten(place)).toBe(true);
  });

  it('is of the folder alone, so a folder that lacks a page still waits for it', async () => {
    const { place, compiled, pages } = await wroteAll();
    await compiled(pages);
    const site = { ...place, folder: path.join(path.dirname(place.folder), 'site') };
    writeFiles([[path.join(site.folder, 'one.md'), 'One']]);
    const part = { written: new Map([['one.md', 'One']]), ...allTaken(Object.keys(pages)) };
    await settleLeft(site, { ...part, kept: ['two.md'] }, NO);
    expect(await isWritten(site)).toBe(false);
    expect(await isWritten(place)).toBe(true);
  });

  it('is so once a file of a page is gone from the folder, until a compile writes it again', async () => {
    const { place, folder, compiled, pages } = await wroteAll();
    await compiled(pages);
    fs.rmSync(path.join(folder, 'two.md'));
    expect(await isWritten(place)).toBe(false);
    await compiled(pages);
    expect(await isWritten(place)).toBe(true);
    await compiled({ 'one.md': 'One' });
    fs.rmSync(path.join(folder, 'two.md'));
    expect(await isWritten(place)).toBe(true);
  });

  it('is so after a write in part, also where the project is as it was before again', async () => {
    const { place, compiled, pages } = await wroteAll();
    const scrivx = path.join(place.scriv, 'Fixture.scrivx');
    const was = fs.readFileSync(scrivx);
    await compiled(pages);
    fs.appendFileSync(scrivx, '\n');
    await keepWritten(place, { written: new Map([['one.md', 'One']]), named: names(['one.md']) });
    fs.writeFileSync(scrivx, was);
    expect(await isWritten(place)).toBe(false);
  });

  it('stays as it was after a write in part of the same project', async () => {
    const { place, compiled, pages } = await wroteAll();
    await compiled(pages);
    await compiled({ 'one.md': 'One' }, NO, { named: Object.keys(pages) });
    expect(await isWritten(place)).toBe(true);
  });

  it('counts only the pages that the compile of the project takes', async () => {
    const { place, folder, change } = await wroteAll();
    const files = ['intro.md', 'part/other.md'];
    writeFiles(files.map((file) => [path.join(folder, file), 'Text']));
    async function wrote(file: string, graph?: CompileGraph) {
      const model = await readModel(place.scriv);
      const named = await namedFiles(model.project, model.documents.promises);
      const taken = await takenFiles(model, graph);
      await settleLeft(place, { written: new Map([[file, 'Text']]), named, taken }, NO);
      return await isWritten(place);
    }
    async function set(id: string, more: Partial<ItemMetadata>) {
      const project = await openProject(place.scriv);
      const item = flatten(project.binder).find((each) => each.id === id)!;
      item.metadata = { ...item.metadata!, ...more };
      await saveProject(project);
    }
    await set('UNTITLED', { custom: { targetfile: 'part/other.md' } });
    expect(await wrote('intro.md')).toBe(false);
    await set('UNTITLED', { includeInCompile: false });
    expect(await wrote('intro.md')).toBe(true);
    await set('UNTITLED', { includeInCompile: true });
    const graph = fixtureGraph();
    expect(await wrote('intro.md', graph)).toBe(false);
    await change('New');
    graph.nodes['assemble-binder'].nodes['compile-group'].settings = {
      group: { kind: 'container', id: 'PART' },
    };
    expect(await wrote('intro.md', graph)).toBe(true);
    await change('Newer');
    graph.nodes['assemble-binder'].nodes['compile-group'].settings = {
      group: { kind: 'selection', ids: [] },
    };
    expect(await wrote('intro.md', graph)).toBe(false);
    graph.nodes['assemble-binder'].nodes['compile-group'].settings = {
      group: { kind: 'container', id: 'GONE' },
    };
    expect(await wrote('intro.md', graph)).toBe(false);
  });

  it('counts the pages of the front matter, which the compile takes too', async () => {
    const model = await fixtureModel();
    const [draft] = model.project.binder;
    const intro = flatten(model.project.binder).find(({ id }) => id === 'INTRO')!;
    const metadata = { ...intro.metadata!, custom: { targetfile: 'cover.md' } };
    model.project.binder.push({
      ...draft!,
      id: 'FRONT',
      type: 'Folder',
      children: [{ ...intro, id: 'COVER', metadata }],
    });
    model.assignment.frontMatter = 'FRONT';
    expect([...(await takenFiles(model, undefined))].toSorted()).toEqual(['cover.md', 'intro.md']);
  });

  it('names each page that something else changed since, and none that the record does not know', async () => {
    const { place, folder, compiled, pages } = await wroteAll();
    await compiled(pages);
    writeFiles([
      [path.join(folder, 'one.md'), 'Mine'],
      [path.join(folder, 'other.md'), 'Mine'],
    ]);
    const all = ['one.md', 'two.md', 'other.md', 'gone.md'];
    expect(await changedPages(place, all)).toEqual(['one.md']);
    fs.rmSync(path.join(folder, 'one.md'));
    expect(await changedPages(place, all)).toEqual([]);
  });

  it('are none that came with a project that git has committed too, as after a pull', async () => {
    const { change, commitAll, edit, changed } = await committedAll();
    await change('Theirs');
    edit('one.md', 'Theirs');
    await commitAll();
    edit('two.md', 'Mine');
    expect(await changed()).toEqual(['two.md']);
    await change('Mine, after the pull');
    expect(await changed()).toEqual(['two.md']);
  });

  it('are those that a person changed and committed, also once the project changes after it', async () => {
    const { top, change, changed } = await committedAll();
    await commitFiles(top, { 'docs/one.md': 'Mine' }, 'By hand');
    expect(await changed()).toEqual(['one.md']);
    await change('Typed since');
    expect(await changed()).toEqual(['one.md']);
  });

  it('are those that a person committed with a change of the project too', async () => {
    const { top, change, commitAll, edit, changed } = await committedAll();
    const wrote = await headOf(top);
    await change('Mine');
    edit('one.md', 'Mine');
    await commitAll();
    const mine = await headOf(top);
    logMoves(top, [[wrote, mine, 'commit: Both']]);
    expect(await changed()).toEqual(['one.md']);
    await change('Mine again');
    await commitAll();
    logMoves(top, [
      [wrote, mine, 'pull --rebase (pick): Both'],
      [mine, await headOf(top), 'commit: Only the project'],
    ]);
    expect(await changed()).toEqual(['one.md']);
  });

  it('are those that a person committed with the project on a branch, once a merge or a checkout brings it', async () => {
    const { top, change, commitAll, edit, changed } = await committedAll();
    const wrote = await headOf(top);
    const moves: [string, string, string][] = [
      [wrote, wrote, 'checkout: moving from main to mine'],
    ];
    let from = wrote;
    for (const text of ['Mine', 'Mine again']) {
      await change(text);
      edit('one.md', text);
      await commitAll();
      const to = await headOf(top);
      moves.push([from, to, `commit: ${text}`]);
      from = to;
    }
    moves.push([from, wrote, 'checkout: moving from mine to main']);
    logMoves(top, [...moves, [wrote, from, 'merge mine: Fast-forward']]);
    expect(await changed()).toEqual(['one.md']);
    logMoves(top, [...moves, [wrote, from, 'checkout: moving from main to mine']]);
    expect(await changed()).toEqual(['one.md']);
  });

  it('are none that a checkout brought back with the project, as an earlier compile wrote them', async () => {
    const { top, change, commitAll, edit, compiled, pages, changed } = await committedAll();
    const first = await headOf(top);
    await change('Next');
    await compiled({ ...pages, 'one.md': 'Next' });
    await commitAll();
    const next = await headOf(top);
    await change('First again');
    edit('one.md', pages['one.md']);
    await commitAll();
    logMoves(top, [
      [NO_COMMIT, first, 'commit (initial): All of it'],
      [first, next, 'commit: All of it'],
      [next, await headOf(top), 'checkout: moving from next to main'],
    ]);
    expect(await changed()).toEqual([]);
  });

  it('are none that a pull brought with its project, also once the person commits after it', async () => {
    const { top, change, commitAll, edit, changed } = await committedAll();
    const wrote = await headOf(top);
    await change('Theirs');
    edit('one.md', 'Theirs');
    await commitAll();
    const theirs = await headOf(top);
    logMoves(top, [[wrote, theirs, 'pull: Fast-forward']]);
    expect(await changed()).toEqual([]);
    await change('Mine');
    await commitAll();
    logMoves(top, [
      [wrote, theirs, 'pull: Fast-forward'],
      [theirs, await headOf(top), 'commit: Mine'],
    ]);
    expect(await changed()).toEqual([]);
  });

  it('are none that a pull brought with the first compile graph of the project', async () => {
    const { top, place, changed } = await committedAll();
    const wrote = await headOf(top);
    const graph = path.relative(top, path.join(place.keeper, COMPILE_GRAPH_FILE));
    await commitFiles(top, { 'docs/one.md': 'Theirs', [graph]: '{}' }, 'Both');
    logMoves(top, [[wrote, await headOf(top), 'pull: Fast-forward']]);
    expect(await changed()).toEqual([]);
  });

  it('are those that a pull brought with no change of the project, once the person changes it', async () => {
    const { top, change, commitAll, edit, changed } = await committedAll();
    const wrote = await headOf(top);
    edit('one.md', 'Theirs');
    await commitAll();
    const theirs = await headOf(top);
    await change('Mine');
    await commitAll();
    logMoves(top, [
      [wrote, theirs, 'pull: Fast-forward'],
      [theirs, await headOf(top), 'commit: Mine'],
    ]);
    expect(await changed()).toEqual(['one.md']);
  });

  it('are those that a person committed with a project that no commit had as they were written', async () => {
    const { top, compiled, pages, change, changed } = await committedAll();
    await change('In no commit');
    await compiled(pages);
    await commitFiles(top, { 'docs/one.md': 'Mine' }, 'By hand');
    expect(await changed()).toEqual(['one.md']);
  });

  it('are those that a person committed, where no commit has the graph that the project compiles by', async () => {
    const { top, place, compiled, pages, change, changed } = await committedAll();
    writeFiles([[path.join(place.keeper, COMPILE_GRAPH_FILE), '{}']]);
    await compiled(pages);
    await commitFiles(top, { 'docs/one.md': 'Mine' }, 'By hand');
    await change('Typed since');
    expect(await changed()).toEqual(['one.md']);
  });

  it('are those that changed where git can not be read', async () => {
    const { top, change, commitAll, edit, changed } = await committedAll();
    await change('Theirs');
    edit('one.md', 'Theirs');
    await commitAll();
    expect(await changed()).toEqual([]);
    const index = path.join(top, '.git/index');
    const held = fs.readFileSync(index);
    // The version of the index, in the fourth byte after its name.
    held[7] = 4;
    fs.writeFileSync(index, held);
    expect(await changed()).toEqual(['one.md']);
  });
});

describe('the state of a project', () => {
  it('goes by the graph and the choices at the top of a `.grimspec` beside the project', async () => {
    const { grimspec, other } = twoProjects({ tracked: true });
    const place = await writtenPlace({ scriv: other, grimspec }, grimspec, disk);
    expect(place.keeper).not.toBe(grimspec);
    const states = [await projectState(place)];
    writeFiles([[path.join(grimspec, COMPILE_CHOICES_FILE), '{"documentSuffix":"last"}']]);
    states.push(await projectState(place));
    writeFiles([[path.join(grimspec, COMPILE_GRAPH_FILE), '{}']]);
    states.push(await projectState(place));
    expect(new Set(states).size).toBe(3);
  });

  it('changes with which files the Document suffix ends, and with how lists are written', async () => {
    const { keeper, place } = opened();
    const states = [await projectState(place)];
    for (const kept of ['{"documentSuffix":"last"}', '{"markdown":{"listMark":"-"}}']) {
      fs.writeFileSync(path.join(keeper, COMPILE_CHOICES_FILE), kept);
      states.push(await projectState(place));
    }
    expect(new Set(states).size).toBe(3);
  });

  it('stays with a choice that changes no file, such as the place of the preview', async () => {
    const { keeper, place } = opened();
    const state = await projectState(place);
    fs.writeFileSync(path.join(keeper, COMPILE_CHOICES_FILE), '{"preview":{"to":"last-save"}}');
    expect(await projectState(place)).toBe(state);
  });
});
