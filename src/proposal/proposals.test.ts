import { saveNoted } from '../../test/open-project.ts';
import { isThere } from '../../test/is-there.ts';
import {
  addDocument,
  addFolder,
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
import { compareProposal, folderOf, propose } from '../../test/proposing.ts';
import { removeIn, writeIn } from '../grimspec/file-steps.ts';
import { PROPOSALS, inWindow, insideProject } from '../grimspec/kept-files.ts';
import type { OpenProject } from './open-project.ts';
import type { PatchFile } from './patch-types.ts';
import { blobName, patchFile, writePatch } from './patch-write.ts';
import { readPatch } from './project-patch.ts';
import { markProposal, markTyped } from './proposal-marks.ts';
import {
  applyDecided,
  countProposal,
  isAlreadyHeld,
  listProposals,
  takeProposals,
} from './proposals.ts';
import {
  UnsupportedError,
  flatten,
  memoryFiles,
  newBinderItem,
  newCustomField,
  textBytes,
} from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';

/** The IDs of the fixture's items, by key. */
type Id = ItemId<'first' | 'second'>;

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

/** Each paragraph's words, in a document of the opened. */
const words = async (opened: OpenProject, id: string) =>
  (await openDocument(opened, id)).map(({ text }) => text.map((piece) => piece.text).join(''));

/** Why a call stops at a file that nothing can read for it. */
const notRead = (file: string) => `scriv-tools did not read in the bytes of ${file}.`;

/** A synopsis file's bytes, from its text or as they are. */
const bytesOf = (synopsis: string | Uint8Array) =>
  typeof synopsis === 'string' ? textBytes(synopsis) : synopsis;

describe('the proposals in a project', () => {
  it('are none without the folder', async () => {
    expect(await listProposals(await (await fixture()).open())).toEqual([]);
  });

  it('are listed by name, each with its subject, or its name without one', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'b-second', (copy) =>
      saveParagraphs(copy, id('second'), paragraphs('another')),
    );
    await propose(
      opened,
      'a-first',
      (copy) => saveParagraphs(copy, id('first'), paragraphs('alpha')),
      'Shorten First',
    );
    await writeIn(
      opened.files.promises,
      inWindow(opened.project.dir, `${PROPOSALS}/a-first.marks.json`),
      textBytes('{}'),
    );
    expect(await listProposals(opened)).toEqual([
      { name: 'a-first', subject: 'Shorten First', needs: [], count: 2 },
      { name: 'b-second', subject: 'b-second', needs: [], count: 1 },
    ]);
  });

  it('say why one can not be read, and leave it as it is', async () => {
    const opened = await (await fixture()).open();
    const folder = inWindow(opened.project.dir, PROPOSALS);
    await writeIn(
      opened.files.promises,
      `${folder}/binary.patch`,
      textBytes('diff --git a/x b/x\nBinary files a/x and b/x differ\n'),
    );
    await writeIn(
      opened.files.promises,
      `${folder}/outside.patch`,
      textBytes('--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-a\n+b\n'),
    );
    expect(await listProposals(opened)).toEqual([
      {
        name: 'binary',
        subject: 'binary',
        reason: "This proposal changes a file that isn't text, which GrimSpec can't read.",
        needs: [],
      },
      {
        name: 'outside',
        subject: 'outside',
        reason: 'This proposal changes files outside this project.',
        needs: [],
      },
    ]);
    expect(await isThere(opened.files.promises, `${folder}/binary.patch`)).toBe(true);
  });

  it.each([
    ['puts in one', 'Fine.', Uint8Array.from([0x41, 0xe9, 0x42])],
    ['takes the place of one', Uint8Array.from([0x41, 0xe9, 0x42]), 'Fine.'],
  ])('open none that %s, a synopsis that is not UTF-8', async (_name, was, now) => {
    const { id, open } = await fixture();
    const opened = await open();
    const file = `${opened.project.dir}/Files/Data/${id('first')}/synopsis.txt`;
    await writeIn(opened.files.promises, file, bytesOf(was));
    await propose(opened, 'bad', (copy) => writeIn(copy.files.promises, file, bytesOf(now)));
    await expect(compareProposal(opened, 'bad')).rejects.toThrow(
      "This proposal changes a file that isn't text, which GrimSpec can't read.",
    );
    expect(await opened.files.promises.readFile(file)).toEqual(bytesOf(was));
  });

  it('say one leaves the project damaged, in plain words, and list the rest as usual', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    const { dir } = opened.project;
    await propose(opened, 'damaged', (copy) =>
      writeIn(copy.files.promises, `${dir}/Fixture.scrivx`, textBytes('not xml at all')),
    );
    await propose(opened, 'fits', (copy) =>
      saveParagraphs(copy, id('second'), paragraphs('another')),
    );
    const reason = "This proposal leaves the project damaged, so GrimSpec can't show it.";
    expect(await listProposals(opened)).toEqual([
      { name: 'damaged', subject: 'damaged', reason, needs: [] },
      { name: 'fits', subject: 'fits', needs: [], count: 1 },
    ]);
    await expect(compareProposal(opened, 'damaged')).rejects.toThrow(reason);
  });

  it('name the blob git must give for a file gone since the patch was made', async () => {
    const opened = await (await fixture()).open();
    const path = `docs/${folderOf(opened.project.dir)}/Files/gone.txt`;
    const gone = patchFile(path, textBytes('a\n'), textBytes('b\n'));
    await writeIn(
      opened.files.promises,
      inWindow(opened.project.dir, `${PROPOSALS}/p.patch`),
      writePatch({ files: [gone] }),
    );
    expect((await listProposals(opened))[0]!.needs).toEqual([gone.wasBlob]);
  });

  it('name the blobs git must give for a file changed since the patch was made', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), paragraphs('alpha words', 'BETA words', 'gamma words')),
    );
    const [made] = readPatch(
      await opened.files.promises.readFile(inWindow(opened.project.dir, `${PROPOSALS}/p.patch`)),
    ).files.filter(({ was }) => was?.endsWith('content.rtf'));
    await saveParagraphs(
      opened,
      id('first'),
      paragraphs('alpha words', 'beta words', 'gamma words', 'delta'),
    );
    expect((await listProposals(opened))[0]!.needs).toContain(made!.wasBlob);
  });
});

describe('a proposal as the Diff shows it', () => {
  it('has a change for each paragraph it changes, and one for each item it changes otherwise', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', async (copy) => {
      await saveParagraphs(
        copy,
        id('first'),
        paragraphs('alpha words', 'beta changed words', 'gamma words', 'delta words'),
      );
      await saveDetails(copy, id('second'), { title: 'Renamed' });
    });
    const view = await compareProposal(opened, 'p');
    expect(
      view.changes.map(({ section, lines, title }) => [section, lines?.from, lines?.to, title]),
    ).toEqual([
      [id('first'), 1, 2, 'First'],
      [id('first'), 3, 4, 'First'],
      [id('second'), undefined, undefined, 'Second'],
    ]);
    expect(new Set(view.changes.map(({ key }) => key)).size).toBe(3);
    expect((await compareProposal(opened, 'p')).changes.map(({ key }) => key)).toEqual(
      view.changes.map(({ key }) => key),
    );
    expect(view.marks).toEqual({});
    expect(view.edited).toEqual([]);
  });

  it('leaves a paragraph the person edited since as they left it, from the base git gives', async () => {
    const { id, open, entries } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(
        copy,
        id('first'),
        paragraphs('alpha theirs words', 'beta words', 'gamma theirs words'),
      ),
    );
    await saveParagraphs(
      opened,
      id('first'),
      paragraphs('alpha mine words', 'beta words', 'gamma words'),
    );
    const { needs } = (await listProposals(opened))[0]!;
    expect(needs.length).toBeGreaterThan(0);
    const view = await compareProposal(opened, 'p', blobsOf(entries, needs));
    expect(view.edited).toEqual([id('first')]);
    expect(view.changes.map(({ lines }) => lines?.from)).toEqual([2]);
  });
});

/** The bytes of each blob named, from the files given. */
function blobsOf(entries: [string, Uint8Array][], names: string[]): [string, Uint8Array][] {
  return entries.flatMap(([, bytes]) => {
    const named = blobName(bytes);
    const found = names.find((name) => named.startsWith(name));
    return found ? [[found, bytes] as [string, Uint8Array]] : [];
  });
}

describe('marking a change', () => {
  it('keeps the marks beside the patch, and takes the file away when none is left', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(
        copy,
        id('first'),
        paragraphs('alpha words', 'beta changed words', 'gamma words'),
      ),
    );
    const [change] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [change!.key], 'approved');
    const marks = inWindow(opened.project.dir, `${PROPOSALS}/p.marks.json`);
    expect(
      JSON.parse(new TextDecoder().decode(await opened.files.promises.readFile(marks))),
    ).toEqual({
      [change!.key]: 'approved',
    });
    expect((await compareProposal(opened, 'p')).marks).toEqual({
      [change!.key]: 'approved',
    });
    await markProposal(opened, 'p', [change!.key], undefined);
    expect(await isThere(opened.files.promises, marks)).toBe(false);
  });

  it('marks several changes in one step, and takes their marks away, keeping a change typed over', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', async (copy) => {
      await saveParagraphs(copy, id('first'), paragraphs('alpha', 'beta words', 'gamma'));
      await saveParagraphs(copy, id('second'), paragraphs('another'));
    });
    const keys = (await compareProposal(opened, 'p')).changes.map(({ key }) => key);
    expect(keys.length).toBeGreaterThan(2);
    await markTyped(opened, 'p', [keys[0]!], false);
    await markProposal(opened, 'p', keys, 'approved');
    const marked = (await compareProposal(opened, 'p')).marks;
    expect(keys.map((key) => marked[key])).toEqual(keys.map(() => 'approved'));
    await markProposal(opened, 'p', keys, undefined);
    expect((await compareProposal(opened, 'p')).marks).toEqual({});
    const kept = inWindow(opened.project.dir, `${PROPOSALS}/p.marks.json`);
    expect(
      Object.keys(JSON.parse(new TextDecoder().decode(await opened.files.promises.readFile(kept)))),
    ).toEqual([keys[0]]);
  });

  it('reads marks that make no sense as none', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) => saveParagraphs(copy, id('first'), paragraphs('alpha')));
    const marks = inWindow(opened.project.dir, `${PROPOSALS}/p.marks.json`);
    await writeIn(opened.files.promises, marks, textBytes('not json'));
    expect((await compareProposal(opened, 'p')).marks).toEqual({});
    await writeIn(opened.files.promises, marks, textBytes('{"a":"approved","b":"maybe"}'));
    expect((await compareProposal(opened, 'p')).marks).toEqual({ a: 'approved' });
  });
});

describe('applying the decided changes', () => {
  it('makes the approved, drops the denied, and keeps the unmarked as a smaller patch', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(
      opened,
      'p',
      (copy) =>
        saveParagraphs(
          copy,
          id('first'),
          paragraphs('alpha one words', 'beta two words', 'gamma three words'),
        ),
      'Three changes',
    );
    const [first, second] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [first!.key], 'approved');
    await markProposal(opened, 'p', [second!.key], 'denied');
    expect(await applyDecided(opened, ['p'])).toEqual({
      made: [id('first')],
      left: true,
      subjects: ['Three changes'],
      parts: [
        { name: 'p', subject: 'Three changes', approved: 1, denied: 1, changes: 3, left: true },
      ],
      already: [],
      files: [
        `${PROPOSALS}/p.marks.json`,
        `${PROPOSALS}/p.patch`,
        `Files/Data/${id('first')}/content.rtf`,
        'Files/Data/docs.checksum',
        'Fixture.scrivx',
      ],
    });
    expect(await words(opened, id('first'))).toEqual([
      'alpha one words',
      'beta words',
      'gamma words',
    ]);
    const folder = inWindow(opened.project.dir, PROPOSALS);
    expect(await isThere(opened.files.promises, `${folder}/p.marks.json`)).toBe(false);
    const left = readPatch(await opened.files.promises.readFile(`${folder}/p.patch`));
    expect(left.subject).toBe('Three changes');
    expect(
      left.files.every(({ now }) => now?.startsWith(`docs/${folderOf(opened.project.dir)}/`)),
    ).toBe(true);
    const [last] = (await compareProposal(opened, 'p')).changes;
    expect(last!.lines).toEqual({ part: 'content', from: 2, to: 3 });
    await markProposal(opened, 'p', [last!.key], 'approved');
    expect(await applyDecided(opened, ['p'])).toEqual({
      made: [id('first')],
      left: false,
      subjects: ['Three changes'],
      parts: [
        { name: 'p', subject: 'Three changes', approved: 1, denied: 0, changes: 1, left: false },
      ],
      already: [],
      files: [
        `${PROPOSALS}/p.marks.json`,
        `${PROPOSALS}/p.patch`,
        `Files/Data/${id('first')}/content.rtf`,
        'Files/Data/docs.checksum',
        'Fixture.scrivx',
      ],
    });
    expect(await words(opened, id('first'))).toEqual([
      'alpha one words',
      'beta words',
      'gamma three words',
    ]);
    expect(await isThere(opened.files.promises, `${folder}/p.patch`)).toBe(false);
  });

  it('leaves out what goes in a new item left out', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', async (copy) => {
      const added = await addDocument(copy, undefined);
      await saveDetails(copy, added, { title: 'Added' });
      await saveParagraphs(copy, added, paragraphs('new text'));
    });
    const { changes } = await compareProposal(opened, 'p');
    for (const change of changes) {
      await markProposal(opened, 'p', [change.key], 'denied');
    }
    const before = await words(opened, id('first'));
    expect(await applyDecided(opened, ['p'])).toEqual({
      made: [],
      left: false,
      subjects: ['p'],
      parts: [
        {
          name: 'p',
          subject: 'p',
          approved: 0,
          denied: changes.length,
          changes: changes.length,
          left: false,
        },
      ],
      already: [],
      files: [`${PROPOSALS}/p.marks.json`, `${PROPOSALS}/p.patch`],
    });
    expect(await words(opened, id('first'))).toEqual(before);
    expect(
      opened.project.binder.flatMap(function titles(item): string[] {
        return [item.title ?? '', ...(item.children ?? []).flatMap(titles)];
      }),
    ).not.toContain('Added');
  });

  it("names the files it wrote and removed, and none of the person's own edits", async () => {
    const { dir, id, entries } = await fixture();
    const unread = `${dir}/Files/unread.txt`;
    const opened = await openProject(memoryFiles(entries, [unread]), dir);
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), paragraphs('alpha one words', 'beta words', 'gamma words')),
    );
    const [change] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [change!.key], 'approved');
    await saveParagraphs(opened, id('second'), paragraphs('my own words'));
    const inside = (file: string) => insideProject(dir, file);
    const own = [...opened.files.takeChanges().written.keys()].map(inside);
    const before = new Map(opened.files.all());
    const { files } = await applyDecided(opened, ['p']);
    const { written, removed } = opened.files.takeChanges();
    const rewritten = [...written].flatMap(([file, bytes]) => {
      const was = before.get(file);
      return was && blobName(was) === blobName(bytes) ? [] : [file];
    });
    expect(files).toEqual([...rewritten, ...removed].map(inside).toSorted());
    expect(files).toEqual(
      expect.arrayContaining([`${PROPOSALS}/p.patch`, `${PROPOSALS}/p.marks.json`]),
    );
    const ownDocument = own.filter((file) => file.includes(id('second')));
    expect(ownDocument).not.toEqual([]);
    expect(files.filter((file) => ownDocument.includes(file))).toEqual([]);
    expect(files).not.toContain(inside(unread));
  });

  it('leaves the project as the files are when the save refuses, the patch and marks too', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', async (copy) => {
      await saveDetails(copy, id('second'), { title: 'Renamed' });
      copy.project.templateFolderId = id('first');
      await saveOpen(copy);
    });
    const keys = (await compareProposal(opened, 'p')).changes.map(({ key }) => key);
    await markProposal(opened, 'p', keys, 'approved');
    opened.files.takeChanges();
    const before = new Map(opened.files.all());
    // The opened's files are in memory, and the save of the merge refuses whatever the project
    // holds first. So only a write that fails refuses this save.
    vi.spyOn(opened.files, 'writeAll').mockImplementationOnce(async () => {
      throw new UnsupportedError('a write', 'Write it again');
    });
    await expect(applyDecided(opened, ['p'])).rejects.toThrow('Unsupported: a write');
    const titles = flatten(opened.project.binder).map(({ title }) => title);
    expect(titles).toEqual(['Draft', 'First', 'Second']);
    expect('templateFolderId' in opened.project).toBe(false);
    expect(opened.files.takeChanges().written.size).toBe(0);
    expect(new Map(opened.files.all())).toEqual(before);
    expect((await compareProposal(opened, 'p')).changes.map(({ key }) => key)).toEqual(keys);
    await applyDecided(opened, ['p']);
    expect(opened.project.templateFolderId).toBe(id('first'));
  });
  it('removes a setting the proposal takes out, from the project and the files', async () => {
    const { dir, id, open } = await fixture();
    const opened = await open();
    opened.project.templateFolderId = id('first');
    await saveOpen(opened);
    await propose(opened, 'p', async (copy) => {
      delete copy.project.templateFolderId;
      await saveOpen(copy);
    });
    const keys = (await compareProposal(opened, 'p')).changes.map(({ key }) => key);
    expect(keys).toHaveLength(1);
    await markProposal(opened, 'p', keys, 'approved');
    await applyDecided(opened, ['p']);
    expect('templateFolderId' in opened.project).toBe(false);
    expect('templateFolderId' in (await openProject(opened.files, dir)).project).toBe(false);
  });
});

describe('applying several decided proposals', () => {
  it('makes each proposal decided in one go, and names each once', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(
      opened,
      'p',
      (copy) =>
        saveParagraphs(copy, id('first'), paragraphs('alpha words', 'beta p', 'gamma words')),
      'P',
    );
    await propose(
      opened,
      'q',
      (copy) => saveParagraphs(copy, id('second'), paragraphs('other q')),
      'Q',
    );
    for (const name of ['p', 'q']) {
      for (const { key } of (await compareProposal(opened, name)).changes) {
        await markProposal(opened, name, [key], 'approved');
      }
    }
    const made = await applyDecided(opened, ['p', 'q']);
    expect([made.subjects, made.left]).toEqual([['P', 'Q'], false]);
    expect(await words(opened, id('first'))).toEqual(['alpha words', 'beta p', 'gamma words']);
    expect(await words(opened, id('second'))).toEqual(['other q']);
    expect(await listProposals(opened)).toEqual([]);
  });

  it('leaves a proposal with nothing marked as it is', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) => saveParagraphs(copy, id('second'), paragraphs('other p')));
    await propose(opened, 'q', (copy) =>
      saveParagraphs(copy, id('first'), paragraphs('alpha q', 'beta words', 'gamma words')),
    );
    const [change] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [change!.key], 'approved');
    const pending = inWindow(opened.project.dir, `${PROPOSALS}/q.patch`);
    const before = await opened.files.promises.readFile(pending);
    expect((await applyDecided(opened, ['p', 'q'])).subjects).toEqual(['p']);
    expect(await opened.files.promises.readFile(pending)).toEqual(before);
    expect(await applyDecided(opened, ['q'])).toEqual({
      made: [],
      left: false,
      subjects: [],
      parts: [],
      already: [],
      files: [],
    });
    expect(await opened.files.promises.readFile(pending)).toEqual(before);
  });

  it('takes out each proposal that the project had already, with its marks, and nothing else', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    const same = (copy: OpenProject) => saveParagraphs(copy, id('second'), paragraphs('other p'));
    await propose(opened, 'p', same, 'The words');
    await propose(opened, 'q', same, 'The same words');
    await listProposals(opened);
    expect([await isAlreadyHeld(opened, 'p'), await isAlreadyHeld(opened, 'q')]).toEqual([
      false,
      false,
    ]);
    const [change] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [change!.key], 'approved');
    await markTyped(opened, 'q', ['an older change'], false);
    // The project had not the words of q as the call came, so q stays until the next one.
    expect(await applyDecided(opened, ['p', 'q'])).toMatchObject({
      subjects: ['The words'],
      already: [],
    });
    expect(await isAlreadyHeld(opened, 'q')).toBe(true);
    opened.files.takeChanges();
    const files = ['../proposals/q.marks.json', '../proposals/q.patch'];
    expect(await applyDecided(opened, ['q'])).toEqual({
      made: [],
      left: false,
      subjects: ['The same words'],
      parts: [],
      already: [{ name: 'q', subject: 'The same words' }],
      files,
    });
    const { written, removed } = opened.files.takeChanges();
    expect([
      [...written.keys()],
      [...removed]
        .map((file) => file.split('/').at(-1)!)
        .toSorted((one, other) => one.localeCompare(other)),
    ]).toEqual([[], ['q.marks.json', 'q.patch']]);
    expect(await listProposals(opened)).toEqual([]);
  });

  it('keeps a proposal whose change gave way to the words of the person', async () => {
    const { id, open, entries } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) => saveParagraphs(copy, id('second'), paragraphs('other p')));
    await saveParagraphs(opened, id('second'), paragraphs('mine'));
    const { needs } = (await listProposals(opened))[0]!;
    const blobs = blobsOf(entries, needs);
    expect(await countProposal(opened, 'p', blobs)).toBe(0);
    expect(await isAlreadyHeld(opened, 'p', blobs)).toBe(false);
    expect((await applyDecided(opened, ['p'], blobs)).subjects).toEqual([]);
    expect(await listProposals(opened)).toHaveLength(1);
  });

  it('keeps a proposal of no file or of files outside, and fails where a file can not be read', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    const at = (name: string) => inWindow(opened.project.dir, `${PROPOSALS}/${name}.patch`);
    await writeIn(opened.files.promises, at('bad'), textBytes('no patch'));
    const outside = patchFile('elsewhere/a.txt', textBytes('a\n'), textBytes('b\n'));
    await writeIn(opened.files.promises, at('outside'), writePatch({ files: [outside] }));
    expect((await applyDecided(opened, ['bad', 'outside'])).subjects).toEqual([]);
    expect(await listProposals(opened)).toMatchObject([{ name: 'bad' }, { name: 'outside' }]);
    await propose(opened, 'p', (copy) => saveParagraphs(copy, id('second'), paragraphs('other p')));
    vi.spyOn(opened.files.promises, 'readFile').mockImplementation((file) =>
      Promise.reject(new Error(`EACCES: permission denied, open '${file}'`)),
    );
    await expect(applyDecided(opened, ['p'])).rejects.toThrow('permission denied');
  });

  it('lists and applies no proposal that names a path with ..', async () => {
    const { open } = await fixture();
    const opened = await open();
    const { dir } = opened.project;
    const beside = `${dir}/../beside.txt`;
    await writeIn(opened.files.promises, beside, textBytes('a\n'));
    const path = `${dir.split('/').at(-1)!}/../beside.txt`;
    const leaves = patchFile(path, textBytes('a\n'), textBytes('b\n'));
    const patch = inWindow(dir, `${PROPOSALS}/leaves.patch`);
    await writeIn(opened.files.promises, patch, writePatch({ files: [leaves] }));
    expect(await listProposals(opened)).toMatchObject([
      { name: 'leaves', reason: 'This proposal changes files outside this project.' },
    ]);
    await markProposal(opened, 'leaves', ['a change'], 'approved');
    await expect(applyDecided(opened, ['leaves'])).rejects.toThrow(
      'This proposal changes files outside this project.',
    );
    expect(await opened.files.promises.readFile(beside)).toEqual(textBytes('a\n'));
  });

  it('leaves a proposal whose marks are of none of its changes as it is', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) => saveParagraphs(copy, id('second'), paragraphs('other p')));
    await markProposal(opened, 'p', ['a change no longer there'], 'approved');
    const patch = inWindow(opened.project.dir, `${PROPOSALS}/p.patch`);
    const before = await opened.files.promises.readFile(patch);
    expect((await applyDecided(opened, ['p'])).subjects).toEqual([]);
    expect(await opened.files.promises.readFile(patch)).toEqual(before);
  });

  it('keeps the marks of one while another applied changes the same document before it', async () => {
    const { id, entries, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(
        copy,
        id('first'),
        paragraphs('new start', 'alpha words', 'beta words', 'gamma words'),
      ),
    );
    await propose(opened, 'q', (copy) =>
      saveParagraphs(copy, id('first'), paragraphs('alpha words', 'beta words', 'gamma q')),
    );
    const [late] = (await compareProposal(opened, 'q')).changes;
    await markProposal(opened, 'q', [late!.key], 'approved');
    for (const { key } of (await compareProposal(opened, 'p')).changes) {
      await markProposal(opened, 'p', [key], 'approved');
    }
    await applyDecided(opened, ['p']);
    const { needs } = (await listProposals(opened))[0]!;
    const blobs = blobsOf(entries, needs);
    expect((await compareProposal(opened, 'q', blobs)).changes.map(({ key }) => key)).toEqual([
      late!.key,
    ]);
    expect((await applyDecided(opened, ['q'], blobs)).subjects).toEqual(['q']);
    expect(await words(opened, id('first'))).toEqual([
      'new start',
      'alpha words',
      'beta words',
      'gamma q',
    ]);
  });

  it('keeps what is left against the files the proposal was made against, which git has', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(
        copy,
        id('first'),
        paragraphs('alpha one words', 'beta words', 'gamma three words'),
      ),
    );
    const file = inWindow(opened.project.dir, `${PROPOSALS}/p.patch`);
    const made = readPatch(await opened.files.promises.readFile(file));
    const [first] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [first!.key], 'approved');
    await applyDecided(opened, ['p']);
    const left = readPatch(await opened.files.promises.readFile(file));
    const starting = (patch: typeof made) =>
      Object.fromEntries(patch.files.map(({ was, wasBlob }) => [was, wasBlob]));
    expect(starting(left)).toEqual(
      Object.fromEntries(Object.entries(starting(made)).filter(([was]) => was in starting(left))),
    );
    expect(left.files.map(({ was }) => was)).toContain(
      `docs/${folderOf(opened.project.dir)}/Files/Data/${id('first')}/content.rtf`,
    );
  });
});

describe('a patch of several commits', () => {
  it('is made against the files its first commit was, and makes each commit once', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    const middle = await openProject(memoryFiles(opened.files.all()), opened.project.dir);
    await saveParagraphs(middle, id('first'), paragraphs('alpha one', 'beta words', 'gamma words'));
    const last = await openProject(memoryFiles(middle.files.all()), opened.project.dir);
    await saveParagraphs(last, id('first'), paragraphs('alpha one', 'beta words', 'gamma two'));
    const { dir } = opened.project;
    const content = `${dir}/Files/Data/${id('first')}/content.rtf`;
    const named = `docs/${folderOf(dir)}/Files/Data/${id('first')}/content.rtf`;
    const files = [
      patchFile(
        named,
        await opened.files.promises.readFile(content),
        await middle.files.promises.readFile(content),
      ),
      patchFile(
        named,
        await middle.files.promises.readFile(content),
        await last.files.promises.readFile(content),
      ),
    ];
    await writeIn(
      opened.files.promises,
      inWindow(dir, `${PROPOSALS}/p.patch`),
      writePatch({ files }),
    );
    expect(await listProposals(opened)).toEqual([{ name: 'p', subject: 'p', needs: [], count: 2 }]);
    for (const { key } of (await compareProposal(opened, 'p')).changes) {
      await markProposal(opened, 'p', [key], 'approved');
    }
    await applyDecided(opened, ['p']);
    expect(await words(opened, id('first'))).toEqual(['alpha one', 'beta words', 'gamma two']);
  });

  it('takes a file a commit adds as its own, never as what a later commit was made against', async () => {
    const { dir, open } = await fixture();
    const opened = await open();
    const named = `docs/${folderOf(dir)}/Files/extra.txt`;
    const files = [
      patchFile(named, undefined, textBytes('one\n')),
      patchFile(named, textBytes('one\n'), textBytes('two\n')),
    ];
    await writeIn(
      opened.files.promises,
      inWindow(dir, `${PROPOSALS}/p.patch`),
      writePatch({ files }),
    );
    expect(await listProposals(opened)).toEqual([{ name: 'p', subject: 'p', needs: [], count: 0 }]);
  });
});

/**
 * A proposal that adds a paragraph to First and changes its last, its added one typed over in Edit
 * mode as `typed`, approved there where `approve` says.
 */
async function typedOver(typed: string, approve = false) {
  const { id, open } = await fixture();
  const opened = await open();
  await propose(opened, 'p', (copy) =>
    saveParagraphs(
      copy,
      id('first'),
      paragraphs('alpha words', 'added', 'beta words', 'gamma more words'),
    ),
  );
  const { changes } = await compareProposal(opened, 'p');
  const [added] = changes;
  await saveParagraphs(
    opened,
    id('first'),
    paragraphs('alpha words', typed, 'beta words', 'gamma words'),
  );
  opened.files.takeChanges();
  await markTyped(opened, 'p', [added!.key], approve);
  const other = changes.find(({ key }) => key !== added!.key)!.key;
  return { id, opened, keys: [added!.key], other };
}

/** First's paragraphs once the paragraph the proposal adds is typed over. */
const TYPED = ['alpha words', 'added, typed', 'beta words'];

describe('a change typed over', () => {
  it('stays undecided, and once approved is applied once, as typed', async () => {
    const { id, opened, keys, other } = await typedOver('added, typed');
    const { changes, marks } = await compareProposal(opened, 'p');
    expect(changes.map(({ key }) => key)).toEqual([...keys, other]);
    expect(marks).toEqual({});
    await markProposal(opened, 'p', [keys[0]!], 'approved');
    await markProposal(opened, 'p', [other], 'denied');
    const { files } = await applyDecided(opened, ['p']);
    expect(await words(opened, id('first'))).toEqual([...TYPED, 'gamma words']);
    expect(files).toEqual([
      `${PROPOSALS}/p.marks.json`,
      `${PROPOSALS}/p.patch`,
      `Files/Data/${id('first')}/content.rtf`,
      'Files/Data/docs.checksum',
    ]);
  });

  it('is approved as it is typed over where the setting says', async () => {
    const { opened, keys } = await typedOver('added, typed', true);
    expect((await compareProposal(opened, 'p')).marks).toEqual({ [keys[0]!]: 'approved' });
  });

  it('stays typed over and undecided in what is left, and is applied once when decided later', async () => {
    const { id, opened, keys, other } = await typedOver('added, typed');
    await markProposal(opened, 'p', [other], 'approved');
    expect((await applyDecided(opened, ['p'])).left).toBe(true);
    expect(await words(opened, id('first'))).toEqual([...TYPED, 'gamma more words']);
    const { changes, marks } = await compareProposal(opened, 'p');
    expect([changes.map(({ key }) => key), marks]).toEqual([keys, {}]);
    await markProposal(opened, 'p', [keys[0]!], 'denied');
    await markProposal(opened, 'p', [keys[0]!], undefined);
    await markProposal(opened, 'p', [keys[0]!], 'approved');
    expect((await applyDecided(opened, ['p'])).left).toBe(false);
    expect(await words(opened, id('first'))).toEqual([...TYPED, 'gamma more words']);
  });

  it('is marked once, however often it is typed over', async () => {
    const { opened, keys } = await typedOver('added, typed');
    opened.files.takeChanges();
    await markTyped(opened, 'p', keys, false);
    expect([...opened.files.takeChanges().written.keys()]).toEqual([]);
  });

  it('takes away a mark the file holds that is no mark', async () => {
    const { opened, keys } = await typedOver('added, typed');
    const file = inWindow(opened.project.dir, `${PROPOSALS}/p.marks.json`);
    await writeIn(opened.files.promises, file, textBytes(`{"${keys[0]}":{"mark":"approved"}}`));
    expect((await compareProposal(opened, 'p')).marks).toEqual({});
  });
});

describe('a proposal of every kind of change', () => {
  it('made by hand, with no blobs named and no subject, is made against the project as it stands', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    const twoChanges = (copy: OpenProject) =>
      saveParagraphs(
        copy,
        id('first'),
        paragraphs('alpha one words', 'beta words', 'gamma three words'),
      );
    await propose(opened, 'p', twoChanges, undefined, true);
    expect(await listProposals(opened)).toEqual([{ name: 'p', subject: 'p', needs: [], count: 2 }]);
    const [first] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [first!.key], 'approved');
    expect(await applyDecided(opened, ['p'])).toEqual({
      made: [id('first')],
      left: true,
      subjects: ['p'],
      parts: [{ name: 'p', subject: 'p', approved: 1, denied: 0, changes: 2, left: true }],
      already: [],
      files: [
        `${PROPOSALS}/p.marks.json`,
        `${PROPOSALS}/p.patch`,
        `Files/Data/${id('first')}/content.rtf`,
        'Files/Data/docs.checksum',
        'Fixture.scrivx',
      ],
    });
    expect(
      readPatch(
        await opened.files.promises.readFile(inWindow(opened.project.dir, `${PROPOSALS}/p.patch`)),
      ).subject,
    ).toBeUndefined();
  });

  it('reads a patch that deletes a file the project keeps beside its own', async () => {
    const { dir, open } = await fixture();
    const opened = await open();
    await writeIn(opened.files.promises, `${dir}/Files/extra.txt`, textBytes('extra\n'));
    await propose(opened, 'p', (copy) => removeIn(copy.files.promises, `${dir}/Files/extra.txt`));
    expect((await compareProposal(opened, 'p')).changes).toEqual([]);
  });

  it('waits for a patch not read yet', async () => {
    const { dir, entries } = await fixture();
    const patch = inWindow(dir, `${PROPOSALS}/p.patch`);
    const opened = await openProject(memoryFiles(entries, [patch]), dir);
    await writeIn(opened.files.promises, inWindow(dir, `${PROPOSALS}/q.patch`), textBytes(''));
    await removeIn(opened.files.promises, inWindow(dir, `${PROPOSALS}/q.patch`));
    await expect(listProposals(opened)).rejects.toThrow(notRead(patch));
    await expect(compareProposal(opened, 'p')).rejects.toThrow(notRead(patch));
  });

  it('waits for a document not read in yet, to count the changes', async () => {
    const { dir, id, entries, open } = await fixture();
    const full = await open();
    await propose(full, 'p', (copy) => saveParagraphs(copy, id('first'), paragraphs('alpha')));
    const patch = inWindow(dir, `${PROPOSALS}/p.patch`);
    const unread = `${dir}/Files/Data/${id('second')}/content.rtf`;
    const files = entries.filter(([file]) => file !== unread);
    const opened = await openProject(
      memoryFiles([...files, [patch, await full.files.promises.readFile(patch)]], [unread]),
      dir,
    );
    await expect(listProposals(opened)).rejects.toThrow(notRead(unread));
  });

  it('moves and renames an item as one change of the item, and its synopsis as another', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', async (copy) => {
      await saveDetails(copy, id('second'), { title: 'Renamed' });
      await dropItem(copy, id('second'), id('first'), 'before');
      await saveDetails(copy, id('first'), { synopsis: 'In short' });
    });
    const { changes } = await compareProposal(opened, 'p');
    expect(changes.map(({ section }) => section).toSorted()).toEqual(
      [id('first'), id('second')].toSorted(),
    );
    await markProposal(
      opened,
      'p',
      [changes.find(({ section }) => section === id('second'))!.key],
      'approved',
    );
    await markProposal(
      opened,
      'p',
      [changes.find(({ section }) => section === id('first'))!.key],
      'denied',
    );
    expect(await applyDecided(opened, ['p'])).toEqual({
      made: [],
      left: false,
      subjects: ['p'],
      parts: [{ name: 'p', subject: 'p', approved: 1, denied: 1, changes: 2, left: false }],
      already: [],
      files: [`${PROPOSALS}/p.marks.json`, `${PROPOSALS}/p.patch`, 'Fixture.scrivx'],
    });
    const titles = opened.project.binder.flatMap(({ children }) =>
      children.map(({ title }) => title),
    );
    expect(titles).toContain('Renamed');
  });

  it('leaves out an item made in a new folder left out', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', async (copy) => {
      const folder = await addFolder(copy, id('second'));
      await saveDetails(copy, folder, { title: 'New folder' });
      const inner = await addDocument(copy, folder);
      await dropItem(copy, inner, folder, 'into');
      await saveDetails(copy, inner, { title: 'Inner' });
    });
    const { changes } = await compareProposal(opened, 'p');
    const marks = changes.map(({ title }) => (title === 'New folder' ? 'denied' : 'approved'));
    for (const [at, { key }] of changes.entries()) {
      await markProposal(opened, 'p', [key], marks[at]);
    }
    await applyDecided(opened, ['p']);
    const titles = JSON.stringify(opened.project.binder);
    expect(titles).not.toContain('Inner');
    expect(titles).not.toContain('New folder');
  });

  it("names a section of the project's own by its name, and a comment as a change of its own", async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', async (copy) => {
      copy.project.labelSettings.title = 'Kind';
      await saveOpen(copy);
      await saveNoted(copy, id('second'), [{ text: 'other ' }, { text: 'noted' }]);
    });
    const { changes } = await compareProposal(opened, 'p');
    expect(changes.map(({ title, lines }) => [title, lines === undefined])).toEqual([
      ['Project settings', true],
      ['Second', false],
      ['Second', true],
    ]);
    const [settings, ...rest] = changes;
    await markProposal(opened, 'p', [settings!.key], 'denied');
    for (const { key } of rest) {
      await markProposal(opened, 'p', [key], 'approved');
    }
    await applyDecided(opened, ['p']);
    expect(opened.project.labelSettings.title).not.toBe('Kind');
    expect(await words(opened, id('second'))).toEqual(['other noted']);
  });

  it('shows a clash in the binder as nothing the person edited in a document', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) => saveDetails(copy, id('second'), { title: 'Theirs' }));
    const entries = [...opened.files.all()];
    await saveDetails(opened, id('second'), { title: 'Mine' });
    const { needs } = (await listProposals(opened))[0]!;
    expect((await compareProposal(opened, 'p', blobsOf(entries, needs))).edited).toEqual([]);
  });

  it('makes the approved changes of one document of two', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', async (copy) => {
      await saveParagraphs(
        copy,
        id('first'),
        paragraphs('alpha one words', 'beta words', 'gamma words'),
      );
      await saveParagraphs(copy, id('second'), paragraphs('other words'));
    });
    const { changes } = await compareProposal(opened, 'p');
    for (const change of changes) {
      await markProposal(
        opened,
        'p',
        [change.key],
        change.section === id('second') ? 'approved' : 'denied',
      );
    }
    await applyDecided(opened, ['p']);
    expect(await words(opened, id('first'))).toEqual(['alpha words', 'beta words', 'gamma words']);
    expect(await words(opened, id('second'))).toEqual(['other words']);
  });

  it('keeps an unmarked new item as what is left', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', async (copy) => {
      await saveParagraphs(
        copy,
        id('first'),
        paragraphs('alpha one words', 'beta words', 'gamma words'),
      );
      await saveDetails(copy, await addDocument(copy, undefined), { title: 'Added' });
    });
    const { changes } = await compareProposal(opened, 'p');
    await markProposal(
      opened,
      'p',
      [changes.find(({ section }) => section === id('first'))!.key],
      'approved',
    );
    expect((await applyDecided(opened, ['p'])).left).toBe(true);
    expect((await compareProposal(opened, 'p')).changes.map(({ title }) => title)).toEqual([
      'Added',
    ]);
  });

  it('keeps the text of an unmarked new document, and of one it deletes, in what is left', async () => {
    const { dir, id, open } = await fixture();
    const opened = await open();
    opened.project.binder.push(newBinderItem('TrashFolder', 'Trash'));
    await saveOpen(opened);
    await trashDocument(opened, id('second'));
    let fresh = '';
    await propose(opened, 'p', async (copy) => {
      await saveParagraphs(copy, id('first'), paragraphs('alpha', 'beta words', 'gamma words'));
      fresh = await addDocument(copy, undefined);
      await saveParagraphs(copy, fresh, paragraphs('new text'));
      await deleteDocument(copy, id('second'));
    });
    const { changes } = await compareProposal(opened, 'p');
    const ofFirst = changes.find(({ section }) => section === id('first'))!;
    await markProposal(opened, 'p', [ofFirst.key], 'approved');
    expect((await applyDecided(opened, ['p'])).left).toBe(true);
    const left = readPatch(
      await opened.files.promises.readFile(inWindow(dir, `${PROPOSALS}/p.patch`)),
    );
    const textOf = (item: string) => `docs/${folderOf(dir)}/Files/Data/${item}/content.rtf`;
    const texts = left.files
      .map(({ was, now }) => [was, now])
      .filter((sides) => sides.some((side) => side?.endsWith('content.rtf')));
    expect(texts).toHaveLength(2);
    expect(texts).toContainEqual([undefined, textOf(fresh)]);
    expect(texts).toContainEqual([textOf(id('second')), undefined]);
  });
});

/** The words each change of a proposal made by `change` says, in order. */
async function said(change: (copy: OpenProject, id: Id) => unknown) {
  const { id, open } = await fixture();
  const opened = await open();
  await propose(opened, 'p', (copy) => change(copy, id));
  return (await compareProposal(opened, 'p')).changes.map((row) => row.words);
}

describe("a change's row, in words", () => {
  it('opens a new item with its first eight words, past empty lines and a first line that is its title', async () => {
    expect(
      await said(async (copy) => {
        const added = await addDocument(copy, undefined);
        await saveDetails(copy, added, { title: 'Fresh Start' });
        await saveParagraphs(
          copy,
          added,
          paragraphs('', 'Fresh start', 'one two three four five six seven eight nine'),
        );
      }),
    ).toEqual(['one two three four five six seven eight…']);
  });

  it("says an item's notes before and after", async () => {
    expect(
      await said((copy, id) => saveDetails(copy, id('first'), { notes: 'Check the list items' })),
    ).toEqual(['Notes: (none) → Check the list items']);
  });

  it("says an item's synopsis before and after", async () => {
    expect(
      await said((copy, id) => saveDetails(copy, id('first'), { synopsis: 'A short one' })),
    ).toEqual(['Synopsis: (none) → A short one']);
  });

  it('says nothing of a new item whose text is only its title', async () => {
    expect(
      await said(async (copy) => {
        const added = await addDocument(copy, undefined);
        await saveDetails(copy, added, { title: 'Fresh Start' });
        await saveParagraphs(copy, added, paragraphs('Fresh start', ''));
      }),
    ).toEqual([undefined]);
  });

  it('shortens a long value to its first forty characters', async () => {
    const long = 'Check every list item against the manual before the launch';
    expect(await said((copy, id) => saveDetails(copy, id('first'), { notes: long }))).toEqual([
      'Notes: (none) → Check every list item against the manual…',
    ]);
  });

  it("says an item's custom metadata before and after, and the new field's definition by its section alone", async () => {
    expect(
      await said(async (copy, id) => {
        copy.project.customFields.push(newCustomField(copy.project.customFields, 'Path', 'Text'));
        await saveOpen(copy);
        await saveDetails(copy, id('first'), { custom: { path: 'a.md' } });
      }),
    ).toEqual([undefined, 'Custom metadata: (none) → a.md']);
  });

  it('says where an item moved from and to, each path in full', async () => {
    expect(await said((copy, id) => dropItem(copy, id('second'), id('first'), 'into'))).toEqual([
      'Moved: Draft → Draft / First',
    ]);
  });

  it('says a move to the top of the binder', async () => {
    expect(
      await said((copy, id) => dropItem(copy, id('second'), copy.project.binder[0]!.id, 'after')),
    ).toEqual(['Moved: Draft → Top of the binder']);
  });

  it('says a move to the Trash, which is how a page is removed', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    opened.project.binder.push(newBinderItem('TrashFolder', 'Trash'));
    // The project's save writes the Trash folder, with what goes in it first.
    await trashDocument(opened, id('first'));
    await propose(opened, 'p', (copy) => trashDocument(copy, id('second')));
    expect((await compareProposal(opened, 'p')).changes.map((row) => row.words)).toEqual([
      'Moved to the Trash: Draft → Trash',
    ]);
  });

  it('says a move among the items beside it by its places', async () => {
    expect(await said((copy, id) => dropItem(copy, id('second'), id('first'), 'before'))).toEqual([
      'Moved among the items beside it: Place 2 → Place 1',
    ]);
  });

  it('says an item deleted for good as Removed', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    opened.project.binder.push(newBinderItem('TrashFolder', 'Trash'));
    await trashDocument(opened, id('second'));
    await propose(opened, 'p', (copy) => deleteDocument(copy, id('second')));
    expect((await compareProposal(opened, 'p')).changes.map((row) => row.words)).toEqual([
      'Removed',
    ]);
  });

  it('says a new item by its text alone, as one change with its notes and synopsis', async () => {
    expect(
      await said(async (copy) => {
        const added = await addDocument(copy, undefined);
        await saveDetails(copy, added, {
          title: 'Fresh',
          notes: 'Its notes',
          synopsis: 'Its synopsis',
        });
        await saveParagraphs(copy, added, paragraphs('hello there'));
      }),
    ).toEqual(['hello there']);
  });

  it("says an item's notes taken away", async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await saveDetails(opened, id('first'), { notes: 'old notes' });
    await propose(opened, 'p', (copy) => saveDetails(copy, id('first'), { notes: '' }));
    expect((await compareProposal(opened, 'p')).changes.map((row) => row.words)).toEqual([
      'Notes: old notes → (none)',
    ]);
  });

  it('says a title given to an untitled item', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await saveDetails(opened, id('second'), { title: '' });
    await propose(opened, 'p', (copy) => saveDetails(copy, id('second'), { title: 'Named' }));
    expect((await compareProposal(opened, 'p')).changes.map((row) => row.words)).toEqual([
      'Title: (none) → Named',
    ]);
  });

  it('reads an item the binder holds with no metadata as having none', async () => {
    const { dir, id, entries } = await fixture();
    const scrivx = `${dir}/Fixture.scrivx`;
    const bare = entries.map(([file, bytes]): [string, Uint8Array] => {
      if (file !== scrivx) {
        return [file, bytes];
      }
      const xml = new TextDecoder().decode(bytes);
      const at = xml.indexOf(`UUID="${id('second')}"`);
      const from = xml.indexOf('<MetaData>', at);
      const to = xml.indexOf('</MetaData>', from) + '</MetaData>'.length;
      return [file, textBytes(xml.slice(0, from) + xml.slice(to))];
    });
    const opened = await openProject(memoryFiles(bare), dir);
    await propose(opened, 'p', (copy) => saveDetails(copy, id('second'), { title: 'Renamed' }));
    expect((await compareProposal(opened, 'p')).changes.map((row) => row.words)).toEqual([
      'Title: Second → Renamed',
    ]);
  });

  it('says whether an item is included in the compile, before and after', async () => {
    expect(await said((copy, id) => saveDetails(copy, id('first'), { include: false }))).toEqual([
      'Include in Compile: Yes → No',
    ]);
  });
});

/** A patch's date as `git format-patch` writes it, and the same moment as a number. */
const DATE = 'Thu, 19 Nov 2026 10:00:00 +0000';

describe('a dated proposal', () => {
  it('is listed with its date, and keeps it in what is left once some of it is applied', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), paragraphs('alpha one words', 'beta words', 'gamma two')),
    );
    const file = inWindow(opened.project.dir, `${PROPOSALS}/p.patch`);
    await writeIn(
      opened.files.promises,
      file,
      writePatch({ ...readPatch(await opened.files.promises.readFile(file)), date: DATE }),
    );
    expect(await listProposals(opened)).toEqual([
      { name: 'p', subject: 'p', needs: [], dated: Date.parse(DATE), count: 2 },
    ]);
    const [first] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [first!.key], 'approved');
    await applyDecided(opened, ['p']);
    expect(readPatch(await opened.files.promises.readFile(file)).date).toBe(DATE);
  });

  it('is listed without a date it can not read', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    await propose(opened, 'p', (copy) => saveParagraphs(copy, id('second'), paragraphs('another')));
    const file = inWindow(opened.project.dir, `${PROPOSALS}/p.patch`);
    await writeIn(
      opened.files.promises,
      file,
      writePatch({ ...readPatch(await opened.files.promises.readFile(file)), date: 'soon' }),
    );
    expect(await listProposals(opened)).toEqual([{ name: 'p', subject: 'p', needs: [], count: 1 }]);
  });
});

describe('proposals written or removed on disk', () => {
  it('are taken as they are there, with nothing of the window to save', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    const later = await open();
    await propose(later, 'p', (copy) => saveParagraphs(copy, id('second'), paragraphs('another')));
    const file = `${PROPOSALS}/p.patch`;
    const marks = `${PROPOSALS}/p.marks.json`;
    opened.files.takeChanges();
    takeProposals(
      opened,
      [
        [file, await later.files.promises.readFile(inWindow(later.project.dir, file))],
        [marks, textBytes('{}')],
      ],
      [],
    );
    expect(await listProposals(opened)).toEqual([{ name: 'p', subject: 'p', needs: [], count: 1 }]);
    const { written, removed } = opened.files.takeChanges();
    expect([...written.keys(), ...removed]).toEqual([]);
    takeProposals(opened, [], [file, marks]);
    expect(await listProposals(opened)).toEqual([]);
  });

  it('are read against the project as it stands once a patch is written again', async () => {
    const { id, open } = await fixture();
    const opened = await open();
    const changing = (made: string) => (copy: OpenProject) =>
      saveParagraphs(copy, id('first'), paragraphs(made, 'beta words', 'gamma words'));
    await propose(opened, 'p', changing('alpha theirs'), undefined, true);
    expect((await listProposals(opened))[0]!.count).toBe(1);
    await saveParagraphs(
      opened,
      id('first'),
      paragraphs('alpha mine', 'beta words', 'gamma words'),
    );
    const later = await openProject(memoryFiles(opened.files.all()), opened.project.dir);
    await propose(later, 'p', changing('alpha again'), undefined, true);
    const file = `${PROPOSALS}/p.patch`;
    takeProposals(
      opened,
      [[file, await later.files.promises.readFile(inWindow(later.project.dir, file))]],
      [],
    );
    expect((await listProposals(opened))[0]!.count).toBe(1);
    expect((await compareProposal(opened, 'p')).changes.map((row) => row.words)).toEqual([
      'alpha again',
    ]);
  });
});

/**
 * Why a patch made by hand of `files`, with no blobs named, fits the project no longer, once the
 * person has done `since`.
 */
async function whyNot(
  files: (at: (path: string) => string, id: Id) => PatchFile[],
  since: (opened: OpenProject, id: Id) => unknown = () => {},
) {
  const { dir, id, open } = await fixture();
  const opened = await open();
  await since(opened, id);
  const made = files((path) => `docs/${folderOf(dir)}/${path}`, id).map(
    ({ wasBlob: _was, nowBlob: _now, ...plain }) => plain,
  );
  await writeIn(
    opened.files.promises,
    inWindow(dir, `${PROPOSALS}/p.patch`),
    writePatch({ files: made }),
  );
  expect(await listProposals(opened)).toEqual([{ name: 'p', subject: 'p', needs: [] }]);
  return compareProposal(opened, 'p');
}

const was = textBytes('was\n');
const now = textBytes('now\n');

/** The person's own notes and synopsis for the first item. */
const mine = (opened: OpenProject, id: Id) =>
  saveDetails(opened, id('first'), { notes: 'mine', synopsis: 'mine' });

describe('a proposal that no longer fits', () => {
  it("says a document's text has changed, by its title", async () => {
    await expect(
      whyNot(
        (at, id) => [patchFile(at(`Files/Data/${id('first')}/content.rtf`), was, now)],
        (opened, id) => saveParagraphs(opened, id('first'), paragraphs('mine')),
      ),
    ).rejects.toThrow(
      'This proposal no longer fits: “First” has changed since someone made this proposal.',
    );
  });

  it("says an item's notes and synopsis have changed", async () => {
    await expect(
      whyNot((at, id) => [patchFile(at(`Files/Data/${id('first')}/notes.rtf`), was, now)], mine),
    ).rejects.toThrow(
      'This proposal no longer fits: the notes of “First” have changed since someone made this proposal.',
    );
    await expect(
      whyNot((at, id) => [patchFile(at(`Files/Data/${id('first')}/synopsis.txt`), was, now)], mine),
    ).rejects.toThrow(
      'This proposal no longer fits: the synopsis of “First” has changed since someone made this proposal.',
    );
  });

  it("says the binder or the project's settings have changed", async () => {
    await expect(
      whyNot((at) => [patchFile(at('Files/Data/docs.checksum'), was, now)]),
    ).rejects.toThrow(
      'This proposal no longer fits: the binder has changed since someone made this proposal.',
    );
    await expect(
      whyNot(
        (at) => [patchFile(at('Settings/ui.ini'), was, now)],
        (opened) =>
          writeIn(
            opened.files.promises,
            `${opened.project.dir}/Settings/ui.ini`,
            textBytes('mine\n'),
          ),
      ),
    ).rejects.toThrow(
      "This proposal no longer fits: the project's settings have changed since someone made this proposal.",
    );
  });

  it('says what it changes is no longer in the project, as a document where its item is gone too', async () => {
    await expect(
      whyNot((at, id) => [patchFile(at(`Files/Data/${id('first')}/notes.rtf`), was, now)]),
    ).rejects.toThrow(
      'This proposal no longer fits: the notes of “First” are no longer in the project.',
    );
    await expect(
      whyNot((at, id) => [patchFile(at(`Files/Data/${id('first')}/synopsis.txt`), was, now)]),
    ).rejects.toThrow(
      'This proposal no longer fits: the synopsis of “First” is no longer in the project.',
    );
    await expect(
      whyNot((at) => [patchFile(at('Files/Data/GONE/content.rtf'), was, now)]),
    ).rejects.toThrow('This proposal no longer fits: a document is no longer in the project.');
    await expect(whyNot((at) => [patchFile(at('Settings/ui.ini'), was, now)])).rejects.toThrow(
      "This proposal no longer fits: the project's settings are no longer in the project.",
    );
  });

  it('says a file that is no patch it can read is one', async () => {
    const opened = await (await fixture()).open();
    const path = `docs/${folderOf(opened.project.dir)}/Files/x.txt`;
    await writeIn(
      opened.files.promises,
      inWindow(opened.project.dir, `${PROPOSALS}/early.patch`),
      textBytes(
        `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,3 +1,3 @@\n a\n`,
      ),
    );
    expect(await listProposals(opened)).toEqual([
      {
        name: 'early',
        subject: 'early',
        reason: "This file isn't a patch GrimSpec can read.",
        needs: [],
      },
    ]);
  });
});
