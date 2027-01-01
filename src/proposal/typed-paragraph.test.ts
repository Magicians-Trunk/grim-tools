/**
 * A word typed over a proposal that changes several paragraphs in a row: only the paragraph that it is
 * in goes into the project, and every other change there is still to decide.
 */
import { compareProposal } from '../../test/proposing.ts';
import { wordsIn } from '../../test/typing-cases.ts';
import { paragraphsOf, proposingOver, wordsOf } from '../../test/typing-over.ts';
import { linesWith } from './paragraph-parts.ts';
import { markProposal, markTyped, stepTyped } from './proposal-marks.ts';
import { settleShared } from './proposal-shared.ts';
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

/** A text with a word typed in one of its paragraphs, at its start, middle or end. */
function typedIn(texts: string[], paragraph: number, where: 'start' | 'middle' | 'end') {
  const words = texts[paragraph]!.split(' ');
  const at = { start: 0, middle: Math.floor(words.length / 2), end: words.length }[where];
  return texts.with(paragraph, words.toSpliced(at, 0, 'mine').join(' '));
}

const PLACES = (['start', 'middle', 'end'] as const).map((where) => ({ where }));

describe.each(PLACES)(
  'a word typed at the $where of one of three changes in a row',
  ({ where }) => {
    it.each([
      [1, ([, added, , ,]: string[]) => ['Top.', added, WAS[1], WAS[2], 'End.']],
      [2, ([, , changed, ,]: string[]) => ['Top.', changed, WAS[2], 'End.']],
      [3, ([, , , longer]: string[]) => ['Top.', WAS[1], longer, 'End.']],
    ])('writes paragraph %i alone, and leaves the others to decide', async (paragraph, kept) => {
      const over = await proposingOver(paragraphsOf(...WAS), paragraphsOf(...MAKES));
      const typed = typedIn(MAKES, paragraph, where);
      const { approved } = await over.type(paragraphsOf(...typed));
      expect(approved).toHaveLength(1);
      expect(await over.file()).toEqual(kept(typed));
      expect(wordsOf((await over.shown()).proposed)).toEqual(typed);
      expect((await over.decided('denied')).file).toEqual(kept(typed));
      expect(await over.decided('approved')).toEqual({ left: false, file: typed });
    });
  },
);

const TOP = 'Top of it all.';
const [ONE, TWO, THREE] = ['Alpha beta gamma.', 'Delta epsilon zeta.', 'Eta theta iota.'];

/**
 * What the project's paragraphs are, what the proposal makes of them, what the person typed, the file
 * then, and the file once each change is approved. A denial leaves the file as it is.
 */
interface Case {
  name: string;
  was: string[];
  makes: string[];
  typed: string[];
  file: string[];
}

const CASES: Case[] = [
  {
    name: 'the first of two paragraphs that it adds',
    was: [TOP],
    makes: [TOP, ONE, TWO],
    typed: [TOP, `${ONE} Mine.`, TWO],
    file: [TOP, `${ONE} Mine.`],
  },
  {
    name: 'the second of two that it adds',
    was: [TOP],
    makes: [TOP, ONE, TWO],
    typed: [TOP, ONE, `${TWO} Mine.`],
    file: [TOP, `${TWO} Mine.`],
  },
  {
    name: 'the middle of three that it adds, written anew',
    was: [TOP],
    makes: [TOP, ONE, TWO, THREE],
    typed: [TOP, ONE, 'Other words altogether.', THREE],
    file: [TOP, 'Other words altogether.'],
  },
  {
    name: 'the first and last of three that it adds, written anew',
    was: [TOP],
    makes: [TOP, ONE, TWO, THREE],
    typed: [TOP, 'Some other words.', TWO, 'And more of them.'],
    file: [TOP, 'Some other words.', 'And more of them.'],
  },
  {
    name: 'one that it puts in place of another',
    was: [TOP, ONE, 'End.'],
    makes: [TOP, TWO, 'End.'],
    typed: [TOP, `${TWO} Mine.`, 'End.'],
    file: [TOP, ONE, `${TWO} Mine.`, 'End.'],
  },
  {
    name: 'the one after a paragraph that it takes away',
    was: [TOP, ONE, TWO],
    makes: [TOP, `${TWO} Kappa.`],
    typed: [TOP, `${TWO} Kappa. Mine.`],
    file: [TOP, ONE, `${TWO} Kappa. Mine.`],
  },
  {
    name: 'both sides of one that it takes away',
    was: [TOP, ONE, TWO],
    makes: [TOP, TWO],
    typed: [`${TOP} Mine.`, `${TWO} Too.`],
    file: [`${TOP} Mine.`, ONE, `${TWO} Too.`],
  },
  {
    name: 'the first part of one that it splits',
    was: [TOP, `${ONE} ${TWO}`, 'End.'],
    makes: [TOP, ONE, TWO, 'End.'],
    typed: [TOP, `${ONE} Mine.`, TWO, 'End.'],
    file: [TOP, `${ONE} Mine.`, TWO, 'End.'],
  },
  {
    name: 'the last part of one that it splits, beside a paragraph that it adds',
    was: [TOP, `${ONE} ${TWO}`, 'End.'],
    makes: [TOP, ONE, TWO, THREE, 'End.'],
    typed: [TOP, ONE, `${TWO} Mine.`, THREE, 'End.'],
    file: [TOP, ONE, `${TWO} Mine.`, 'End.'],
  },
  {
    name: 'two that it joins',
    was: [TOP, ONE, TWO, 'End.'],
    makes: [TOP, `${ONE} ${TWO}`, 'End.'],
    typed: [TOP, `${ONE} Mine. ${TWO}`, 'End.'],
    file: [TOP, `${ONE} Mine. ${TWO}`, 'End.'],
  },
  {
    name: 'two that it joins, before a paragraph that it adds',
    was: [TOP, ONE, TWO, 'End.'],
    makes: [TOP, `${ONE} ${TWO}`, THREE, 'End.'],
    typed: [TOP, `${ONE} ${TWO} Mine.`, THREE, 'End.'],
    file: [TOP, `${ONE} ${TWO} Mine.`, 'End.'],
  },
  {
    name: 'three that it joins',
    was: [TOP, ONE, TWO, THREE, 'End.'],
    makes: [TOP, `${ONE} ${TWO} ${THREE}`, 'End.'],
    typed: [TOP, `${ONE} ${TWO} Mine. ${THREE}`, 'End.'],
    file: [TOP, `${ONE} ${TWO} Mine. ${THREE}`, 'End.'],
  },
  {
    name: 'one that it moves, which stands once',
    was: [TOP, ONE, TWO, THREE, 'End.'],
    makes: [TOP, TWO, THREE, ONE, 'End.'],
    typed: [TOP, TWO, THREE, `${ONE} Mine.`, 'End.'],
    file: [TOP, TWO, THREE, `${ONE} Mine.`, 'End.'],
  },
];

describe('a word typed in one paragraph of a proposal', () => {
  it.each(CASES)(
    'goes in with that paragraph alone: $name',
    async ({ was, makes, typed, file }) => {
      const over = await proposingOver(paragraphsOf(...was), paragraphsOf(...makes));
      await over.type(paragraphsOf(...typed));
      expect(await over.file()).toEqual(file);
      expect(wordsOf((await over.shown()).proposed)).toEqual(typed);
      expect((await over.decided('denied')).file).toEqual(file);
      expect(await over.decided('approved')).toEqual({ left: false, file: typed });
    },
  );

  it('leaves a paragraph that it puts in place of another to take away, beside the typed one', async () => {
    const over = await proposingOver(
      paragraphsOf(TOP, ONE, 'End.'),
      paragraphsOf(TOP, TWO, 'End.'),
    );
    await over.type(paragraphsOf(TOP, `${TWO} Mine.`, 'End.'));
    const { lines, changes } = await over.shown();
    expect(lines.map(({ kind }) => kind)).toEqual(['same', 'removed', 'same', 'same']);
    expect(changes.map(({ lines: covered }) => [covered!.from, covered!.to])).toEqual([[1, 3]]);
  });
});

/** Typing after which a paragraph stands in another order in the file than in the project. */
const ONCE = [
  {
    name: 'two that the person joins, beside one that it moves',
    was: [
      'old1 old2 old3 old4 old5 old6 old7 old8',
      '',
      'old9 old10 old11 old12 old13 old14 old15',
      'old16 old17 old18 old19 old20 old21 old22 old23',
      'old24 old25 old26 old27 old28 old29 old30',
      'end36 end37 end38 end39',
    ],
    makes: [
      'old1 old2 old3 old4 old5 old6 old7 old8',
      'old9 old10 old11 old12 old13 old14 old15',
      'old16 old17 old18 old19 old20 old21 old22 old23 new31',
      'old24',
      'old25 old26 old27 old28 old29 old30',
      '',
      'end36 end37 end38 end39',
    ],
    typed: [
      'old1 old2 old3 old4 old5 old6 old7 old8',
      'old9 old10 old11 old12 old13 old14 old15 mine32',
      'mine33 mine34',
      'mine35',
      'old16 old17 old18 old19 old20 old21 old22 old23 new31',
      'old24 old25 old26 old27 old28 old29 old30',
      'end36 end37 end38 end39',
    ],
  },
  {
    name: 'parts that the person joins again, beside one that it moves',
    was: [
      '',
      'old1 old2 old3 old4 old5 old6 old7',
      'old8 old9 old10 old11',
      'old12 old13 old14 old15 old16 old17',
      'end23 end24 end25 end26',
    ],
    makes: [
      'old1 old2 old3 old4 old5 old6 old7',
      'old8 new18 old10 old11',
      'old12 old13 old14 old15',
      'old16 old17',
      '',
      'end23 end24 end25 end26',
    ],
    typed: [
      'old1 old2 old3 old4 old5 old6 old7',
      'old8 new18 old10 old11 old12 old13 old14 old15',
      'old16 old17',
      'mine19',
      'mine20 mine21',
      'mine22',
      'end23 end24 end25 end26',
    ],
  },
  {
    name: 'one that it only moves the others around',
    was: [
      'old1 old2 old3 old4 old5 old6 old7',
      'old8 old9 old10 old11 old12 old13',
      '',
      'old14 old15 old16 old17',
      'old18 old19 old20 old21 old22',
      'end23 end24 end25 end26',
    ],
    makes: [
      'old1 old2 old3 old4 old5 old6 old7',
      '',
      'old14 old15 old16',
      'old17',
      'old18 old19 old20 old21 old22',
      'old8 old9 old10 old11 old12 old13',
      'end23 end24 end25 end26',
    ],
    typed: [
      'old1 old2 old3 old4 old5 old6 old7',
      'old14 old15 old16 old17',
      'old18 old19 old20 old21 old22',
      'old8 old9 old10 old11 old12 old13',
      'end23 end24 end25 end26',
    ],
  },
];

describe('a paragraph that stands in another place once the person typed beside it', () => {
  it.each(ONCE)('shows once after the project is opened again: $name', async (made) => {
    const over = await proposingOver(paragraphsOf(...made.was), paragraphsOf(...made.makes));
    await over.type(paragraphsOf(...made.typed));
    const file = await over.file();
    const words = wordsIn(made.typed).toSorted();
    expect(wordsIn(wordsOf((await over.shown()).proposed)).toSorted()).toEqual(words);
    expect((await over.decided('denied')).file).toEqual(file);
    expect(wordsIn((await over.decided('approved')).file).toSorted()).toEqual(words);
  });
});

const ROW = [TOP, ONE, TWO, THREE, 'End.'];

describe('typing over more than one paragraph that a proposal adds', () => {
  it.each([
    [
      'a Return in one',
      [TOP, ONE, 'Delta epsilon', ' zeta.', THREE, 'End.'],
      ['Delta epsilon', ' zeta.'],
    ],
    ['a Backspace that joins two', [TOP, `${ONE}${TWO}`, THREE, 'End.'], [`${ONE}${TWO}`]],
    [
      'a paste in one',
      [TOP, ONE, 'Delta P', 'Q', 'R zeta.', THREE, 'End.'],
      ['Delta P', 'Q', 'R zeta.'],
    ],
    ['a selection over two', [TOP, ONE, 'Delta mine iota.', 'End.'], ['Delta mine iota.']],
    ['a cut of one', [TOP, ONE, THREE, 'End.'], []],
  ])('writes only those: %s', async (_what, typed, kept) => {
    const over = await proposingOver(paragraphsOf(TOP, 'End.'), paragraphsOf(...ROW));
    await over.type(paragraphsOf(...typed));
    expect(await over.file()).toEqual([TOP, ...kept, 'End.']);
    expect(wordsOf((await over.shown()).proposed)).toEqual(typed);
    expect((await over.decided('denied')).file).toEqual([TOP, ...kept, 'End.']);
    expect((await over.decided('approved')).file).toEqual(typed);
  });

  it('keeps one between a Return and a word typed in its place', async () => {
    const over = await proposingOver(paragraphsOf(TOP, 'End.'), paragraphsOf(...ROW));
    const typed = [TOP, 'Alpha', ' beta gamma.', TWO, `${THREE} Mine.`, 'End.'];
    await over.type(paragraphsOf(...typed));
    expect(await over.file()).toEqual(typed.toSpliced(3, 1));
    expect(wordsOf((await over.shown()).proposed).toSorted()).toEqual(typed.toSorted());
  });

  it('writes a new paragraph alone where the person adds it between two changes', async () => {
    const over = await proposingOver(paragraphsOf(...WAS), paragraphsOf(...MAKES));
    const { approved } = await over.type(paragraphsOf(...MAKES.toSpliced(3, 0, 'Mine.')));
    expect(approved).toEqual([]);
    expect(await over.file()).toEqual(WAS.toSpliced(2, 0, 'Mine.'));
  });

  it('goes on in another paragraph of the change after a save', async () => {
    const over = await proposingOver(paragraphsOf(TOP, 'End.'), paragraphsOf(...ROW));
    const once = ROW.with(2, `${TWO} Mine.`);
    const {
      approved: [key],
    } = await over.type(paragraphsOf(...once));
    const twice = once.with(3, `${THREE} Too.`);
    expect((await over.type(paragraphsOf(...twice))).approved).toEqual([key]);
    expect(await over.file()).toEqual([TOP, `${TWO} Mine.`, `${THREE} Too.`, 'End.']);
    expect(wordsOf((await over.shown()).proposed)).toEqual(twice);
    expect((await over.decided('approved')).file).toEqual(twice);
  });
});

/** A row of a table, a cell for each text. */
const row = (at: number, ...texts: string[]): WrittenParagraph[] =>
  texts.map((text, column) => ({
    text: [{ text }],
    cell: { table: 0, row: at, column, part: 0 },
  }));
const HEAD = row(0, 'Name of the boat', 'Size of the boat');

describe('a table in the row', () => {
  it('takes the typed cell alone where the proposal only changes words in its cells', async () => {
    const table = (one: string, other: string) => [
      ...paragraphsOf(TOP),
      ...HEAD,
      ...row(1, one, other),
      ...paragraphsOf('End.'),
    ];
    const over = await proposingOver(
      table('The old small boat', 'Two long oars'),
      table('The new small boat', 'Two long red oars'),
    );
    await over.type(
      (await over.proposed()).with(3, { ...row(1, 'The new small boat of mine')[0]! }),
    );
    expect(await over.file()).toEqual(
      wordsOf(table('The new small boat of mine', 'Two long oars')),
    );
    expect((await over.decided('approved')).file).toEqual(
      wordsOf(table('The new small boat of mine', 'Two long red oars')),
    );
  });

  it('goes in whole where the proposal adds a row to it, and a paragraph beside it stays out', async () => {
    const was = [
      ...paragraphsOf(TOP),
      ...HEAD,
      ...row(1, 'Gull', 'Small'),
      ...paragraphsOf('End.'),
    ];
    const makes = [
      ...paragraphsOf(TOP, 'A new one.'),
      ...HEAD,
      ...row(1, 'Gull', 'Small'),
      ...row(2, 'Tern', 'Large'),
      ...paragraphsOf('End.'),
    ];
    const over = await proposingOver(was, makes);
    const typed = (await over.proposed()).with(6, row(2, 'Tern mine')[0]!);
    await over.type(typed);
    expect(await over.file()).toEqual(wordsOf(typed.toSpliced(1, 1)));
    expect((await over.decided('denied')).file).toEqual(wordsOf(typed.toSpliced(1, 1)));
    expect((await over.decided('approved')).file).toEqual(wordsOf(typed));
  });

  it('stays as the project has it where the person types beside one that the proposal adds a row to', async () => {
    const was = [...paragraphsOf(TOP), ...HEAD];
    const makes = [...paragraphsOf(TOP, 'A new one.'), ...HEAD, ...row(1, 'Tern', 'Large')];
    const over = await proposingOver(was, makes);
    await over.type((await over.proposed()).with(1, paragraphsOf('A new one of mine.')[0]!));
    expect(await over.file()).toEqual([TOP, 'A new one of mine.', ...wordsOf(HEAD)]);
    expect((await over.decided('approved')).file).toEqual([
      TOP,
      'A new one of mine.',
      ...wordsOf([...HEAD, ...row(1, 'Tern', 'Large')]),
    ]);
  });

  it('keeps the words of its cells where the person adds a row over them', async () => {
    const table = (word: string) => [
      ...paragraphsOf(TOP),
      ...HEAD,
      ...row(1, `Gull ${word} bird`, 'Small'),
    ];
    const over = await proposingOver(table('sea'), table('lake'));
    const proposed = await over.proposed();
    const last = proposed.slice(3).map((each) => ({ ...each, cell: { ...each.cell!, row: 2 } }));
    const { approved } = await over.type([
      ...proposed.slice(0, 3),
      ...row(1, 'Auk', 'Tiny'),
      ...last,
    ]);
    expect(approved).toEqual([]);
    expect(await over.file()).toEqual(
      wordsOf([
        ...paragraphsOf(TOP),
        ...HEAD,
        ...row(1, 'Auk', 'Tiny'),
        ...row(2, 'Gull sea bird', 'Small'),
      ]),
    );
  });

  it('goes in whole with a row that the person adds to one of another shape', async () => {
    const over = await proposingOver(
      [...paragraphsOf(TOP), ...HEAD],
      [...paragraphsOf(TOP), ...HEAD, ...row(1, 'Gull', 'Small')],
    );
    const typed = [...(await over.proposed()), ...row(2, 'Auk', 'Tiny')];
    await over.type(typed);
    expect(await over.file()).toEqual(wordsOf(typed));
  });
});

/** An item of a bulleted list. */
const item = (text: string): WrittenParagraph => ({
  text: [{ text }],
  list: { ordered: false, level: 0 },
});

const noted = (words: string, text: string): WrittenParagraph => ({
  text: [{ text: words }, { text, note: 'footnote' }],
});
describe('lists and notes in the row', () => {
  it('stay as the project and the proposal have them', async () => {
    const was = [item('Bring the old map.'), item('Bring the rope.')];
    const makes = [
      item('Bring the new map.'),
      item('Bring the tent.'),
      item('Bring the long rope.'),
    ];
    const over = await proposingOver(was, makes);
    await over.type(makes.with(1, item('Bring the tent too.')));
    expect(await over.file()).toEqual([
      'Bring the old map.',
      'Bring the tent too.',
      'Bring the rope.',
    ]);
    const { proposed } = await over.shown();
    expect(proposed.map(({ list }) => list)).toEqual(makes.map(({ list }) => list));
    expect((await over.decided('approved')).file).toEqual([
      'Bring the new map.',
      'Bring the tent too.',
      'Bring the long rope.',
    ]);
  });

  it('keeps a footnote in the text with the paragraph that it is in', async () => {
    const was = [
      ...paragraphsOf(TOP),
      noted('A river runs here.', 'Seen once.'),
      ...paragraphsOf('A hill.'),
    ];
    const makes = [
      ...paragraphsOf(TOP),
      noted('A wide river runs here.', 'Seen once.'),
      ...paragraphsOf('A new one.'),
      ...paragraphsOf('A green hill.'),
    ];
    const over = await proposingOver(was, makes);
    const proposed = await over.proposed();
    const owned = await over.type(proposed.with(2, paragraphsOf('A new one of mine.')[0]!));
    expect(owned.paragraphs[1]!.text).toContainEqual({ text: 'Seen once.', note: 'footnote' });
    expect(await over.file()).toEqual([TOP, 'A river runs here.', 'A new one of mine.', 'A hill.']);
    expect((await over.decided('approved')).file).toEqual([
      TOP,
      'A wide river runs here.',
      'A new one of mine.',
      'A green hill.',
    ]);
  });
});

describe('a new paragraph that the person types after one that the proposal moves', () => {
  it('stays after it where the file keeps it', async () => {
    const [first, second] = ['Alpha beta gamma delta.', 'Epsilon zeta eta theta.'];
    const over = await proposingOver(
      paragraphsOf(first, '', second, 'End.'),
      paragraphsOf(first, second, '', 'Nu xi omicron.', 'End.'),
    );
    await over.type(paragraphsOf(first, second, 'Mine.', '', 'Nu xi omicron.', 'End.'));
    expect(await over.file()).toEqual([first, '', second, 'Mine.', 'End.']);
  });
});

describe('the changes of a paragraph that a proposal splits or joins', () => {
  const [one, two] = ['Alpha beta gamma delta epsilon.', 'Zeta eta theta iota kappa.'];
  const splitting = () =>
    proposingOver(
      paragraphsOf('Top.', `${one} ${two}`, 'End.'),
      paragraphsOf('Top.', one, two, 'New one here.', 'End.'),
    );

  it('go with each other, and wait while the person decides them one way and the other', async () => {
    const over = await splitting();
    const { changes } = await compareProposal(over.opened, 'p');
    const [part, ...others] = changes;
    expect(part!.together).toEqual(
      expect.arrayContaining(others.slice(0, 1).map(({ key }) => key)),
    );
    await markProposal(over.opened, 'p', [part!.key], 'approved');
    await markProposal(over.opened, 'p', part!.together!, 'denied');
    expect((await applyDecided(over.opened, ['p'])).left).toBe(true);
    expect(await over.file()).toEqual(['Top.', `${one} ${two}`, 'End.']);
  });

  it('go in together once the person decides them alike', async () => {
    const over = await splitting();
    const { changes } = await compareProposal(over.opened, 'p');
    await markProposal(over.opened, 'p', [changes[0]!.key, ...changes[0]!.together!], 'approved');
    await applyDecided(over.opened, ['p']);
    expect(await over.file()).toEqual(['Top.', one, two, 'New one here.', 'End.']);
  });
});

describe('the mark of a change that the person typed over in part', () => {
  it('names the paragraphs, and steps back and on by those of each typing', async () => {
    const over = await proposingOver(paragraphsOf(TOP), paragraphsOf(TOP, ONE, TWO, THREE));
    const {
      approved: [key],
      places,
    } = await over.type(paragraphsOf(TOP, ONE, `${TWO} Mine.`, THREE));
    const { opened } = over;
    expect(places).toEqual({ [key!]: [1] });
    const marksNow = async () => {
      const file = [...opened.files.all().keys()].find((each) => each.endsWith('p.marks.json'))!;
      return JSON.parse(new TextDecoder().decode(await opened.files.promises.readFile(file)))[key!];
    };
    expect(await marksNow()).toEqual({ typed: [1] });
    const [first] = await markTyped(opened, 'p', [key!], false, { [key!]: [0] });
    const [second] = await markTyped(opened, 'p', [key!], false, { [key!]: [2] });
    expect(await marksNow()).toEqual({ typed: [0, 1, 2] });
    const back = await stepTyped(opened, [first!]);
    expect(await marksNow()).toEqual({ typed: [1, 2] });
    await stepTyped(opened, [second!]);
    expect(await marksNow()).toEqual({ typed: [1] });
    await stepTyped(opened, back);
    expect(await marksNow()).toEqual({ typed: [0, 1] });
  });

  it('stays off a change where the person typed in a paragraph of their own beside it', async () => {
    const { opened } = await proposingOver(paragraphsOf(TOP), paragraphsOf(TOP, ONE, TWO));
    expect(await markTyped(opened, 'p', ['k'], true, { k: [] })).toEqual([]);
  });

  it('is of the whole change where another proposal changes a paragraph that the person typed beside', async () => {
    const { opened, first } = await proposingOver(paragraphsOf(TOP), paragraphsOf(TOP, ONE, TWO));
    await settleShared(opened, [
      { proposal: 'p', key: 'k', item: first, mark: 'approved', places: [] },
    ]);
    expect(await markTyped(opened, 'p', ['k'], false, { k: [0] })).toEqual([]);
  });
});

/** A paragraph of either side of a comparison. */
const read = (text: string) => ({ paragraph: 0, text: [{ text }] });

describe('the lines that go into the project together', () => {
  it('are no more than the line itself where a paragraph only has a few words of one that goes', () => {
    const long = 'The harbor of the old town lies under the hill beside the long stone wall.';
    const lines = [
      { kind: 'removed' as const, was: read(long) },
      { kind: 'added' as const, now: read('old town') },
    ];
    expect([...linesWith(lines, [1])]).toEqual([1]);
  });
});

it('approves the changes tied to one that the person typed over, and types over none of them', async () => {
  const { opened } = await proposingOver(paragraphsOf(...WAS), paragraphsOf(...MAKES));
  const steps = await markTyped(opened, 'p', ['one'], true, {}, ['tied']);
  expect(steps.map(({ key, is }) => [key, is])).toEqual([
    ['one', { mark: 'approved', typed: true }],
    ['tied', { mark: 'approved' }],
  ]);
});
