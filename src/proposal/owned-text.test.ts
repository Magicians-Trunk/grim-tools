import {
  addDocument,
  memoryProject,
  openProject,
  saveDetails,
  saveParagraphs,
} from '../../test/open-project.ts';
import { compareProposal, propose, proposedDocument } from '../../test/proposing.ts';
import { matched, ownedText, shownChanges } from './owned-text.ts';
import { memoryFiles } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';

const paragraphs = (...texts: string[]) => texts.map((text) => ({ text: [{ text }] }));

/** A project with a document of three paragraphs, open, and what it holds. */
async function fixture() {
  const { dir, files, id } = await memoryProject({
    items: [
      { key: 'first', title: 'First', text: 'one' },
      { key: 'second', title: 'Second', text: 'other' },
    ],
  });
  const start = await openProject(memoryFiles([...files.all()]), dir);
  await saveParagraphs(start, id('first'), paragraphs('alpha words', 'beta words', 'gamma words'));
  const entries: [string, Uint8Array][] = [...start.files.all()];
  return { dir, id, entries, open: () => openProject(memoryFiles(entries), dir) };
}

/** A proposal of `texts` for First's three paragraphs, as Edit mode reads it to review over. */
async function reviewing(...texts: string[]) {
  const { id, open } = await fixture();
  const opened = await open();
  await propose(opened, 'p', (copy) => saveParagraphs(copy, id('first'), paragraphs(...texts)));
  const { ours, proposed, lines, changes } = await proposedDocument(opened, 'p', id('first'));
  const keys = changes.map(({ key }) => key);
  /** What typing over the proposal's text makes of the document, each paragraph by its words. */
  const typedIn = (typed: string[]) => {
    const owned = ownedText(ours, proposed, paragraphs(...typed), lines, changes);
    return {
      text: owned.paragraphs.map(({ text }) => text.map((piece) => piece.text).join('')),
      approved: owned.approved,
    };
  };
  return { lines, changes, keys, proposed, typedIn };
}

describe('a proposal reviewed in Edit mode', () => {
  it("shows each change over the proposal's text: a paragraph taken away, words put in, and a paragraph added", async () => {
    const { lines, changes, keys } = await reviewing(
      'beta more words',
      'gamma words',
      'delta words',
    );
    expect(shownChanges(lines, changes)).toEqual([
      {
        key: keys[0],
        from: 0,
        to: 0,
        added: [],
        removed: [{ paragraph: 0, offset: 0, text: 'alpha words', whole: true }],
      },
      { key: keys[1], from: 0, to: 1, added: [{ paragraph: 0, start: 5, end: 10 }], removed: [] },
      { key: keys[2], from: 2, to: 3, added: [{ paragraph: 2, start: 0, end: 11 }], removed: [] },
    ]);
  });

  it('shows a word the proposal changes as taken out where it stood and put in after', async () => {
    const { lines, changes, keys } = await reviewing('alpha words', 'beta things', 'gamma words');
    expect(shownChanges(lines, changes)).toEqual([
      {
        key: keys[0],
        from: 1,
        to: 2,
        added: [{ paragraph: 1, start: 5, end: 11 }],
        removed: [{ paragraph: 1, offset: 5, text: 'words', whole: false }],
      },
    ]);
  });

  it('shows nothing in the text of a change elsewhere, such as the title', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) => saveDetails(copy, id('first'), { title: 'Renamed' }));
    expect(shownChanges([], (await compareProposal(opened, 'p')).changes)).toEqual([]);
  });

  it("keeps the project's text and approves nothing when nothing is typed", async () => {
    const { proposed, typedIn } = await reviewing('alpha words', 'beta things', 'gamma words');
    const untouched = proposed.map(({ text }) => text.map((piece) => piece.text).join(''));
    expect(typedIn(untouched)).toEqual({
      text: ['alpha words', 'beta words', 'gamma words'],
      approved: [],
    });
  });

  it('keeps what is typed over a change, approves that change, and leaves the paragraph taken away before it', async () => {
    const { keys, typedIn } = await reviewing('beta more words', 'gamma words', 'delta words');
    expect(typedIn(['beta typed words', 'gamma words', 'delta words'])).toEqual({
      text: ['alpha words', 'beta typed words', 'gamma words'],
      approved: [keys[1]],
    });
  });

  it('keeps what is typed in a paragraph the proposal leaves alone, and approves nothing for it', async () => {
    const { typedIn } = await reviewing('alpha words', 'beta things', 'gamma words');
    expect(typedIn(['alpha words', 'beta things', 'gamma mine'])).toEqual({
      text: ['alpha words', 'beta words', 'gamma mine'],
      approved: [],
    });
  });

  it('keeps a paragraph typed in at the end', async () => {
    const { typedIn } = await reviewing('alpha words', 'beta things', 'gamma words');
    expect(typedIn(['alpha words', 'beta things', 'gamma words', 'my end'])).toEqual({
      text: ['alpha words', 'beta words', 'gamma words', 'my end'],
      approved: [],
    });
  });

  it('keeps what is typed in a paragraph the proposal adds, and approves that one change', async () => {
    const { keys, typedIn } = await reviewing(
      'alpha words',
      'beta things',
      'gamma words',
      'delta words',
    );
    expect(typedIn(['alpha words', 'beta things', 'gamma words', 'delta mine'])).toEqual({
      text: ['alpha words', 'beta words', 'gamma words', 'delta mine'],
      approved: [keys[1]],
    });
  });

  it('shows a paragraph the proposal takes from the middle where it stood', async () => {
    const { lines, changes, keys } = await reviewing('alpha words', 'gamma words');
    expect(shownChanges(lines, changes)).toEqual([
      {
        key: keys[0],
        from: 1,
        to: 1,
        added: [],
        removed: [{ paragraph: 1, offset: 0, text: 'beta words', whole: true }],
      },
    ]);
  });

  it('shows words the proposal takes out of a paragraph, with nothing put in', async () => {
    const { lines, changes } = await reviewing('alpha words', 'beta', 'gamma words');
    expect(shownChanges(lines, changes).map(({ added, removed }) => ({ added, removed }))).toEqual([
      { added: [], removed: [{ paragraph: 1, offset: 4, text: ' words', whole: false }] },
    ]);
  });

  it('keeps a paragraph the proposal takes away, as the project has it, when the typing is elsewhere', async () => {
    const { typedIn } = await reviewing('alpha words', 'gamma words');
    expect(typedIn(['alpha words', 'gamma mine'])).toEqual({
      text: ['alpha words', 'beta words', 'gamma mine'],
      approved: [],
    });
  });

  it('keeps what is typed in two paragraphs of one change together, and approves what it covers', async () => {
    const { keys, typedIn } = await reviewing('alpha new', 'beta new', 'gamma words');
    expect(typedIn(['alpha mine', 'beta mine', 'gamma words'])).toEqual({
      text: ['alpha mine', 'beta mine', 'gamma words'],
      approved: keys,
    });
  });

  it('keeps a paragraph typed in between two others, where it was typed', async () => {
    const { typedIn } = await reviewing('alpha words', 'beta things', 'gamma words');
    expect(typedIn(['alpha words', 'mine', 'beta things', 'gamma words'])).toEqual({
      text: ['alpha words', 'mine', 'beta words', 'gamma words'],
      approved: [],
    });
  });

  it('keeps the typing in the first and last of three changes in a row, and leaves the one between', async () => {
    const { keys, typedIn } = await reviewing('alpha new', 'beta new', 'gamma new');
    expect(typedIn(['alpha mine', 'beta new', 'gamma mine'])).toEqual({
      text: ['alpha mine', 'beta words', 'gamma mine'],
      approved: [keys[0], keys[2]],
    });
  });

  it('keeps a paragraph taken away where it stood when the person types on both sides of it', async () => {
    const { typedIn } = await reviewing('alpha words', 'gamma words');
    expect(typedIn(['alpha mine', 'gamma mine'])).toEqual({
      text: ['alpha mine', 'beta words', 'gamma mine'],
      approved: [],
    });
  });
});

describe('a new item in Edit mode', () => {
  it('has no text of the project, and the text the proposal gives it', async () => {
    const { open } = await fixture();
    const opened = await open();
    let added = '';
    await propose(opened, 'p', async (copy) => {
      added = await addDocument(copy, undefined);
      await saveParagraphs(copy, added, paragraphs('hello there'));
    });
    const { ours, proposed } = await proposedDocument(opened, 'p', added);
    expect(ours).toEqual([]);
    expect(proposed.map(({ text }) => text.map((piece) => piece.text).join(''))).toEqual([
      'hello there',
    ]);
  });
});

it('pairs the paragraphs of one list with themselves, and again as it kept them', () => {
  const list = paragraphs('one', 'two');
  expect(matched(list, list)).toEqual([0, 1]);
  expect(matched(list, list)).toEqual([0, 1]);
});
