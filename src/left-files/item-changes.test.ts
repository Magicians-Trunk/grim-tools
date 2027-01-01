import * as fs from 'node:fs';
import * as path from 'node:path';
import { disk } from '@magicians/filesystem/disk';
import { flatten, newBinderItem, openProject, saveProject } from 'scriv-tools';
import type { BinderItem } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { changedLook } from './changed-since.ts';
import { itemIds } from './named-files.ts';
import { heldBefore, keepUpdated } from './updated-files.ts';
import type { WrittenPlace } from './written-record.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const FILE = 'intro.md';
const PAGE = 'Files/Data/INTRO/content.rtf';

const NOTES = 'Files/Data/INTRO/notes.rtf';
const STYLES = 'Files/Data/INTRO/content.styles';
const COMMENTS = 'Files/Data/INTRO/content.comments';
const SYNOPSIS = 'Files/Data/INTRO/synopsis.txt';

/** The files of the project that a change of a page, or of the project's metadata, can be in. */
const COMMITTED = [
  PAGE,
  NOTES,
  STYLES,
  COMMENTS,
  SYNOPSIS,
  'Files/styles.xml',
  'Fixture.scrivx',
  'Settings/compile.xml',
];

/** The RTF of a page with these paragraphs. */
const rtf = (...paragraphs: string[]) => `{\\rtf1\\ansi ${paragraphs.join('\\par\n')}}`;

/** A project whose page has two paragraphs, beside a folder with the page's file, which something else changed. */
function opened() {
  const top = newFolder();
  const grimspec = path.join(top, 'Book.grimspec');
  const folder = path.join(top, 'docs');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const place: WrittenPlace = {
    fileSystem: disk,
    scriv,
    grimspec,
    keeper: grimspec,
    folder,
    isTracked: false,
  };
  const page = (...paragraphs: string[]) =>
    writeFiles([[path.join(scriv, PAGE), rtf(...paragraphs)]]);
  page('First', 'Second');
  writeFiles([[path.join(folder, FILE), 'Mine']]);
  /** Changes the binder's item of the page. */
  async function item(change: (item: BinderItem) => void) {
    const project = await openProject(scriv);
    change(flatten(project.binder).find(({ id }) => id === 'INTRO')!);
    await saveProject(project);
  }
  /** Brings the file in, by what it changes in the project. */
  async function broughtIn(change: () => unknown, items: string[] = ['INTRO']) {
    const project = await openProject(scriv);
    const held = await heldBefore(project, [{ file: FILE, items }]);
    await change();
    const bytes = new TextEncoder().encode('Mine');
    await keepUpdated(place, new Map([[FILE, { ...held.get(FILE)!, bytes }]]));
  }
  /** Whether a compile asks before it replaces the file. */
  async function look(items: ReadonlySet<string>) {
    const at = path.join(folder, FILE);
    const isChanged = await changedLook(place, items, [at]);
    return await isChanged(at, 'The page');
  }
  /** Sets the row of the author in the project's metadata. */
  async function author(value: string) {
    const project = await openProject(scriv);
    project.compileSettings!.projectSettings.metadata!.mmd = [{ key: 'author', value }];
    await saveProject(project);
  }
  const notes = (...paragraphs: string[]) =>
    writeFiles([[path.join(scriv, NOTES), rtf(...paragraphs)]]);
  const asks = async () => await look(itemIds(await openProject(scriv)));
  /** Has git take the project back to how it is now, once called. */
  function committed() {
    const held = COMMITTED.map((file) => path.join(scriv, file)).map(
      (at) => [at, fs.existsSync(at) ? new Uint8Array(fs.readFileSync(at)) : undefined] as const,
    );
    return () => {
      for (const [at, was] of held) {
        if (was === undefined) {
          fs.rmSync(at, { force: true });
        } else {
          writeFiles([[at, was]]);
        }
      }
    };
  }
  return { scriv, page, notes, author, item, broughtIn, look, asks, committed };
}

type Opened = ReturnType<typeof opened>;

/** The comments file of a page, with one comment. */
const COMMENT =
  '<?xml version="1.0" encoding="UTF-8"?><Comments Version="1.0"><Comment ID="C1" Color="1 1 0"><![CDATA[{\\rtf1\\ansi Mine}]]></Comment></Comments>';

/** A paragraph whose link goes to a page of a site. */
const linked = (page: string) =>
  `{\\field{\\*\\fldinst{HYPERLINK "https://example.org/${page}"}}{\\fldrslt First}}\\par\nSecond`;

describe('a compile over a file whose changes came into a page', () => {
  it('asks nothing while the page holds them, also once a person edits other text of the page', async () => {
    const { page, item, broughtIn, asks } = opened();
    await broughtIn(() => page('First', 'Second, mine'));
    expect(await asks()).toBe(false);
    page('First, later', 'Second, mine', 'Third');
    expect(await asks()).toBe(false);
    page('First', 'Last, mine');
    await item((each) => void (each.title = 'Later'));
    expect(await asks()).toBe(false);
  });

  it('asks once git took the project back', async () => {
    const { page, broughtIn, asks, committed } = opened();
    const takeBack = committed();
    await broughtIn(() => page('First', 'Second, mine'));
    takeBack();
    expect(await asks()).toBe(true);
  });

  it('asks once git took the project back and something else then changed the same page', async () => {
    const { page, item, broughtIn, asks, committed } = opened();
    const takeBack = committed();
    await broughtIn(() => page('First', 'Second, mine'));
    takeBack();
    page('First, by another', 'Second');
    await item((each) => void (each.title = 'By another'));
    expect(await asks()).toBe(true);
    page('First', 'Second, by another');
    expect(await asks()).toBe(true);
  });

  it('asks so for a change of the title alone, and not while the title stays', async () => {
    const { item, broughtIn, asks, committed } = opened();
    const takeBack = committed();
    const title = (text: string) => item((each) => void (each.title = text));
    await broughtIn(() => title('Mine'));
    await item((each) => void (each.metadata!.includeInCompile = false));
    expect(await asks()).toBe(false);
    takeBack();
    await title('By another');
    expect(await asks()).toBe(true);
  });

  it('asks so for text that only moved in the page, or that the file took away', async () => {
    const moved = opened();
    await moved.broughtIn(() => moved.page('Second', 'First'));
    expect(await moved.asks()).toBe(false);
    moved.page('First', 'Second', 'By another');
    expect(await moved.asks()).toBe(true);
    const gone = opened();
    await gone.broughtIn(() => gone.page('First'));
    expect(await gone.asks()).toBe(false);
    gone.page('First, by another', 'Second');
    expect(await gone.asks()).toBe(true);
  });

  it('asks so of a page with no metadata, and of a paragraph with no word', async () => {
    const { page, item, broughtIn, asks } = opened();
    await item((each) => {
      delete each.metadata;
    });
    await broughtIn(() => page('First', '...', 'Second'));
    expect(await asks()).toBe(false);
    page('First', 'Second');
    expect(await asks()).toBe(true);
  });

  it('asks so for an empty line alone', async () => {
    const { page, broughtIn, asks } = opened();
    await broughtIn(() => page('First', '', 'Second'));
    expect(await asks()).toBe(false);
    page('First', 'Second');
    expect(await asks()).toBe(true);
  });

  it('asks where the project has the page no more', async () => {
    const { scriv, page, broughtIn, asks } = opened();
    await broughtIn(() => page('First', 'Second, mine'));
    const project = await openProject(scriv);
    const [draft] = project.binder;
    draft!.children = [];
    await saveProject(project);
    expect(await asks()).toBe(true);
  });

  it('asks once git took back a page that the file made, while the other page of the file stays', async () => {
    const { scriv, broughtIn, asks, committed } = opened();
    const takeBack = committed();
    const made = newBinderItem('Text', 'Mine');
    async function make() {
      const project = await openProject(scriv);
      project.binder[0]!.children.push(made);
      await saveProject(project);
    }
    await broughtIn(make, ['INTRO', made.id]);
    expect(await asks()).toBe(false);
    takeBack();
    expect(await asks()).toBe(true);
  });

  it('asks once git took back a page that went with the changes', async () => {
    const { scriv, broughtIn, asks, committed } = opened();
    const takeBack = committed();
    async function leaveOut() {
      const project = await openProject(scriv);
      for (const item of flatten(project.binder)) {
        item.children = item.children.filter(({ id }) => id !== 'UNTITLED');
      }
      await saveProject(project);
    }
    await broughtIn(leaveOut, ['INTRO', 'UNTITLED']);
    expect(await asks()).toBe(false);
    takeBack();
    expect(await asks()).toBe(true);
  });

  it('asks so of a project that has no compile settings yet', async () => {
    const { scriv, page, broughtIn, asks, committed } = opened();
    fs.rmSync(path.join(scriv, 'Settings/compile.xml'));
    const takeBack = committed();
    await broughtIn(() => page('First', 'Second, mine'));
    expect(await asks()).toBe(false);
    takeBack();
    expect(await asks()).toBe(true);
  });

  it('asks where the project can not be read', async () => {
    const { scriv, page, broughtIn, look } = opened();
    await broughtIn(() => page('First', 'Second, mine'));
    writeFiles([[path.join(scriv, 'Fixture.scrivx'), 'no binder']]);
    expect(await look(new Set(['INTRO']))).toBe(true);
  });

  it('asks once git took back a row of the metadata, which belongs to no item', async () => {
    const { author, page, broughtIn, asks, committed } = opened();
    await author('Before');
    const takeBack = committed();
    await broughtIn(() => author('Mine'), []);
    expect(await asks()).toBe(false);
    page('First', 'Second', 'Later');
    expect(await asks()).toBe(false);
    takeBack();
    expect(await asks()).toBe(true);
  });

  it('asks once git took back the notes', async () => {
    const { notes, broughtIn, asks, committed } = opened();
    const takeBack = committed();
    await broughtIn(() => notes('My note'));
    expect(await asks()).toBe(false);
    takeBack();
    expect(await asks()).toBe(true);
  });

  it('asks after a change that nothing counts', async () => {
    const { broughtIn, asks } = opened();
    await broughtIn(() => {});
    expect(await asks()).toBe(true);
  });

  it('asks once git took back one file of the project, while another holds its change', async () => {
    const { page, item, broughtIn, asks } = opened();
    await broughtIn(async () => {
      page('First', 'Second', 'Third, mine');
      await item((each) => void (each.title = 'Mine'));
    });
    expect(await asks()).toBe(false);
    page('First', 'Second');
    expect(await asks()).toBe(true);
  });

  it.each([
    [
      'a custom field',
      async ({ item }: Opened) =>
        await item((each) => void (each.metadata!.custom = { targetfile: 'guide.md' })),
    ],
    ['the synopsis', ({ scriv }: Opened) => writeFiles([[path.join(scriv, SYNOPSIS), 'Mine']])],
    [
      'where a link goes',
      ({ scriv }: Opened) =>
        writeFiles([[path.join(scriv, PAGE), `{\\rtf1\\ansi ${linked('b')}}`]]),
    ],
    [
      'a picture',
      ({ scriv }: Opened) =>
        writeFiles([
          [path.join(scriv, PAGE), `{\\rtf1\\ansi First{\\pict\\pngblip 89504e47}\\par Second}`],
        ]),
    ],
    ['a comment', ({ scriv }: Opened) => writeFiles([[path.join(scriv, COMMENTS), COMMENT]])],
    [
      'the order of the pages',
      async ({ scriv }: Opened) => {
        const project = await openProject(scriv);
        const [draft] = project.binder;
        draft!.children.push(draft!.children[0]!.children.pop()!);
        await saveProject(project);
      },
    ],
    [
      'a style of the project',
      async ({ scriv }: Opened) => {
        const project = await openProject(scriv);
        project.styles.push({ ...project.styles[0]!, id: 'NEW', name: 'Mine' });
        await saveProject(project);
      },
    ],
    [
      'the style of a paragraph',
      ({ scriv }: Opened) =>
        writeFiles([
          [path.join(scriv, STYLES), 'S1'],
          [path.join(scriv, PAGE), '{\\rtf1\\ansi <$Scr_Ps::0>First<!$Scr_Ps::0>\\par\nSecond}'],
        ]),
    ],
  ])('asks once git took back %s', async (_, change) => {
    const project = opened();
    const takeBack = project.committed();
    await project.broughtIn(() => change(project));
    expect(await project.asks()).toBe(false);
    takeBack();
    expect(await project.asks()).toBe(true);
  });
});
