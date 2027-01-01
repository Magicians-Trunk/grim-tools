/**
 * Which proposals the project has already: those whose result the project reads the same as, in each part
 * that the proposal changes. Apply Decided takes those out, and leaves every other one.
 */
import {
  addDocument,
  deleteDocument,
  dropItem,
  memoryProject,
  openDocument,
  openProject,
  saveDetails,
  saveOpen,
  saveParagraphs,
  trashDocument,
} from '../../test/open-project.ts';
import type { ItemId } from '../../test/open-project.ts';
import { compareProposal, propose } from '../../test/proposing.ts';
import { removeIn, writeIn } from '../grimspec/file-steps.ts';
import { inWindow, PROPOSALS } from '../grimspec/kept-files.ts';
import type { OpenProject } from './open-project.ts';
import { markProposal } from './proposal-marks.ts';
import { applyDecided, countProposal, isAlreadyHeld, listProposals } from './proposals.ts';
import { flatten, memoryFiles, newBinderItem, textBytes } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';

type Id = ItemId<'folder' | 'first' | 'second' | 'third'>;
type Step = (open: OpenProject, id: Id) => unknown;

const paragraphs = (...texts: string[]) => texts.map((text) => ({ text: [{ text }] }));
const [ONE, TWO, THREE, FOUR] = ['one alpha', 'two beta', 'three gamma', 'four delta'] as const;

/** A step that gives First these paragraphs. */
const text =
  (...texts: string[]): Step =>
  (open, id) =>
    saveParagraphs(open, id('first'), paragraphs(...texts));

/** A step that takes Second out of the project, through the Trash. */
const deleted: Step = async (open, id) => {
  await trashDocument(open, id('second'));
  await deleteDocument(open, id('second'));
};

/** A step that writes a file of the project, or removes it. */
const file =
  (inside: (id: Id) => string, held?: string): Step =>
  async ({ project, files }, id) => {
    const at = `${project.dir}/${inside(id)}`;
    await (held === undefined
      ? removeIn(files.promises, at)
      : writeIn(files.promises, at, textBytes(held)));
  };

/** A step that takes several, one after another. */
const all =
  (...steps: Step[]): Step =>
  async (open, id) => {
    for (const step of steps) {
      await step(open, id);
    }
  };

/** A project with a folder, three documents and a Trash, open. */
async function fixture(before: Step = () => {}) {
  const { dir, files, id } = await memoryProject({
    items: [
      { key: 'folder', title: 'Folder', type: 'Folder' },
      { key: 'first', title: 'First', text: 'one' },
      { key: 'second', title: 'Second', text: 'bee', synopsis: 'about a bee' },
      { key: 'third', title: 'Third', text: 'cee' },
    ],
  });
  const opened = await openProject(memoryFiles([...files.all()]), dir);
  opened.project.binder.push(newBinderItem('TrashFolder', 'Trash'));
  await saveOpen(opened);
  await text(ONE, TWO, THREE, FOUR)(opened, id);
  await before(opened, id);
  return { opened, id };
}

const patchOf = ({ files, project }: OpenProject, name: string) =>
  files.all().get(inWindow(project.dir, `${PROPOSALS}/${name}.patch`));

/** What Apply Decided does with p, which `change` makes, once the person made `since`. */
async function afterApply(change: Step, since: Step, before?: Step) {
  const { opened, id } = await fixture(before);
  await propose(opened, 'p', (copy) => change(copy, id), 'The change');
  await listProposals(opened);
  await since(opened, id);
  const patch = patchOf(opened, 'p');
  const held = await isAlreadyHeld(opened, 'p');
  const count = await countProposal(opened, 'p');
  const { already, subjects } = await applyDecided(opened, ['p']);
  const left = patchOf(opened, 'p');
  expect([left === undefined, already, subjects]).toEqual(
    held ? [true, [{ name: 'p', subject: 'The change' }], ['The change']] : [false, [], []],
  );
  expect(left).toEqual(held ? undefined : patch);
  return { held, count };
}

const svg = (id: Id) => `Files/Data/${id('third')}/content.svg`;
const HISTORY = () => 'Files/writing.history';

/** A step that changes the first style, and adds a section type. */
const settings: Step = async (open) => {
  const { project } = open;
  project.styles[0]!.name = 'Other';
  project.sectionTypes.definitions.push({ id: 'A1', name: 'Other' });
  await saveOpen(open);
};

/** A step that sets another file as the output of the compile. */
const compile: Step = async (open) => {
  const { compileSettings } = open.project;
  compileSettings!.currentFileType = 'txt';
  await saveOpen(open);
};

/** A step that writes the file of the styles with a blank line after it. */
const spaced: Step = async ({ project, files }) => {
  const at = `${project.dir}/Files/styles.xml`;
  const held = new TextDecoder().decode(await files.promises.readFile(at));
  await writeIn(files.promises, at, textBytes(`${held}\n`));
};

const formatsOf = ({ project }: OpenProject) => `${project.dir}/Settings/Compile Formats`;

/** A step that changes the values of the project's one compile format. */
const format: Step = async (open) => {
  const [name] = await open.files.promises.readdir(formatsOf(open));
  const at = `${formatsOf(open)}/${name}`;
  const held = new TextDecoder().decode(await open.files.promises.readFile(at));
  await writeIn(open.files.promises, at, textBytes(held.replace(/Yes/, 'No')));
};

const noFormat: Step = async (open) => {
  const [name] = await open.files.promises.readdir(formatsOf(open));
  await removeIn(open.files.promises, `${formatsOf(open)}/${name}`);
};

const LACKS: [string, Step, Step, Step?][] = [
  [
    'a paragraph that it removes, which the person moved',
    text(ONE, THREE, FOUR),
    text(ONE, THREE, TWO, FOUR),
  ],
  [
    'a paragraph that it removes, which the person joined onto another',
    text(ONE, THREE, FOUR),
    text(`${ONE} ${TWO}`, THREE, FOUR),
  ],
  [
    'a swap, where the person made a third order',
    text(TWO, ONE, THREE, FOUR),
    text(ONE, THREE, TWO, FOUR),
  ],
  [
    'an edit of the text of a document that the person deleted',
    (open, id) => saveParagraphs(open, id('second'), paragraphs('bee two')),
    deleted,
  ],
  [
    'an edit of the synopsis of a document that the person deleted',
    (open, id) => saveDetails(open, id('second'), { synopsis: 'about two bees' }),
    deleted,
  ],
  [
    'an edit of the title of a document that the person deleted',
    (open, id) => saveDetails(open, id('second'), { title: 'Bees' }),
    deleted,
  ],
  [
    'a moved document that the person deleted',
    (open, id) => dropItem(open, id('second'), id('folder'), 'into'),
    deleted,
  ],
  [
    'a swap of two documents, one of which the person moved to the Trash',
    (open, id) => dropItem(open, id('first'), id('second'), 'after'),
    (open, id) => trashDocument(open, id('first')),
  ],
  [
    'a swap of two documents, the other of which the person moved to the Trash',
    (open, id) => dropItem(open, id('first'), id('second'), 'after'),
    (open, id) => trashDocument(open, id('second')),
  ],
  ['a new file that the project does not read', file(svg, '<svg/>\n'), () => {}],
  ['a change of such a file', file(svg, '<svg>two</svg>\n'), () => {}, file(svg, '<svg/>\n')],
  ['such a file taken away', file(svg), () => {}, file(svg, '<svg/>\n')],
  ['a snapshot', file((id) => `Files/Data/${id('third')}/snapshots/one.rtf`, 'old\n'), () => {}],
  ['a style and a setting of the project', settings, () => {}],
  ['the compile settings', compile, () => {}],
  ['a compile format', format, () => {}],
  ['a styles file that reads the same, whose bytes are not', spaced, () => {}],
  ['the history of the writing', file(HISTORY, 'two\n'), () => {}, file(HISTORY, 'one\n')],
  [
    'a text that is there with a file that is not',
    all(text('new'), file(svg, '<svg/>\n')),
    text('new'),
  ],
  [
    'a file of a text that reads the same, whose bytes are not',
    file((id) => `Files/Data/${id('first')}/content.styles`, '\n'),
    () => {},
  ],
  [
    'a deleted folder, whose document the person moved out',
    all(
      (open, id) => trashDocument(open, id('folder')),
      (open, id) => deleteDocument(open, id('folder')),
    ),
    all(
      (open, id) => dropItem(open, id('third'), id('first'), 'after'),
      (open, id) => trashDocument(open, id('folder')),
      (open, id) => deleteDocument(open, id('folder')),
    ),
    (open, id) => dropItem(open, id('third'), id('folder'), 'into'),
  ],
];

const third: Step = (open, id) => dropItem(open, id('third'), id('first'), 'before');

const HAS: [string, Step, Step, Step?][] = [
  ['a text', text(ONE, THREE, FOUR), text(ONE, THREE, FOUR)],
  [
    'a text, where the person changed another document too',
    text(ONE, THREE, FOUR),
    all(text(ONE, THREE, FOUR), (open, id) =>
      saveParagraphs(open, id('third'), paragraphs('mine')),
    ),
  ],
  [
    'a synopsis and a title',
    (open, id) => saveDetails(open, id('second'), { title: 'Bees', synopsis: 'about two bees' }),
    (open, id) => saveDetails(open, id('second'), { title: 'Bees', synopsis: 'about two bees' }),
  ],
  ['a deleted document', deleted, deleted],
  ['a moved document', third, third],
  [
    'a moved document, where the person added another beside it',
    third,
    all(third, (open, id) => addDocument(open, id('first'))),
  ],
  ['a style and a setting of the project', settings, settings],
  ['the compile settings', compile, compile],
  ['a compile format', format, format],
  ['a compile format taken away', noFormat, noFormat],
  ['a file that the project does not read', file(svg, '<svg/>\n'), file(svg, '<svg/>\n')],
  ['such a file taken away', file(svg), file(svg), file(svg, '<svg/>\n')],
];

describe('a proposal whose changes the project does not have', () => {
  it.each(LACKS)('stays: %s', async (_what, change, since, before) => {
    expect((await afterApply(change, since, before)).held).toBe(false);
  });

  it('stays with an approved mark on a document that the person deleted, and keeps the mark', async () => {
    const { opened, id } = await fixture();
    await propose(opened, 'p', (copy) => saveParagraphs(copy, id('second'), paragraphs('bee two')));
    const [change] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [change!.key], 'approved');
    await deleted(opened, id);
    const patch = patchOf(opened, 'p');
    expect(await applyDecided(opened, ['p'])).toMatchObject({ already: [], subjects: [] });
    expect(patchOf(opened, 'p')).toEqual(patch);
    expect((await compareProposal(opened, 'p')).marks).toEqual({ [change!.key]: 'approved' });
  });

  it('stays undecided, with its marks, as another one is approved', async () => {
    const { opened, id } = await fixture();
    await propose(
      opened,
      'p',
      (copy) => saveParagraphs(copy, id('third'), paragraphs('cee p')),
      'P',
    );
    await propose(opened, 'q', (copy) => text(ONE, THREE, FOUR)(copy, id), 'Q');
    await listProposals(opened);
    await markProposal(opened, 'q', ['an older change'], 'denied');
    await text(ONE, THREE, TWO, FOUR)(opened, id);
    const [change] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [change!.key], 'approved');
    const patch = patchOf(opened, 'q');
    expect(await applyDecided(opened, ['p', 'q'])).toMatchObject({ already: [], subjects: ['P'] });
    expect(patchOf(opened, 'q')).toEqual(patch);
    expect((await compareProposal(opened, 'q')).marks).toEqual({ 'an older change': 'denied' });
  });

  it('stays where its synopsis does not read whole', async () => {
    const { opened, id } = await fixture();
    const at = `${opened.project.dir}/Files/Data/${id('second')}/synopsis.txt`;
    const bytes = Uint8Array.from([0x41, 0xe9, 0x42]);
    await propose(opened, 'p', (copy) => writeIn(copy.files.promises, at, bytes));
    const patch = patchOf(opened, 'p');
    expect(patch!.length).toBeGreaterThan(0);
    expect(await isAlreadyHeld(opened, 'p')).toBe(false);
    expect(await applyDecided(opened, ['p'])).toMatchObject({ already: [], subjects: [] });
    expect(patchOf(opened, 'p')).toEqual(patch);
    expect((await listProposals(opened)).map(({ name }) => name)).toEqual(['p']);
  });
});

describe('a proposal whose changes the project has', () => {
  it.each(HAS)('goes: %s', async (_what, change, since, before) => {
    expect(await afterApply(change, since, before)).toEqual({ held: true, count: 0 });
  });

  it('goes where the project has its new document, in the same place', async () => {
    const { opened, id } = await fixture();
    let added = '';
    await propose(opened, 'p', async (copy) => {
      added = await addDocument(copy, id('first'));
      await saveDetails(copy, added, { title: 'New' });
      await saveParagraphs(copy, added, paragraphs('new'));
    });
    const at = inWindow(opened.project.dir, `${PROPOSALS}/q.patch`);
    await writeIn(opened.files.promises, at, patchOf(opened, 'p')!);
    await listProposals(opened);
    const [change] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [change!.key], 'approved');
    await applyDecided(opened, ['p']);
    expect(await isAlreadyHeld(opened, 'q')).toBe(true);
    await dropItem(opened, added, id('third'), 'after');
    expect(await isAlreadyHeld(opened, 'q')).toBe(false);
    await dropItem(opened, added, id('first'), 'after');
    await deleted(opened, id);
    expect(await isAlreadyHeld(opened, 'q')).toBe(true);
    await dropItem(opened, added, id('first'), 'before');
    expect(await isAlreadyHeld(opened, 'q')).toBe(false);
    await dropItem(opened, added, id('first'), 'after');
    await saveParagraphs(opened, added, paragraphs('mine'));
    expect(await isAlreadyHeld(opened, 'q')).toBe(false);
    expect(flatten(opened.project.binder).filter((item) => item.id === added)).toHaveLength(1);
    expect(await openDocument(opened, added)).toMatchObject(paragraphs('mine'));
  });

  it('is found with no compile, also as another one is applied', async () => {
    const { opened, id } = await fixture();
    await propose(opened, 'p', (copy) => saveParagraphs(copy, id('third'), paragraphs('cee p')));
    await propose(opened, 'q', (copy) => text(ONE, THREE, FOUR)(copy, id), 'Q');
    await propose(opened, 'r', (copy) => saveParagraphs(copy, id('second'), paragraphs('bee r')));
    await listProposals(opened);
    for (const name of ['p', 'r']) {
      const [change] = (await compareProposal(opened, name)).changes;
      await markProposal(opened, name, [change!.key], 'approved');
    }
    await text(ONE, THREE, FOUR)(opened, id);
    const compiles = vi.spyOn(opened.proposals, 'compileRequest');
    expect((await applyDecided(opened, ['p', 'q', 'r'])).already).toEqual([
      { name: 'q', subject: 'Q' },
    ]);
    expect(compiles).not.toHaveBeenCalled();
  });
});
