import { flatten, memoryFiles, sameBytes, textBytes } from 'scriv-tools';
import type { MadeFiles } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import {
  addDocument,
  addFolder,
  dropItem,
  memoryProject,
  openDocument,
  openProject,
  saveDetails,
  saveParagraphs,
} from '../../test/open-project.ts';
import { compareProposal } from '../../test/proposing.ts';
import { insideProject } from '../grimspec/kept-files.ts';
import { proposeBroughtIn } from './made-proposal.ts';
import type { OpenProject } from './open-project.ts';
import { markProposal } from './proposal-marks.ts';
import { wordsOf } from './proposal-typed.ts';
import { madeWith, proposed } from './proposal-merge.ts';
import { applyDecided, listProposals, textOver, proposalOver } from './proposals.ts';
import { readPatch } from './project-patch.ts';

const WORDS = {
  subject: 'Changes from ../docs',
  date: 'Thu, 25 Dec 2026 10:00:00 +0000',
  inRepository: 'Notes.grimspec/Fixture.scriv',
};

const paragraphs = (...texts: string[]) => texts.map((text) => ({ text: [{ text }] }));

/** A project of three documents. */
async function fixture() {
  const { dir, files, id } = await memoryProject({
    items: [
      { key: 'long', title: 'Long', text: 'One opens here\nTwo follows on' },
      { key: 'bee', title: 'Bee', text: 'Bee sounds here' },
      { key: 'sea', title: 'Sea', text: 'Sea waves break here' },
    ],
  });
  return { id, opened: await openProject(files, dir) };
}

/** The files that a change makes on a copy of the project, as a look gives them. */
async function madeBy(
  opened: OpenProject,
  change: (copy: OpenProject) => Promise<unknown>,
  moves: MadeFiles['moves'] = [],
): Promise<MadeFiles> {
  const { dir } = opened.project;
  const before = new Map(opened.files.all());
  const copy = await openProject(memoryFiles(before), dir);
  await change(copy);
  const after = copy.files.all();
  const written = [...after].filter(([file, bytes]) => {
    const was = before.get(file);
    return was === undefined || !sameBytes(was, bytes);
  });
  const removed = [...before.keys()].filter((file) => !after.has(file));
  const inside = (file: string) => insideProject(dir, file);
  return {
    written: written.map(([file, bytes]) => [inside(file), bytes]),
    removed: removed.map(inside),
    was: [...written.map(([file]) => file), ...removed].map((file) => [
      inside(file),
      before.get(file),
    ]),
    moves,
  };
}

/** Adds an item after another, with its text, and gives its ID. */
async function addText(open: OpenProject, after: string, title: string, text: string) {
  const added = await addDocument(open, after);
  await saveDetails(open, added, { title });
  await saveParagraphs(open, added, paragraphs(text));
  return added;
}

const rowsOf = async (opened: OpenProject, name: string) =>
  (await compareProposal(opened, name)).changes;

/** Approves each change of a proposal, and applies them. */
async function acceptAll(opened: OpenProject, name: string) {
  const keys = (await rowsOf(opened, name)).map(({ key }) => key);
  await markProposal(opened, name, keys, 'approved');
  return await applyDecided(opened, [name]);
}

/** Each document's text, in the binder's order. */
async function textsIn(opened: OpenProject): Promise<string[]> {
  const texts: string[] = [];
  for (const { id } of flatten(opened.project.binder)) {
    texts.push(...(await openDocument(opened, id)).map(wordsOf));
  }
  return texts.filter((text) => text !== '');
}

describe('a proposal of the changes that a look made', () => {
  it('leaves the project as it is, names itself, and takes no snapshot', async () => {
    const { id, opened } = await fixture();
    const texts = await textsIn(opened);
    const files = await madeBy(opened, async (copy) => {
      await saveParagraphs(copy, id('bee'), paragraphs('Bee sounds there'));
      const snapshot = `${copy.project.dir}/Snapshots/${id('bee')}.snapshots/index.xml`;
      await copy.proposals.writeFile(copy.files.promises, snapshot, textBytes('<x/>'));
    });
    opened.files.takeChanges();
    expect(await proposeBroughtIn(opened, files, WORDS)).toBe('changed-files');
    expect(await textsIn(opened)).toEqual(texts);
    const written = [...opened.files.takeChanges().written.values()];
    expect(written).toHaveLength(1);
    const { subject, files: patched } = readPatch(written[0]!);
    expect(subject).toBe(WORDS.subject);
    expect(patched.every(({ now }) => now!.startsWith(`${WORDS.inRepository}/`))).toBe(true);
    expect(patched.some(({ now }) => now!.includes('Snapshots/'))).toBe(false);
    expect(await acceptAll(opened, 'changed-files')).toMatchObject({ left: false });
    expect(await textsIn(opened)).toContain('Bee sounds there');
  });

  it('takes away a file that the look removes', async () => {
    const { id, opened } = await fixture();
    const file = `Files/Data/${id('bee')}/content.rtf`;
    const bytes = await opened.files.promises.readFile(`${opened.project.dir}/${file}`);
    const files = { written: [], removed: [file], was: [[file, bytes]], moves: [] } as MadeFiles;
    await acceptAll(opened, await proposeBroughtIn(opened, files, WORDS));
    expect(await textsIn(opened)).toEqual([
      'One opens here',
      'Two follows on',
      'Sea waves break here',
    ]);
  });

  it('puts a new item in only with the new item that holds it', async () => {
    const { id, opened } = await fixture();
    const files = await madeBy(opened, async (copy) => {
      const folder = await addFolder(copy, id('sea'));
      await saveDetails(copy, folder, { title: 'New' });
      await addText(copy, folder, 'Inner', 'It is new');
    });
    const name = await proposeBroughtIn(opened, files, WORDS);
    const [outer, inner] = await rowsOf(opened, name);
    expect([outer!.title, inner!.title]).toEqual(['New', 'Inner']);
    await markProposal(opened, name, [inner!.key], 'approved');
    expect(await applyDecided(opened, [name])).toMatchObject({ made: [], left: true });
    await markProposal(opened, name, [outer!.key], 'denied');
    expect(await applyDecided(opened, [name])).toMatchObject({ made: [], left: false });
    expect(await textsIn(opened)).not.toContain('It is new');
  });

  it('is not made where the project is not as the look read it', async () => {
    const { id, opened } = await fixture();
    const files = await madeBy(opened, (copy) =>
      saveParagraphs(copy, id('bee'), paragraphs('Bee sounds there')),
    );
    await saveParagraphs(opened, id('bee'), paragraphs('Typed since'));
    await expect(proposeBroughtIn(opened, files, WORDS)).rejects.toThrow(
      opened.proposals.words.changedSince,
    );
    expect(await listProposals(opened)).toEqual([]);
  });

  it('is not kept where nothing can read it, and leaves its name to the next one', async () => {
    const { id, opened } = await fixture();
    const files = await madeBy(opened, (copy) => saveDetails(copy, id('bee'), { title: 'Bees' }));
    const broken = files.written.map(([file, bytes]): [string, Uint8Array] => [
      file,
      file.endsWith('.scrivx') ? textBytes('<Broken') : bytes,
    ]);
    await expect(proposeBroughtIn(opened, { ...files, written: broken }, WORDS)).rejects.toThrow(
      'leaves the project damaged',
    );
    expect(await listProposals(opened)).toEqual([]);
    expect(await proposeBroughtIn(opened, files, WORDS)).toBe('changed-files');
    expect(await proposeBroughtIn(opened, files, WORDS)).toBe('changed-files 2');
  });
});

describe('the two halves of a move', () => {
  it('stay together in what is left, once the change beside them is decided', async () => {
    const { id, opened } = await fixture();
    const files = await madeBy(opened, async (copy) => {
      await saveParagraphs(copy, id('long'), paragraphs('One opens here'));
      await saveParagraphs(copy, id('bee'), paragraphs('Bee sounds here', 'Two follows on'));
      await saveParagraphs(copy, id('sea'), paragraphs('Sea winds break here'));
    });
    const name = await proposeBroughtIn(opened, files, WORDS);
    const [long, bee, sea] = await rowsOf(opened, name);
    expect([long, bee, sea].map((row) => row!.together)).toEqual([
      [bee!.key],
      [long!.key],
      undefined,
    ]);
    await markProposal(opened, name, [sea!.key], 'approved');
    expect(await applyDecided(opened, [name])).toMatchObject({ left: true });
    expect((await rowsOf(opened, name)).map(({ together }) => together)).toEqual([
      [bee!.key],
      [long!.key],
    ]);
  });

  it('are all the changes of both items, where the words do not say which ones', async () => {
    const { id, opened } = await fixture();
    const files = await madeBy(
      opened,
      async (copy) => {
        await saveParagraphs(copy, id('long'), paragraphs('Something new', 'Two follows on'));
        await saveParagraphs(copy, id('bee'), paragraphs('Nothing alike'));
        await saveParagraphs(copy, id('sea'), paragraphs('Sea winds break here'));
      },
      [
        [id('long'), id('bee')],
        [id('sea'), id('sea')],
      ],
    );
    const [long, bee, sea] = await rowsOf(opened, await proposeBroughtIn(opened, files, WORDS));
    expect(long!.together).toEqual([bee!.key]);
    expect(bee!.together).toEqual([long!.key]);
    expect(sea!.together).toBeUndefined();
  });
});

/** Two proposals that add the same items, one in the other, with the first one applied. */
async function twice() {
  const { id, opened } = await fixture();
  const added = { folder: '', inner: '' };
  const files = await madeBy(opened, async (copy) => {
    added.folder = await addFolder(copy, id('sea'));
    await saveDetails(copy, added.folder, { title: 'New' });
    added.inner = await addText(copy, added.folder, 'Inner', 'It is new');
  });
  const names = [
    await proposeBroughtIn(opened, files, WORDS),
    await proposeBroughtIn(opened, files, WORDS),
  ] as const;
  await acceptAll(opened, names[0]);
  return { id, opened, ...added, name: names[1] };
}

describe('a new item that the project has already', () => {
  it('is named, and is no change', async () => {
    const { opened, name } = await twice();
    const { changes, already } = await compareProposal(opened, name);
    expect([changes, already]).toEqual([[], ['New', 'Inner']]);
  });

  it('shows what the proposal would change in it, and stays one item', async () => {
    const { id, opened, name, inner } = await twice();
    await saveParagraphs(opened, inner, paragraphs('It is mine'));
    await dropItem(opened, inner, id('sea'), 'before');
    const { changes, already } = await compareProposal(opened, name);
    expect(already).toEqual(['New']);
    expect(changes.map(({ title, added }) => [title, added])).toEqual([
      ['Inner', undefined],
      ['Inner', undefined],
    ]);
    const [moved, text] = changes;
    await markProposal(opened, name, [moved!.key], 'approved');
    expect(await applyDecided(opened, [name])).toMatchObject({ left: true });
    expect((await rowsOf(opened, name)).map(({ key }) => key)).toEqual([text!.key]);
    await acceptAll(opened, name);
    expect((await textsIn(opened)).filter((each) => each.startsWith('It is'))).toEqual([
      'It is new',
    ]);
  });

  it('stays in the item that the person put it in', async () => {
    const { id, opened, name, folder } = await twice();
    const own = await addFolder(opened, id('sea'));
    await dropItem(opened, folder, own, 'into');
    expect(await rowsOf(opened, name)).toEqual([]);
  });
});

describe('the project with some of the changes made', () => {
  it('has those alone, in files of its own', async () => {
    const { id, opened } = await fixture();
    const files = await madeBy(opened, async (copy) => {
      await saveParagraphs(copy, id('bee'), paragraphs('Bee sounds there'));
      await saveParagraphs(copy, id('sea'), paragraphs('Sea winds break here'));
    });
    const name = await proposeBroughtIn(opened, files, WORDS);
    const { edits } = await proposed(opened, name, new Map());
    const made = await madeWith(
      opened,
      edits.filter((edit) => edit.kind === 'document' && edit.item === id('bee')),
    );
    expect(await textsIn({ ...opened, ...made })).toEqual([
      'One opens here',
      'Two follows on',
      'Bee sounds there',
      'Sea waves break here',
    ]);
    expect(await textsIn(opened)).toContain('Bee sounds here');
  });

  it('gives each document that the proposal leaves alone as it is', async () => {
    const { id, opened } = await fixture();
    const files = await madeBy(opened, (copy) =>
      saveParagraphs(copy, id('bee'), paragraphs('Bee sounds there')),
    );
    const over = await proposalOver(opened, await proposeBroughtIn(opened, files, WORDS));
    const { lines, changes, ours, proposed: text } = await textOver(opened, id('long'), over);
    expect([lines.map(({ kind }) => kind), changes]).toEqual([['same', 'same'], []]);
    expect(text).toEqual(ours);
  });
});
