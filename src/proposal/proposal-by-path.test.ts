/**
 * The calls of a proposal, over files held by their path alone: each reads only the files that it
 * needs, and a read that fails names its file and changes nothing.
 */
import {
  addDocument,
  memoryProject,
  openProject,
  saveDetails,
  saveParagraphs,
} from '../../test/open-project.ts';
import { compareProposal, propose } from '../../test/proposing.ts';
import { writeIn } from '../grimspec/file-steps.ts';
import { PROPOSALS, inWindow } from '../grimspec/kept-files.ts';
import type { OpenProject } from './open-project.ts';
import { blobName } from './patch-write.ts';
import { checkedProposal } from './proposal-check.ts';
import { markProposal, markTyped, stepTyped } from './proposal-marks.ts';
import { mergeRead, readOfMerge } from './proposal-merge.ts';
import { baseFiles, keepFirstRead, needsOf, patchOf, versionWith } from './proposal-reading.ts';
import { settleShared, sharedVersions, takeVersion } from './proposal-shared.ts';
import { applyDecided, checkProposal, countProposal, listProposals } from './proposals.ts';
import { memoryFiles, textBytes } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';

const paragraphs = (...texts: string[]) => texts.map((text) => ({ text: [{ text }] }));

/** A project with three proposals: p and q change one paragraph, and r adds an item with no title. */
async function fixture() {
  const { dir, files, id } = await memoryProject({
    items: [
      { key: 'first', title: 'First', text: 'alpha\nbeta', synopsis: 'The first.' },
      { key: 'second', text: 'named by its text' },
      { key: 'third', title: 'Third', text: 'in no proposal' },
    ],
  });
  await writeIn(files.promises, `${dir}/Files/Data/MOVIE/content.mov`, textBytes('movie'));
  const opened = await openProject(files, dir);
  await propose(opened, 'p', async (copy) => {
    await saveParagraphs(copy, id('first'), paragraphs('alpha p', 'beta'));
    await saveParagraphs(copy, id('second'), paragraphs('named again'));
  });
  await propose(opened, 'q', (copy) =>
    saveParagraphs(copy, id('first'), paragraphs('alpha q', 'beta')),
  );
  await propose(opened, 'r', async (copy) => {
    const added = await addDocument(copy, id('first'));
    await saveDetails(copy, added, { synopsis: 'Called by this.', notes: 'A note.' });
  });
  return { dir, id, whole: opened };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

/** Whether a file is an item's own, or a proposal's. A save reads the project's others at once. */
const ofItemOrProposal = (file: string) =>
  /\/Files\/Data\/[^/]+\/|\.patch$|\.marks\.json$/.test(file);

/** The project with those files held by their path alone, with each read of one, and what fails. */
async function byPath({ dir, whole }: Pick<Fixture, 'dir' | 'whole'>) {
  const held = new Map(whole.files.all());
  const asked: string[] = [];
  const locked = new Set<string>();
  const paths = [...held.keys()].filter(ofItemOrProposal);
  const files = memoryFiles(
    [...held].filter(([file]) => !ofItemOrProposal(file)),
    paths,
    {
      async read(file) {
        if (locked.has(file)) {
          throw new Error(refusalOf(file));
        }
        asked.push(file);
        return held.get(file)!;
      },
    },
  );
  return { opened: await openProject(files, dir), asked, locked };
}

const refusalOf = (file: string) => `EACCES: permission denied, open '${file}'`;
const fileOf = ({ dir }: Fixture, name: string) => inWindow(dir, `${PROPOSALS}/${name}`);
const textFile = ({ dir }: Fixture, id: string) => `${dir}/Files/Data/${id}/content.rtf`;

/** The key of the change that a proposal makes to an item. */
const keyIn = async (opened: OpenProject, name: string, item: string) =>
  (await compareProposal(opened, name)).changes.find(({ section }) => section === item)!.key;

describe('a proposal in a project whose files are held by their path alone', () => {
  it('lists, counts, checks, compares, shares and shows as with every file read', async () => {
    const made = await fixture();
    const { whole } = made;
    const calls: ((opened: OpenProject) => Promise<unknown>)[] = [
      (opened) => listProposals(opened),
      (opened) => countProposal(opened, 'p'),
      (opened) => checkProposal(opened, 'r'),
      (opened) => compareProposal(opened, 'p'),
      (opened) => compareProposal(opened, 'r'),
      (opened) => sharedVersions(opened, 'p', ['q']),
    ];
    for (const call of calls) {
      const { opened, asked } = await byPath(made);
      expect(await call(opened)).toEqual(await call(whole));
      expect(asked).not.toContainEqual(expect.stringContaining('/MOVIE/'));
      expect(new Set(asked).size).toBe(asked.length);
    }
  });

  it('gives an item that it adds with no title the one that its synopsis gives', async () => {
    const { opened } = await byPath(await fixture());
    const { items } = await compareProposal(opened, 'r');
    expect(items).toMatchObject([{ item: { title: 'Called by this.', untitled: true } }]);
  });

  it('reads the patch and the files that it changes for its base', async () => {
    const made = await fixture();
    const { opened, asked } = await byPath(made);
    const patch = await patchOf(opened, 'p');
    expect(await needsOf(opened, patch)).toEqual([]);
    const changed = [made.id('first'), made.id('second')].map((id) => textFile(made, id));
    expect(asked.toSorted()).toEqual([...changed, fileOf(made, 'p.patch')].toSorted());
  });

  it('marks from the marks file alone, and applies what is marked, as with every file read', async () => {
    const made = await fixture();
    const key = await keyIn(made.whole, 'p', made.id('first'));
    await markProposal(made.whole, 'p', [key], 'approved');
    await markTyped(made.whole, 'q', ['another'], false);
    const { opened, asked } = await byPath(made);
    await markTyped(opened, 'q', ['another'], true);
    expect(asked).toEqual([fileOf(made, 'q.marks.json')]);
    await markTyped(made.whole, 'q', ['another'], true);
    await stepTyped(opened, [
      { proposal: 'p', key: 'one', is: undefined, to: { typed: true } },
      { proposal: 'p', key: 'one', is: { typed: true }, to: undefined },
    ]);
    expect(asked).toEqual([fileOf(made, 'q.marks.json'), fileOf(made, 'p.marks.json')]);
    const names = ['p', 'q', 'r'];
    expect(await applyDecided(opened, names)).toEqual(await applyDecided(made.whole, names));
    for (const item of [made.id('first'), made.id('second')]) {
      const file = textFile(made, item);
      expect(await opened.files.promises.readFile(file)).toEqual(
        await made.whole.files.promises.readFile(file),
      );
    }
    expect((await compareProposal(opened, 'p')).changes).toHaveLength(1);
  });

  it('leaves a proposal with no decision as it is, and reads no media for it', async () => {
    const made = await fixture();
    await markTyped(made.whole, 'p', ['typed over'], false);
    const { opened, asked } = await byPath(made);
    expect((await applyDecided(opened, ['p', 'q'])).subjects).toEqual([]);
    const { written, removed } = opened.files.takeChanges();
    expect([written.size, removed.size]).toEqual([0, 0]);
    expect(asked).not.toContainEqual(expect.stringContaining('/MOVIE/'));
  });
});

describe('a proposal whose words the project holds already', () => {
  it('offers none, from its own files and those of its documents alone', async () => {
    const made = await fixture();
    const first = made.id('first');
    await listProposals(made.whole);
    const base = new Map(made.whole.files.all());
    await saveParagraphs(made.whole, first, paragraphs('my own alpha p', 'beta'));
    const { opened, asked } = await byPath(made);
    const blobs = [...base.values()].map((bytes): [string, Uint8Array] => [blobName(bytes), bytes]);
    const { needs } = (await listProposals(opened)).find(({ name }) => name === 'p')!;
    const shown = await compareProposal(
      opened,
      'p',
      needs.map((need) => [need, blobs.find(([blob]) => blob.startsWith(need))![1]]),
    );
    expect(shown.changes.map(({ section }) => section)).toEqual([made.id('second')]);
    expect(asked).not.toContain(`${made.dir}/Files/Data/MOVIE/content.mov`);
    const fresh = await byPath(made);
    fresh.locked.add(textFile(made, first));
    await expect(compareProposal(fresh.opened, 'p')).rejects.toThrow(
      refusalOf(textFile(made, first)),
    );
  });
});

describe('a read that fails', () => {
  it('of the marks is never “nothing decided”, and keeps each decision', async () => {
    const made = await fixture();
    const first = made.id('first');
    const key = await keyIn(made.whole, 'p', first);
    const ofQ = await keyIn(made.whole, 'q', first);
    await markProposal(made.whole, 'p', [key], 'denied');
    const { opened, locked } = await byPath(made);
    const marks = fileOf(made, 'p.marks.json');
    locked.add(marks);
    const settled = [
      { proposal: 'q', key: ofQ, mark: 'approved', item: first },
      { proposal: 'p', key, mark: 'approved', item: first },
    ] as const;
    const step = { proposal: 'p', key, is: { mark: 'denied' }, to: undefined } as const;
    const calls = [
      () => markProposal(opened, 'p', ['another'], 'approved'),
      () => markTyped(opened, 'p', ['another'], true),
      () => settleShared(opened, [...settled]),
      () => stepTyped(opened, [{ proposal: 'q', key, is: undefined, to: { typed: true } }, step]),
      () => takeVersion(opened, { proposal: 'q', key: ofQ }, first, [...settled]),
      () => compareProposal(opened, 'p'),
      () => applyDecided(opened, ['p']),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toThrow(refusalOf(marks));
    }
    expect(opened.files.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
    locked.clear();
    await markProposal(opened, 'p', ['another'], 'approved');
    expect((await compareProposal(opened, 'p')).marks).toEqual({
      [key]: 'denied',
      another: 'approved',
    });
  });

  it('of what a merge holds is not kept, so the next call reads it again', async () => {
    const made = await fixture();
    const failed = new Error(refusalOf('content.rtf'));
    const read = vi.fn<() => Promise<string>>(async () => 'read').mockRejectedValueOnce(failed);
    const kind = mergeRead(read);
    await expect(readOfMerge(made.whole, kind, 'p', new Map())).rejects.toBe(failed);
    expect(await readOfMerge(made.whole, kind, 'p', new Map())).toBe('read');
    expect(await readOfMerge(made.whole, kind, 'p', new Map())).toBe('read');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('of a patch stops the list, and is no reason that the proposal does not fit', async () => {
    const made = await fixture();
    for (const file of [fileOf(made, 'p.patch'), textFile(made, made.id('first'))]) {
      const { opened, locked } = await byPath(made);
      locked.add(file);
      await expect(listProposals(opened)).rejects.toThrow(refusalOf(file));
      locked.clear();
      expect((await listProposals(opened)).map(({ count }) => count)).toEqual([2, 1, 1]);
    }
  });

  it('of a file that the compile needs stops the check, and is no compile that stops', async () => {
    const made = await fixture();
    const second = made.id('second');
    await saveParagraphs(made.whole, second, paragraphs('<$synopsis>'));
    await saveDetails(made.whole, second, { title: 'Second', synopsis: 'The second.' });
    const { opened, locked } = await byPath(made);
    const synopsis = `${made.dir}/Files/Data/${second}/synopsis.txt`;
    const { version: asMade } = await versionWith(opened, new Map());
    const version = { ...asMade, project: { ...asMade.project, grimspec: undefined } };
    locked.add(synopsis);
    await expect(checkedProposal(opened, version, [])).rejects.toThrow(refusalOf(synopsis));
    locked.clear();
    expect(await checkedProposal(opened, version, [])).toEqual({ problems: [] });
  });

  it("of an untitled item's text stops the words of a refusal, which then name the item", async () => {
    const made = await fixture();
    const { id, whole } = made;
    const text = textFile(made, id('second'));
    const rtf = new TextDecoder().decode(await whole.files.promises.readFile(text));
    await writeIn(
      whole.files.promises,
      text,
      textBytes(rtf.replace('named by its text', 'its own words')),
    );
    await expect(countProposal((await byPath(made)).opened, 'p')).rejects.toThrow('its own words');
    const { opened, locked } = await byPath(made);
    locked.add(text);
    await expect(countProposal(opened, 'p')).rejects.toThrow(refusalOf(text));
  });
});

describe("a proposal's first reading", () => {
  it('keeps none of its files where the read of one fails', async () => {
    const made = await fixture();
    const { opened, locked } = await byPath(made);
    const patch = await patchOf(opened, 'p');
    const [early, late] = patch.files
      .map(({ now }) => now!.split('Fixture.scriv/')[1]!)
      .filter((file) => file.endsWith('content.rtf'));
    locked.add(`${made.dir}/${late}`);
    await expect(keepFirstRead(opened, 'p', patch)).rejects.toThrow(
      refusalOf(`${made.dir}/${late}`),
    );
    locked.clear();
    await writeIn(opened.files.promises, `${made.dir}/${early}`, textBytes('changed since'));
    const base = await baseFiles(opened, 'p', patch, new Map());
    expect(base.get(early!)).toEqual(textBytes('changed since'));
  });

  it('is one for two calls at one time, and stays as the files change', async () => {
    const made = await fixture();
    const { opened } = await byPath(made);
    const patch = await patchOf(opened, 'p');
    await Promise.all([keepFirstRead(opened, 'p', patch), keepFirstRead(opened, 'p', patch)]);
    const file = textFile(made, made.id('first'));
    const was = await opened.files.promises.readFile(file);
    await writeIn(opened.files.promises, file, textBytes('changed since'));
    const base = await baseFiles(opened, 'p', patch, new Map());
    expect(base.get(`Files/Data/${made.id('first')}/content.rtf`)).toEqual(was);
  });
});
