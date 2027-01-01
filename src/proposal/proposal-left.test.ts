import { memoryProject, openProject, saveParagraphs } from '../../test/open-project.ts';
import { propose } from '../../test/proposing.ts';
import { writeIn } from '../grimspec/file-steps.ts';
import { PROPOSALS, inWindow } from '../grimspec/kept-files.ts';
import type { OpenProject } from './open-project.ts';
import { writePatch } from './patch-write.ts';
import { readPatch } from './project-patch.ts';
import { filesChangedBy, leftPatch } from './proposal-left.ts';
import { proposed } from './proposal-merge.ts';
import { memoryFiles, textBytes } from 'scriv-tools';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

const paragraphs = (...texts: string[]) => texts.map((text) => ({ text: [{ text }] }));

/**
 * A project with two proposals that change one paragraph, one of which changes a second document
 * too, and every file that it holds.
 */
async function fixture() {
  const { dir, files, id } = await memoryProject({
    items: [
      { key: 'first', title: 'First', text: 'alpha <$author>\nbeta' },
      { key: 'second', text: 'named by its text' },
      { key: 'third', title: 'Third', text: 'in no proposal', synopsis: 'gist' },
    ],
  });
  const movie = `${dir}/Files/Data/MOVIE/content.mov`;
  await writeIn(files.promises, movie, textBytes('movie'));
  const opened = await openProject(files, dir);
  await propose(opened, 'p', async (copy) => {
    await saveParagraphs(copy, id('first'), paragraphs('alpha p', 'beta'));
    await saveParagraphs(copy, id('second'), paragraphs('named again'));
  });
  await propose(opened, 'q', (copy) =>
    saveParagraphs(copy, id('first'), paragraphs('alpha q', 'beta')),
  );
  return { dir, id, movie, entries: [...files.all()] };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

/** Whether a file is one of an item's, which the project is opened without. */
const ofItem = ([file]: readonly [string, unknown]) => /\/Files\/Data\/[^/]+\//.test(file);

/** An open project that reads each item's file from where it came as a call first needs it. */
async function reading({ dir, entries }: Fixture, unread = ofItem): Promise<OpenProject> {
  const held = new Map(entries);
  const files = memoryFiles(
    entries.filter((entry) => !unread(entry)),
    entries.filter(unread).map(([file]) => file),
    { read: async (file) => held.get(file)! },
  );
  return await openProject(files, dir);
}

describe('the files that a proposal changes', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('leave out a file that the change only read', async () => {
    const made = await fixture();
    const opened = await reading(made);
    const { files } = await filesChangedBy(opened, async () => {
      await opened.documents.promises.text(made.id('third'));
      await writeIn(
        opened.files.promises,
        `${made.dir}/Files/Data/${made.id('first')}/synopsis.txt`,
        textBytes('x'),
      );
    });
    expect(files).toEqual([`Files/Data/${made.id('first')}/synopsis.txt`]);
  });

  it('leave out of the patch of what remains a file that its merge only read', async () => {
    // Each save dates the project file to the second, so two that a second parts would differ.
    vi.useFakeTimers({ toFake: ['Date'] });
    const made = await fixture();
    const opened = await reading(made);
    const whole = await openProject(memoryFiles(made.entries), made.dir);
    const { patch, base, edits } = await proposed(whole, 'p', new Map());
    const ofSecond = edits.filter(
      (edit) => edit.kind === 'document' && edit.item === made.id('second'),
    );
    const left = await leftPatch(opened, patch, base, ofSecond, () => ofSecond);
    const same = await leftPatch(whole, patch, base, ofSecond, () => ofSecond);
    const named = ({ files }: typeof left) => files.map(({ was, now }) => [was, now]);
    expect(named(left)).toEqual(named(same));
    expect(named(left).flat()).not.toContainEqual(
      expect.stringContaining(`${made.id('third')}/content.rtf`),
    );
    const written = inWindow(made.dir, `${PROPOSALS}/p.patch`);
    expect(readPatch(writePatch(left)).files.length).toBeLessThan(
      readPatch(new Map(made.entries).get(written)!).files.length,
    );
  });
});
