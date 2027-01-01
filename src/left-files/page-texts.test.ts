import * as fs from 'node:fs';
import * as path from 'node:path';
import { disk } from '@magicians/filesystem/disk';
import { commitFiles, initRepo } from '@magicians/test-utils/disk-repos';
import { NO_RECORDS, textBytes, textRecord } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { newFolder, outsideRepo, writeFiles, writeProject } from '../../test/disk-project.ts';
import { ingestRecord } from './came-in.ts';
import { keepIngested } from './ingested-files.ts';
import { itemTimes } from './item-times.ts';
import {
  blocksOf,
  endSaving,
  lastTexts,
  markSaving,
  withoutTexts,
  withTexts,
} from './page-texts.ts';
import { keepUpdated } from './updated-files.ts';
import { readTexts, writeWritten } from './written-record.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const PAGE = 'Files/Data/INTRO/content.rtf';

/** A project in a repository, whose record has two pages. */
async function recorded() {
  const top = newFolder();
  await initRepo(top);
  const grimspec = path.join(top, 'Book.grimspec');
  const folder = path.join(top, 'docs');
  fs.mkdirSync(grimspec);
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const place = { fileSystem: disk, scriv, grimspec, keeper: grimspec, folder, isTracked: false };
  const save = (text: string) => writeFiles([[path.join(scriv, PAGE), `{\\rtf1\\ansi ${text}}`]]);
  /** Saves another binder, so that the project has another state. */
  const change = () => writeFiles([[path.join(scriv, 'Files/Data/docs.checksum'), 'other']]);
  /** Commits both sides of the page, as a pull brings them. */
  const commits = (page: string, item: string) =>
    commitFiles(
      top,
      { 'docs/a.md': page, [`Book.grimspec/Book.scriv/${PAGE}`]: item },
      'Both sides',
    );
  save('One.');
  const first = await commits('One.\n', 'one');
  /** Keeps the pages as the record has them after a compile. */
  async function keep(files: Record<string, string>) {
    const held = await readTexts(place);
    const { all, changed } = await withTexts(
      place,
      held,
      await blocksOf(held, Object.entries(files)),
    );
    await writeWritten(place, new Map(), { texts: all });
    return changed;
  }
  await keep({ 'a.md': 'One.\n', 'b.md': 'Two.\n' });
  return { top, place, save, change, commits, keep, first };
}

/** A repository with one commit of a page. */
async function committedAlone(top: string) {
  await initRepo(top);
  await commitFiles(top, { 'a.md': 'One.\n' }, 'The page');
}

/** git's log of HEAD with one move. */
const logged = (top: string, from: string, to: string, said: string) =>
  writeFiles([
    [
      path.join(top, '.git/logs/HEAD'),
      `${'0'.repeat(40)} ${from} Ada <ada@example.com> 1767000000 +0000\tcommit (initial): One\n${from} ${to} Ada <ada@example.com> 1767000001 +0000\t${said}\n`,
    ],
  ]);

describe('blocksOf', () => {
  it('has the blocks of Markdown in UTF-8, and of nothing else', async () => {
    const blocks = await blocksOf(new Map(), [
      ['a.md', 'One.\n'],
      ['b.md', textBytes('Two.\n')],
      ['a.png', 'One.'],
      ['latin.md', new Uint8Array([0x4f, 0xe9])],
    ]);
    expect([...blocks.keys()]).toEqual(['a.md', 'b.md']);
    expect(blocks.get('b.md')!.text).toBe(textRecord('b.md', 'Two.\n'));
  });

  it('hashes no block of a page whose bytes the record has', async () => {
    const { of } = (await blocksOf(new Map(), [['a.md', 'One.\n']])).get('a.md')!;
    const held = new Map([['a.md', { text: 'kept', of: of!, at: 0 }]]);
    expect((await blocksOf(held, [['a.md', 'One.\n']])).get('a.md')!.text).toBe('kept');
    expect((await blocksOf(held, [['a.md', 'Un.\n']])).get('a.md')!.text).not.toBe('kept');
  });
});

describe('withoutTexts', () => {
  it('goes back only for a page that the record still has as it came in', async () => {
    const { place, keep } = await recorded();
    const before = await readTexts(place);
    await markSaving(place, ['a.md']);
    const changed = await keep({ 'a.md': 'Un.\n', 'b.md': 'Deux.\n', 'c.md': 'Trois.\n' });
    await keep({ 'b.md': 'Since.\n' });
    const held = await readTexts(place);
    const back = await withoutTexts(place, held, changed);
    expect(back).toEqual(
      new Map([
        ['a.md', { ...before.get('a.md')!, written: [] }],
        ['b.md', held.get('b.md')],
      ]),
    );
    expect(await withoutTexts(place, new Map(), changed)).toBeUndefined();
  });

  it('knows which items something wrote before the files came in, and not since', async () => {
    const { place, save, keep } = await recorded();
    save('Before the ingest.');
    await markSaving(place, ['a.md']);
    writeFiles([[path.join(place.scriv, 'Files/Data/UNTITLED/content.rtf'), '{\\rtf1 New}']]);
    const changed = await keep({ 'a.md': 'Un.\n' });
    const back = (await withoutTexts(place, await readTexts(place), changed))!;
    await writeWritten(place, new Map(), { texts: back });
    const { files, written } = await lastTexts(place);
    expect(files['a.md']!.written).toEqual(['INTRO']);
    expect(files['a.md']!.unsure).toBeUndefined();
    expect(written['UNTITLED']).toBe(files['a.md']!.at);
  });

  it('puts back a page as the record had it where no mark says what something wrote', async () => {
    const { place, keep } = await recorded();
    const before = await readTexts(place);
    const changed = await keep({ 'b.md': 'Deux.\n' });
    expect(await withoutTexts(place, await readTexts(place), changed)).toEqual(before);
  });
});

describe('the marks of a save', () => {
  it('make the record unsure once the project changed, and are gone with a new record', async () => {
    const { place, change, keep } = await recorded();
    await markSaving(place, ['a.md', 'new.md']);
    expect((await lastTexts(place)).files['a.md']!.unsure).toBeUndefined();
    change();
    const { files } = await lastTexts(place);
    expect([files['a.md']!.unsure, files['b.md']!.unsure]).toEqual(['all', undefined]);
    await keep({ 'a.md': 'Un.\n' });
    expect((await lastTexts(place)).files['a.md']!.unsure).toBeUndefined();
  });

  it('leave no record of a page at the next save, where the one before never ended', async () => {
    const { place, change } = await recorded();
    await markSaving(place, ['a.md']);
    await markSaving(place, ['a.md']);
    expect((await readTexts(place)).has('a.md')).toBe(true);
    change();
    await markSaving(place, ['a.md']);
    expect([...(await readTexts(place)).keys()]).toEqual(['b.md']);
  });

  it('go where the save never wrote the project, and stay where it did', async () => {
    const { place, change } = await recorded();
    const write = vi.spyOn(disk, 'rename');
    await endSaving(place);
    await markSaving(place, ['new.md']);
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
    await markSaving(place, ['a.md']);
    await endSaving(place);
    change();
    expect((await lastTexts(place)).files['a.md']!.unsure).toBeUndefined();
    await markSaving(place, ['a.md']);
    writeFiles([[path.join(place.scriv, 'Files/Data/docs.checksum'), 'third']]);
    await endSaving(place);
    expect((await lastTexts(place)).files['a.md']!.unsure).toBe('all');
  });
});

describe('lastTexts', () => {
  it('gives the time of each item that something wrote since', async () => {
    const { place, save } = await recorded();
    expect((await lastTexts(place)).written).toEqual({});
    save('Two.');
    const { files, written } = await lastTexts(place);
    expect(Object.keys(written)).toEqual(['INTRO']);
    expect(written['INTRO']).toBeGreaterThan(files['a.md']!.at);
  });

  it('has nothing where no record is', async () => {
    const { place } = await recorded();
    fs.rmSync(path.join(place.scriv, 'Files/Data'), { recursive: true });
    await writeWritten(place, new Map(), { texts: new Map() });
    expect(await lastTexts(place)).toEqual(NO_RECORDS);
  });

  it('names the items that a pull changed together with their page', async () => {
    const { place, commits } = await recorded();
    await commits('Pulled.\n', 'pulled');
    const { files } = await lastTexts(place);
    expect([files['a.md']!.unsure, files['b.md']!.unsure]).toEqual([['INTRO'], undefined]);
  });

  it.each([
    ['the page alone', 'Pulled.\n', 'one'],
    ['the item alone', 'One.\n', 'pulled'],
  ])('is sure after a pull of %s', async (_, page, item) => {
    const { place, commits } = await recorded();
    await commits(page, item);
    expect((await lastTexts(place)).files['a.md']!.unsure).toBeUndefined();
  });

  it('is sure of a page that a pull brought as the record has it', async () => {
    const { place, commits, keep } = await recorded();
    await keep({ 'a.md': 'Pulled.\n' });
    await commits('Pulled.\n', 'pulled');
    expect((await lastTexts(place)).files['a.md']!.unsure).toBeUndefined();
  });

  it.each([
    ['is sure after a commit of the person', 'commit: Both sides', undefined],
    ['is unsure after a pull', 'pull: Fast-forward', ['INTRO']],
  ])('%s', async (_, said, unsure) => {
    const { top, place, first, commits } = await recorded();
    logged(top, first, await commits('Pulled.\n', 'pulled'), said);
    expect((await lastTexts(place)).files['a.md']!.unsure).toEqual(unsure);
  });

  it('is unsure of each item where git no longer has the commit of the record', async () => {
    const { place, commits } = await recorded();
    await commits('Pulled.\n', 'pulled');
    const gone = new Map(
      [...(await readTexts(place))].map(([file, text]) => [
        file,
        { ...text, commit: 'a'.repeat(40) },
      ]),
    );
    await writeWritten(place, new Map(), { texts: gone });
    expect((await lastTexts(place)).files['a.md']!.unsure).toBe('all');
  });

  it('goes by no git where no commit is there, or the pages are in no repository', async () => {
    const { top, place, keep } = await recorded();
    fs.rmSync(path.join(top, '.git'), { recursive: true });
    expect((await lastTexts(place)).files['a.md']!.unsure).toBeUndefined();
    await keep({ 'a.md': 'One.\n' });
    expect((await readTexts(place)).get('a.md')!.commit).toBeUndefined();
  });
});

describe('the items that an ingest made', () => {
  const NEW = { bytes: textBytes('One.\n'), items: ['INTRO'] };

  it('are known until something else writes them', async () => {
    const { place, save } = await recorded();
    await keepIngested(place, new Map([['a.md', NEW]]));
    expect((await lastTexts(place)).made).toEqual(['INTRO']);
    save('Typed.');
    expect((await lastTexts(place)).made).toBeUndefined();
    await markSaving(place, []);
    // The next ingest changes the item, which holds text that a person typed.
    await keepUpdated(place, new Map([['a.md', { ...NEW, before: {} }]]));
    expect((await lastTexts(place)).made).toBeUndefined();
  });

  it('stay known once an ingest changes one that nothing else wrote', async () => {
    const { place, save } = await recorded();
    await keepIngested(place, new Map([['a.md', NEW]]));
    await markSaving(place, ['a.md']);
    save('From the file.');
    await keepUpdated(place, new Map([['a.md', { ...NEW, before: {} }]]));
    expect((await lastTexts(place)).made).toEqual(['INTRO']);
  });

  it('are none that has no text on the disk', async () => {
    const { place } = await recorded();
    await keepIngested(place, new Map([['a.md', { ...NEW, items: ['GONE'] }]]));
    expect((await lastTexts(place)).made).toBeUndefined();
  });
});

/** The unsure items of a page that a new record has, for a project at `scriv` and its files in `folder`. */
async function unsureOf(scriv: string, folder: string) {
  const grimspec = path.dirname(scriv);
  fs.mkdirSync(grimspec, { recursive: true });
  writeProject(scriv);
  const place = { fileSystem: disk, scriv, grimspec, keeper: grimspec, folder, isTracked: false };
  const { all } = await withTexts(
    place,
    new Map(),
    await blocksOf(new Map(), [['a.md', 'One.\n']]),
  );
  await writeWritten(place, new Map(), { texts: all });
  return (await lastTexts(place)).files['a.md']!.unsure;
}

it.each<[string, (top: string) => Promise<unknown>, (top: string) => string]>([
  ['no repository', async () => {}, outsideRepo],
  ['no commit', initRepo, (top) => top],
  ['its files alone in a repository', committedAlone, outsideRepo],
  ['its files in another repository', committedAlone, (top) => path.join(top, 'other')],
])('is sure of each page of a project with %s', async (_, prepare, holds) => {
  const top = outsideRepo();
  await prepare(top);
  const aside = holds(top);
  if (aside !== top && aside.startsWith(top)) {
    fs.mkdirSync(aside);
    await initRepo(aside);
  }
  expect(await unsureOf(path.join(aside, 'Aside.grimspec/Book.scriv'), top)).toBeUndefined();
});

it('reads no time of a folder with no text', async () => {
  const { place } = await recorded();
  fs.mkdirSync(path.join(place.scriv, 'Files/Data/EMPTY'));
  expect([...(await itemTimes(place.scriv, disk)).keys()]).not.toContain('EMPTY');
});

/** Throws what stopped the write of a record. */
function stop(failed: unknown): never {
  throw failed;
}

describe('ingestRecord', () => {
  const TEXTS = { records: new Map([['a.md', textRecord('a.md', 'Un.\n')]]), kept: new Map() };
  it('keeps nothing of a dry run', async () => {
    const { place } = await recorded();
    const before = await readTexts(place);
    const record = ingestRecord(place, { isKept: false, keepsPaths: true }, stop);
    await record.take(['a.md'], [], TEXTS);
    await record.keep();
    await record.stopped();
    expect(await readTexts(place)).toEqual(before);
  });

  it('takes its mark back once the ingest stops', async () => {
    const { place, change } = await recorded();
    const record = ingestRecord(place, { isKept: true, keepsPaths: false }, stop);
    await record.take(['a.md'], [], TEXTS);
    expect((await readTexts(place)).get('a.md')!.saving).toBeDefined();
    await record.stopped();
    expect((await readTexts(place)).get('a.md')!.saving).toBeUndefined();
    await record.take(['a.md'], [], TEXTS);
    change();
    // The save took place, so the mark stays.
    await record.stopped();
    expect((await readTexts(place)).get('a.md')!.saving).toBeDefined();
  });
});
