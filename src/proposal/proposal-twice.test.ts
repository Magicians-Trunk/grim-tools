import { saveNoted } from '../../test/open-project.ts';
/**
 * A proposal whose words the project holds already, as the person typed over them: it offers them no
 * more, and the mark of each change stays on that change.
 */
import { isThere } from '../../test/is-there.ts';
import {
  memoryProject,
  openDocument,
  openProject,
  saveDetails,
  saveParagraphs,
} from '../../test/open-project.ts';
import { compareProposal, propose, proposedDocument } from '../../test/proposing.ts';
import { PROPOSALS, inWindow } from '../grimspec/kept-files.ts';
import type { OpenProject } from './open-project.ts';
import { ownedText } from './owned-text.ts';
import { blobName } from './patch-write.ts';
import { markProposal, markTyped, stepTyped } from './proposal-marks.ts';
import { settleShared } from './proposal-shared.ts';
import { documentChanges } from './proposal-changes.ts';
import { applyDecided, countProposal, listProposals, proposalOver } from './proposals.ts';
import { memoryFiles } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';

/** Paragraphs as the app reads them: a blank one has no text. */
const paragraphs = (...texts: string[]) =>
  texts.map((text) => ({ text: text === '' ? [] : [{ text }] }));

const wordsOf = (text: Awaited<ReturnType<typeof openDocument>>) =>
  text.map((paragraph) => paragraph.text.map((piece) => piece.text).join(''));

const RIVER = 'This page is about the river and its boats.';
const CLOSING = ' A closing thought one.';

/** A project whose First holds some paragraphs, with a proposal, p, that makes others of them. */
async function proposing(
  was: string[],
  proposed: string[],
  more: (copy: OpenProject, first: string) => unknown = () => {},
) {
  const { dir, files, id } = await memoryProject({
    items: [{ key: 'first', title: 'First', text: 'one' }],
  });
  const opened = await openProject(memoryFiles([...files.all()]), dir);
  const first = id('first');
  await saveParagraphs(opened, first, paragraphs(...was));
  await propose(opened, 'p', async (copy) => {
    await saveParagraphs(copy, first, paragraphs(...proposed));
    await more(copy, first);
  });
  // The proposal's base is the project as the list first reads it.
  await listProposals(opened);
  const base = new Map(opened.files.all());
  return { opened, first, base };
}

type Proposing = Awaited<ReturnType<typeof proposing>>;

/** The files that the proposal starts from, as git gives them to a window that opens the project. */
async function blobsIn({ base }: Pick<Proposing, 'base'>, opened: OpenProject) {
  const { needs } = (await listProposals(opened))[0]!;
  return [...base.values()].flatMap((bytes): [string, Uint8Array][] => {
    const need = needs.find((each) => blobName(bytes).startsWith(each));
    return need === undefined ? [] : [[need, bytes]];
  });
}

/** Types over the proposal in First, as Edit and Markdown mode do, and gives the changes it reached. */
async function typeOver({ opened, first }: Proposing, typed: string[], approve = false) {
  const { ours, proposed, lines, changes } = await proposedDocument(opened, 'p', first);
  const owned = ownedText(ours, proposed, paragraphs(...typed), lines, changes);
  await saveParagraphs(opened, first, owned.paragraphs);
  await markTyped(opened, 'p', owned.approved, approve);
  return owned.approved;
}

const keysOf = async (opened: OpenProject, blobs: [string, Uint8Array][] = []) =>
  (await compareProposal(opened, 'p', blobs)).changes.map(({ key }) => key);

const hasPatch = ({ project, files }: OpenProject) =>
  isThere(files.promises, inWindow(project.dir, `${PROPOSALS}/p.patch`));

/** A project opened again from what its files hold. */
const reopened = ({ project, files }: OpenProject) =>
  openProject(memoryFiles([...files.all()]), project.dir);

const SHAPES: [string, string[], string[], string[]][] = [
  [
    'at the end',
    [RIVER],
    [`${RIVER}${CLOSING}`],
    [`This page is about the wide river and its boats.${CLOSING}`],
  ],
  [
    'at the start',
    [RIVER],
    [`Hello all. ${RIVER}`],
    ['Hello all. This page is about the wide river and its boats.'],
  ],
  [
    'in the middle',
    [RIVER],
    ['This page is about the old river and its boats.'],
    ['This big page is about the old river and its boats.'],
  ],
  ['taken out', [RIVER], ['This page is about the river.'], ['This big page is about the river.']],
  [
    'changed',
    [RIVER],
    ['This page is about the sea and its boats.'],
    ['This big page is about the sea and its boats.'],
  ],
];

describe('words that the proposal has and the project holds, as the person typed beside them', () => {
  it.each(SHAPES)('are offered no more: %s', async (_where, was, proposed, typed) => {
    const made = await proposing(was, proposed);
    const { opened, first } = made;
    const [key] = await keysOf(opened);
    await markProposal(opened, 'p', [key!], 'approved');
    await typeOver(made, typed);
    expect(await countProposal(opened, 'p')).toBe(0);
    const shown = await proposedDocument(opened, 'p', first);
    expect(wordsOf(shown.proposed)).toEqual(typed);
    const { changes, marks } = await compareProposal(opened, 'p');
    expect([changes, marks]).toEqual([[], { [key!]: 'approved' }]);
    const again = await reopened(opened);
    const blobs = await blobsIn(made, again);
    expect(await keysOf(again, blobs)).toEqual([]);
    const { subjects, left, files } = await applyDecided(again, ['p'], blobs);
    expect([subjects, left, await hasPatch(again)]).toEqual([['p'], false, false]);
    expect(files).toContain(`Files/Data/${first}/content.rtf`);
    expect(wordsOf(await openDocument(again, first))).toEqual(typed);
  });
});

describe('a paragraph that the proposal adds after a blank one', () => {
  it('stays out of the project as the person types elsewhere, and is applied once', async () => {
    const proposed = [RIVER, '', 'New one.', '', 'Next.'];
    const made = await proposing([RIVER, '', 'Next.'], proposed);
    const { opened, first } = made;
    const typed = 'This page is about the wide river and its boats.';
    expect(await typeOver(made, [typed, ...proposed.slice(1)])).toEqual([]);
    expect(wordsOf(await openDocument(opened, first))).toEqual([typed, '', 'Next.']);
    expect(await countProposal(opened, 'p')).toBe(1);
    await markProposal(opened, 'p', await keysOf(opened), 'approved');
    expect((await applyDecided(opened, ['p'])).left).toBe(false);
    expect(wordsOf(await openDocument(opened, first))).toEqual([typed, ...proposed.slice(1)]);
  });
});

describe('the mark of a change', () => {
  it('stays on it while the person types in its paragraph with the proposal off, and it applies once', async () => {
    const { opened, first } = await proposing(
      [RIVER, 'Next.'],
      [`${RIVER}${CLOSING}`, 'Next one.'],
    );
    const [closing, next] = await keysOf(opened);
    await markProposal(opened, 'p', [closing!], 'approved');
    await saveParagraphs(
      opened,
      first,
      paragraphs('This wide page is about the river and its boats.', 'Next.'),
    );
    const { changes, marks } = await compareProposal(opened, 'p');
    expect([changes.map(({ key }) => key), marks]).toEqual([
      [closing, next],
      { [closing!]: 'approved' },
    ]);
    expect((await applyDecided(opened, ['p'])).left).toBe(true);
    expect(wordsOf(await openDocument(opened, first))).toEqual([
      `This wide page is about the river and its boats.${CLOSING}`,
      'Next.',
    ]);
    expect(await keysOf(opened)).toEqual([next]);
  });

  it('stays off a change that makes the same words elsewhere', async () => {
    const made = await proposing(
      [RIVER, 'Between.', RIVER],
      [`${RIVER}${CLOSING}`, 'Between.', `${RIVER}${CLOSING}`],
    );
    const { opened, first } = made;
    const [one, other] = await keysOf(opened);
    const typed = `This page is about the wide river and its boats.${CLOSING}`;
    await typeOver(made, [typed, 'Between.', `${RIVER}${CLOSING}`], true);
    const { changes, marks } = await compareProposal(opened, 'p');
    expect([changes.map(({ key }) => key), marks]).toEqual([[other], { [one!]: 'approved' }]);
    expect((await applyDecided(opened, ['p'])).left).toBe(true);
    expect(wordsOf(await openDocument(opened, first))).toEqual([typed, 'Between.', RIVER]);
    expect((await compareProposal(opened, 'p')).marks).toEqual({});
    await markProposal(opened, 'p', await keysOf(opened), 'approved');
    await applyDecided(opened, ['p']);
    expect(wordsOf(await openDocument(opened, first))).toEqual([
      typed,
      'Between.',
      `${RIVER}${CLOSING}`,
    ]);
  });
});

describe('a sentence that a text holds twice', () => {
  it('stays twice, in the project and in the proposal', async () => {
    const twice = `${RIVER}${CLOSING}`;
    const { opened, first } = await proposing([twice], [`${twice}${CLOSING}`]);
    await saveParagraphs(
      opened,
      first,
      paragraphs(`This page is about the wide river and its boats.${CLOSING}`),
    );
    await markProposal(opened, 'p', await keysOf(opened), 'approved');
    await applyDecided(opened, ['p']);
    expect(wordsOf(await openDocument(opened, first))).toEqual([
      `This page is about the wide river and its boats.${CLOSING}${CLOSING}`,
    ]);
  });
});

/** A proposal that adds a paragraph and changes the last, with the keys of both changes. */
async function added() {
  const made = await proposing(
    ['Top.', 'Middle.', 'End.'],
    ['Top.', 'A new one.', 'Middle.', 'End of it.'],
  );
  const [key, end] = await keysOf(made.opened);
  return { made, key: key!, end: end! };
}

describe('a paragraph that the proposal adds, once the person typed in it', () => {
  it('shows alone, as they left it, with its change still to decide, also once opened again', async () => {
    const { made, key, end } = await added();
    const { opened, first } = made;
    const typed = ['Top.', 'A new long one.', 'Mine.', 'Middle.', 'End of it.'];
    await typeOver(made, typed);
    const again = await reopened(opened);
    for (const each of [opened, again]) {
      const shown = await proposedDocument(each, 'p', first, await blobsIn(made, each));
      expect(wordsOf(shown.proposed)).toEqual(typed);
      expect(shown.changes.map((change) => [change.key, change.lines])).toEqual([
        [key, { part: 'content', from: 1, to: 3 }],
        [end, { part: 'content', from: 4, to: 5 }],
      ]);
      expect(shown.lines.map(({ kind }) => kind)).toEqual([
        'same',
        'same',
        'same',
        'same',
        'changed',
      ]);
      expect(shown.changes.map((change) => change.key)).toEqual([key, end]);
    }
    await typeOver(made, ['Top.', 'A new longer one.', 'Mine.', 'Middle.', 'End of it.']);
    await markProposal(opened, 'p', [key, end], 'approved');
    expect((await applyDecided(opened, ['p'])).left).toBe(false);
    expect(wordsOf(await openDocument(opened, first))).toEqual([
      'Top.',
      'A new longer one.',
      'Mine.',
      'Middle.',
      'End of it.',
    ]);
  });

  it('shows in its parts where they split it, and not at all where they took it out', async () => {
    for (const parts of [['A new', ' one.'], []]) {
      const { made, key } = await added();
      const typed = ['Top.', ...parts, 'Middle.', 'My end.'];
      await typeOver(made, typed);
      const shown = await proposedDocument(made.opened, 'p', made.first);
      expect(wordsOf(shown.proposed)).toEqual(typed);
      const lines = { part: 'content', from: 1, to: 1 + parts.length };
      expect(shown.changes.find((change) => change.key === key)?.lines).toEqual(lines);
    }
  });
});

describe('a proposal of an item’s notes too', () => {
  it('shows the notes as it makes them, beside the text typed over', async () => {
    const made = await proposing(['Top.', 'End.'], ['Top.', 'A new one.', 'End.'], (copy, first) =>
      saveDetails(copy, first, { notes: 'Read this.' }),
    );
    const { opened, first } = made;
    await typeOver(made, ['Top.', 'A new long one.', 'End.']);
    const { lines } = await proposedDocument(opened, 'p', first);
    expect(lines.map(({ kind }) => kind)).toEqual(['same', 'same', 'same']);
    const { merged } = await proposalOver(opened, 'p');
    const notes = await documentChanges(opened, merged, first, 'notes');
    expect(notes.lines.length).toBeGreaterThan(0);
    expect(notes.lines.map(({ kind }) => kind)).not.toContain('same');
  });
});

describe('what is left of a proposal once another change of it is applied', () => {
  it('holds a paragraph much like one of its base that the person took away', async () => {
    const [camp, town] = ['Bring the old map to camp.', 'Bring the old map to town.'];
    const made = await proposing(['Top.', camp, 'End.'], ['Top.', camp, town, 'End of it.']);
    const { opened, first } = made;
    await saveParagraphs(opened, first, paragraphs('Top.', 'End.'));
    const { changes } = await compareProposal(opened, 'p', await blobsIn(made, opened));
    const end = changes.find(({ words }) => words?.includes('of it'))!;
    await markProposal(opened, 'p', [end.key], 'approved');
    const { left } = await applyDecided(opened, ['p'], await blobsIn(made, opened));
    expect(left).toBe(true);
    const shown = await proposedDocument(opened, 'p', first, await blobsIn(made, opened));
    expect(wordsOf(shown.proposed)).toEqual(['Top.', town, 'End of it.']);
  });
});

describe('a document that the person changed in other places too', () => {
  it('shows what the person typed alone beside a paragraph that the proposal takes away', async () => {
    const made = await proposing(
      ['Top.', 'Gone soon.', 'Middle.', 'End.'],
      ['Top.', 'Middle.', 'A new one.', 'End.'],
    );
    await typeOver(made, ['Top.', 'Middle.', 'A new long one.', 'End.']);
    const shown = await proposedDocument(made.opened, 'p', made.first);
    expect(wordsOf(shown.proposed)).toEqual(['Top.', 'Middle.', 'A new long one.', 'End.']);
    expect(shown.lines.map(({ kind }) => kind)).toEqual([
      'same',
      'removed',
      'same',
      'same',
      'same',
    ]);
    expect(shown.changes.map(({ lines }) => [lines!.from, lines!.to])).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it('shows it alone where the person wrote the next paragraph anew', async () => {
    const made = await proposing(['Top.', 'End.'], ['Top.', 'A new one.', 'End.']);
    const typed = ['Top.', 'A new long one.', 'Something else.'];
    await typeOver(made, typed);
    const shown = await proposedDocument(made.opened, 'p', made.first);
    expect(wordsOf(shown.proposed)).toEqual(typed);
    expect(shown.changes.map(({ lines }) => [lines!.from, lines!.to])).toEqual([[1, 3]]);
  });

  it('keeps no mark for a change that now takes two away as one', async () => {
    const { opened, first } = await proposing(
      ['Top.', 'First one.', 'Middle.', 'Second one.', 'End.'],
      ['Top.', 'Middle.', 'End.'],
    );
    const [one, two] = await keysOf(opened);
    await markProposal(opened, 'p', [one!], 'approved');
    await saveParagraphs(opened, first, paragraphs('Top.', 'First one.', 'Second one.', 'End.'));
    const [both, ...more] = await keysOf(opened);
    expect(more).toEqual([]);
    expect([one, two]).not.toContain(both);
    // The list counts it as one change still to decide.
    const { marks } = await compareProposal(opened, 'p');
    expect([await countProposal(opened, 'p'), marks[both!]]).toEqual([1, undefined]);
  });

  it('keeps the mark of a part that stands between two changes', async () => {
    const other = 'Another page is about the hills and their sheep.';
    const { opened, first } = await proposing(
      [RIVER, other],
      [`${RIVER}${CLOSING}`, `${other} So much for those.`],
    );
    await markProposal(opened, 'p', await keysOf(opened), 'approved');
    const parts = ['This page is about the river and its', ' boats.'];
    await saveParagraphs(opened, first, paragraphs(...parts, other));
    const { changes, marks } = await compareProposal(opened, 'p');
    expect(changes.map(({ key }) => marks[key])).toEqual(['approved', 'approved']);
  });

  it('offers nothing for a paragraph that the person took away', async () => {
    const { opened, first } = await proposing(
      ['Top.', RIVER, 'End.'],
      ['Top.', `${RIVER}${CLOSING}`, 'End of it.'],
    );
    const [, end] = await keysOf(opened);
    await saveParagraphs(opened, first, paragraphs('Top.', 'End.'));
    expect(await keysOf(opened)).toEqual([end]);
  });

  it('keeps the mark of a comment', async () => {
    const { dir, files, id } = await memoryProject({
      items: [{ key: 'first', title: 'First', text: 'one' }],
    });
    const opened = await openProject(memoryFiles([...files.all()]), dir);
    const first = id('first');
    await saveParagraphs(opened, first, paragraphs('Top.', 'End.'));
    await propose(opened, 'p', (copy) =>
      saveNoted(copy, first, [{ text: 'Top.' }], paragraphs('End.')),
    );
    const keys = await keysOf(opened);
    await saveParagraphs(opened, first, paragraphs('Top.', 'End of it.'));
    expect(await keysOf(opened)).toEqual(keys);
  });
});

describe('a paragraph that the proposal changes, once the person typed in it', () => {
  it('shows as they left it where they took the proposal’s words back', async () => {
    const proposed = [`Hello all. ${RIVER}${CLOSING}`];
    const made = await proposing([RIVER], proposed);
    const [key] = await keysOf(made.opened);
    const typed = [`This page is about the wide river and its boats.${CLOSING}`];
    await typeOver(made, typed);
    const shown = await proposedDocument(made.opened, 'p', made.first);
    expect(wordsOf(shown.proposed)).toEqual(typed);
    expect(shown.changes.map((change) => change.key)).toEqual([key]);
  });

  it('keeps its mark where Return splits it, and takes the change in the part of its words', async () => {
    const { opened, first } = await proposing([RIVER, 'Next.'], [`${RIVER}${CLOSING}`, 'Next.']);
    const [key] = await keysOf(opened);
    await markProposal(opened, 'p', [key!], 'approved');
    for (const parts of [
      ['This page is about', ' the river and its boats.'],
      ['This', ' page is about the river and its boats.'],
      ['This page is about the river and its', ' boats.'],
    ]) {
      await saveParagraphs(opened, first, paragraphs(...parts, 'Next.'));
      expect(await keysOf(opened)).toEqual([key]);
      const shown = await proposedDocument(opened, 'p', first);
      expect(wordsOf(shown.proposed)).toEqual([parts[0], `${parts[1]}${CLOSING}`, 'Next.']);
    }
    await applyDecided(opened, ['p']);
    expect(wordsOf(await openDocument(opened, first))).toEqual([
      'This page is about the river and its',
      ` boats.${CLOSING}`,
      'Next.',
    ]);
  });

  it('offers nothing once Backspace takes a Return back', async () => {
    const made = await proposing([RIVER], [`${RIVER}${CLOSING}`]);
    const { opened, first } = made;
    await typeOver(made, ['This page is about', ` the river and its boats.${CLOSING}`]);
    expect(await keysOf(opened)).toEqual([]);
    await saveParagraphs(opened, first, paragraphs(`${RIVER}${CLOSING}`));
    expect(await keysOf(opened)).toEqual([]);
  });
});

/** The marks file of p, as JSON. None where there is none. */
async function marksOf(opened: OpenProject) {
  const bytes = opened.files.all().get(inWindow(opened.project.dir, `${PROPOSALS}/p.marks.json`));
  return bytes && JSON.parse(new TextDecoder().decode(bytes));
}
const started = async () => (await proposing([RIVER], [`${RIVER}${CLOSING}`])).opened;

describe('the steps that take back what typing did to a mark, and give it again', () => {
  it('go from each mark to the one before it, and back', async () => {
    const opened = await started();
    await markProposal(opened, 'p', ['denied before'], 'denied');
    const steps = await markTyped(opened, 'p', ['denied before', 'none before'], true);
    const typed = await marksOf(opened);
    const back = await stepTyped(opened, steps);
    expect(await marksOf(opened)).toEqual({ 'denied before': 'denied' });
    await stepTyped(opened, back);
    expect(await marksOf(opened)).toEqual(typed);
    expect(await markTyped(opened, 'p', ['none before'], true)).toEqual([]);
  });

  it('take back the marks of two versions that the person joined, and give them again', async () => {
    const opened = await started();
    const joined = { proposal: 'p', key: 'a', mark: 'approved', item: 'A' } as const;
    const back = await stepTyped(opened, await settleShared(opened, [joined]));
    expect(await marksOf(opened)).toBeUndefined();
    await markProposal(opened, 'p', ['a'], 'denied');
    const again = await stepTyped(opened, back);
    expect(await marksOf(opened)).toEqual({ a: { typed: true, mark: 'denied', shared: 'A' } });
    await markProposal(opened, 'p', ['a'], 'approved');
    await stepTyped(opened, again);
    expect(await marksOf(opened)).toEqual({ a: 'approved' });
  });

  it('leave a mark that the person gave or took away by hand since', async () => {
    const opened = await started();
    const steps = await markTyped(opened, 'p', ['approved since', 'cleared since'], true);
    await markProposal(opened, 'p', ['cleared since'], undefined);
    await markProposal(opened, 'p', ['approved since'], 'denied');
    const back = await stepTyped(opened, steps);
    expect(await marksOf(opened)).toEqual({ 'approved since': 'denied' });
    await markProposal(opened, 'p', ['approved since'], 'approved');
    await stepTyped(opened, back);
    expect(await marksOf(opened)).toEqual({
      'approved since': { typed: true, mark: 'approved' },
      'cleared since': { typed: true },
    });
  });

  it('give again only that the person typed, where they took the mark away by hand meanwhile', async () => {
    const opened = await started();
    await markProposal(opened, 'p', ['a'], 'approved');
    const back = await stepTyped(opened, await markTyped(opened, 'p', ['a'], false));
    await markProposal(opened, 'p', ['a'], undefined);
    await stepTyped(opened, back);
    expect(await marksOf(opened)).toEqual({ a: { typed: true } });
  });

  it('step no mark of a proposal that is gone', async () => {
    const opened = await started();
    const step = { proposal: 'gone', key: 'a', is: undefined, to: { typed: true } } as const;
    expect(await stepTyped(opened, [step])).toEqual([]);
  });
});
