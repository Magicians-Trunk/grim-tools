/**
 * Deny of a change that the person typed in: Remove entirely puts the old text back, and Keep only
 * current edits keeps the words that they typed on the old text. A change that they did not type in
 * is only denied.
 */
import { openDocument, saveParagraphs } from '../../test/open-project.ts';
import { compareProposal } from '../../test/proposing.ts';
import { paragraphsOf, proposingOver, wordsOf } from '../../test/typing-over.ts';
import { denyTyped, typedOf } from './proposal-deny.ts';
import { markTyped } from './proposal-marks.ts';
import { keptMarks } from './proposal-reading.ts';
import { applyDecided } from './proposals.ts';
import type { WrittenParagraph } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';

const WAS = ['Top.', 'The quick brown fox jumps.', 'The last line stays here.', 'End.'];
/** The proposal adds a paragraph, swaps a word in the next one, and adds words to the one after. */
const MAKES = [
  'Top.',
  'A new one.',
  'The quick red fox jumps.',
  'The last line stays here for good.',
  'End.',
];

/** The project with the proposal typed over as given, and the key of each change. */
async function typedOver(...typed: string[]) {
  return typedOverOf(WAS, MAKES, typed);
}

/** A project of other paragraphs, with a proposal that makes others of them, typed over as given. */
async function typedOverOf(was: string[], makes: string[], typed: string[]) {
  const over = await proposingOver(paragraphsOf(...was), paragraphsOf(...makes));
  const keys = (await compareProposal(over.opened, 'p')).changes.map(({ key }) => key);
  const { approved } = await over.type(paragraphsOf(...typed));
  return { over, keys, approved };
}

describe('Deny of a change typed in', () => {
  it('tells the changes typed in from the others', async () => {
    const { over, keys, approved } = await typedOver(
      ...MAKES.with(2, 'The quick long red fox jumps.'),
    );
    expect(approved).toHaveLength(1);
    expect(await typedOf(over.opened, 'p', keys)).toEqual(approved);
  });

  it('finds none typed in where the person typed nothing', async () => {
    const over = await proposingOver(paragraphsOf(...WAS), paragraphsOf(...MAKES));
    const { changes } = await compareProposal(over.opened, 'p');
    expect(
      await typedOf(
        over.opened,
        'p',
        changes.map(({ key }) => key),
      ),
    ).toEqual([]);
  });

  it.each([
    ['one that it changes', MAKES.with(2, 'The quick long red fox jumps.')],
    ['one that it adds', MAKES.with(1, 'A new long one.')],
    ['one that it adds words to', MAKES.with(3, 'The last line stays here mine for good.')],
  ])('Remove entirely puts the old text back, typed words too: %s', async (_which, typed) => {
    const { over, approved } = await typedOver(...typed);
    expect(await denyTyped(over.opened, 'p', approved, 'remove')).toEqual({
      saved: [over.first],
      undecided: [],
    });
    expect(await over.file()).toEqual(WAS);
    expect((await keptMarks(over.opened, 'p'))[approved[0]!]).toEqual({ mark: 'denied' });
    expect(await over.decided('denied')).toEqual({ left: false, file: WAS });
  });

  it.each([
    [
      'a word in one that it changes',
      MAKES.with(2, 'The quick long red fox jumps.'),
      WAS.with(1, 'The quick long brown fox jumps.'),
    ],
    [
      'a word in one that it adds words to',
      MAKES.with(3, 'Mine the last line stays here for good.'),
      WAS.with(2, 'Mine the last line stays here.'),
    ],
    ['a word in one that it adds', MAKES.with(1, 'A new long one.'), WAS.toSpliced(1, 0, 'long')],
    ['only a space in one that it adds', MAKES.with(1, 'A new  one.'), WAS],
    [
      'one that it adds taken out, and a word in the next',
      MAKES.toSpliced(1, 1).with(1, 'The quick long red fox jumps.'),
      WAS.with(1, 'The quick long brown fox jumps.'),
    ],
    [
      'a paragraph of their own beside it',
      MAKES.toSpliced(2, 0, 'All mine.'),
      WAS.toSpliced(1, 0, 'All mine.'),
    ],
    [
      'a paragraph of their own before one that they typed in',
      MAKES.toSpliced(1, 0, 'Mine alone here.').with(2, 'A new long one.'),
      WAS.toSpliced(1, 0, 'Mine alone here.', 'long'),
    ],
  ])('Keep only current edits keeps exactly the typed words: %s', async (_which, typed, kept) => {
    const { over, approved } = await typedOver(...typed);
    await denyTyped(over.opened, 'p', approved, 'keep');
    expect(await over.file()).toEqual(kept);
    expect(await over.decided('denied')).toEqual({ left: false, file: kept });
  });

  it.each([
    ['remove' as const, ['Top.', 'Alpha beta gamma.', 'End.']],
    ['keep' as const, ['Top.', 'Alpha beta gamma.', 'Mine.', 'End.']],
  ])('keeps the paragraph that a change puts its own in place of: %s', async (choice, kept) => {
    const was = ['Top.', 'Alpha beta gamma.', 'End.'];
    const makes = ['Top.', 'Delta epsilon zeta.', 'End.'];
    const { over, approved } = await typedOverOf(
      was,
      makes,
      makes.with(1, 'Delta epsilon zeta. Mine.'),
    );
    await denyTyped(over.opened, 'p', approved, choice);
    expect(await over.file()).toEqual(kept);
  });

  it('keeps the formatting and notes that the person typed in a paragraph that it adds', async () => {
    const link = { kind: 'address' as const, address: 'https://example.com' };
    const added: WrittenParagraph = {
      text: [
        { text: 'A new ' },
        { text: 'long', bold: true },
        { text: ' ' },
        { text: 'site', link },
        { text: ' one.' },
        { text: 'mine', note: 'annotation' },
      ],
    };
    const over = await proposingOver(paragraphsOf(...WAS), paragraphsOf(...MAKES));
    const { approved } = await over.type(paragraphsOf(...MAKES).with(1, added));
    await denyTyped(over.opened, 'p', approved, 'keep');
    const kept = await openDocument(over.opened, over.first);
    expect(kept.map(({ text }) => text)).toEqual([
      ...paragraphsOf(WAS[0]!).map(({ text }) => text),
      [
        { text: 'long', bold: true },
        { text: ' ' },
        { text: 'site', link },
        { text: 'mine', note: 'annotation' },
      ],
      ...paragraphsOf(...WAS.slice(1)).map(({ text }) => text),
    ]);
  });

  it('keeps each stretch of words typed in one piece of a paragraph that it adds, a space between', async () => {
    const { over, approved } = await typedOver(...MAKES.with(1, 'Mine A new long one.'));
    await denyTyped(over.opened, 'p', approved, 'keep');
    expect(await over.file()).toEqual(WAS.toSpliced(1, 0, 'Mine long'));
  });

  it("drops the proposal's own note from a paragraph that it adds, and keeps the typed words", async () => {
    const theirs = { text: 'theirs', note: 'annotation' as const };
    const added: WrittenParagraph = { text: [{ text: 'A new one.' }, theirs] };
    const over = await proposingOver(paragraphsOf(...WAS), paragraphsOf(...MAKES).with(1, added));
    const typed: WrittenParagraph = { text: [{ text: 'A new long one.' }, theirs] };
    const { approved } = await over.type(paragraphsOf(...MAKES).with(1, typed));
    await denyTyped(over.opened, 'p', approved, 'keep');
    const kept = await openDocument(over.opened, over.first);
    expect(kept.map(({ text }) => text)).toEqual(
      paragraphsOf(...WAS.toSpliced(1, 0, 'long')).map(({ text }) => text),
    );
  });

  it.each([
    ['typed over the word that it changes', 'The quick crimson fox jumps.'],
    ['typed right beside the word that it changes', 'The quick reds fox jumps.'],
  ])(
    'leaves a change undecided, and saves nothing, where the typed words touch its own: %s',
    async (_which, words) => {
      const { over, approved } = await typedOver(...MAKES.with(2, words));
      const before = await over.file();
      const marked = (await keptMarks(over.opened, 'p'))[approved[0]!];
      expect(await denyTyped(over.opened, 'p', approved, 'keep')).toEqual({
        saved: [],
        undecided: [{ key: approved[0], words, reason: 'touching' }],
      });
      expect(await over.file()).toEqual(before);
      expect((await keptMarks(over.opened, 'p'))[approved[0]!]).toEqual(marked);
      expect(marked).not.toHaveProperty('mark');
    },
  );

  it.each([
    [
      'one that it adds, typed back to its words',
      MAKES.with(1, 'A new long one.'),
      (file: string[]) => file.with(1, 'A new one.'),
      'A new one.',
    ],
    [
      'one that it changes, deleted',
      MAKES.with(2, 'The quick long red fox jumps.'),
      (file: string[]) => file.toSpliced(1, 1),
      'The quick red fox jumps.',
    ],
  ])(
    'leaves a change undecided, and saves nothing, where none of its paragraphs is in the file: %s',
    async (_which, typed, after, words) => {
      for (const choice of ['remove', 'keep'] as const) {
        const { over, approved } = await typedOver(...typed);
        const file = after(await over.file());
        await saveParagraphs(over.opened, over.first, paragraphsOf(...file));
        expect(await denyTyped(over.opened, 'p', approved, choice)).toEqual({
          saved: [],
          undecided: [{ key: approved[0], words, reason: 'missing' }],
        });
        expect(await over.file()).toEqual(file);
        expect((await keptMarks(over.opened, 'p'))[approved[0]!]).not.toHaveProperty('mark');
      }
    },
  );

  it.each([
    ['remove' as const, WAS],
    [
      'keep' as const,
      WAS.with(1, 'The quick long brown fox jumps.').with(2, 'Mine the last line stays here.'),
    ],
  ])('denies two changes typed in, in one document, in one call: %s', async (choice, kept) => {
    const { over, approved } = await typedOver(
      ...MAKES.with(2, 'The quick long red fox jumps.').with(
        3,
        'Mine the last line stays here for good.',
      ),
    );
    expect(approved).toHaveLength(2);
    expect(await denyTyped(over.opened, 'p', approved, choice)).toEqual({
      saved: [over.first],
      undecided: [],
    });
    expect(await over.file()).toEqual(kept);
    const marks = await keptMarks(over.opened, 'p');
    expect(approved.map((key) => marks[key])).toEqual(approved.map(() => ({ mark: 'denied' })));
    expect(await over.decided('denied')).toEqual({ left: false, file: kept });
  });

  it('Remove entirely keeps a paragraph of their own beside the change, where they typed it', async () => {
    const { over, approved } = await typedOver(
      ...MAKES.with(2, 'The quick long red fox jumps.').toSpliced(2, 0, 'All mine.'),
    );
    await denyTyped(over.opened, 'p', approved, 'remove');
    expect(await over.file()).toEqual(WAS.toSpliced(1, 0, 'All mine.'));
    expect(await over.decided('denied')).toEqual({
      left: false,
      file: WAS.toSpliced(1, 0, 'All mine.'),
    });
  });

  it('holds once the project is opened again', async () => {
    const { over, approved } = await typedOver(...MAKES.with(2, 'The quick long red fox jumps.'));
    const { again, blobs } = await over.reopened();
    expect(await typedOf(again, 'p', approved)).toEqual(approved);
    await denyTyped(again, 'p', approved, 'keep', blobs);
    const words = wordsOf(await openDocument(again, over.first));
    expect(words).toEqual(WAS.with(1, 'The quick long brown fox jumps.'));
  });

  it('only denies a change typed in no longer, or that shows no more', async () => {
    const { over, keys, approved } = await typedOver(
      ...MAKES.with(2, 'The quick long red fox jumps.'),
    );
    const others = keys.filter((key) => !approved.includes(key));
    await markTyped(over.opened, 'p', ['gone'], false);
    expect(await denyTyped(over.opened, 'p', [...others, 'gone'], 'remove')).toEqual({
      saved: [],
      undecided: [],
    });
    expect(await over.file()).toEqual(WAS.with(1, 'The quick long red fox jumps.'));
    const marks = await keptMarks(over.opened, 'p');
    expect(others.map((key) => marks[key])).toEqual(others.map(() => ({ mark: 'denied' })));
    // The project holds the change typed in already, so Apply makes nothing, and the proposal goes.
    expect(await applyDecided(over.opened, ['p'])).toMatchObject({ made: [], left: false });
    expect(await over.file()).toEqual(WAS.with(1, 'The quick long red fox jumps.'));
  });
});
