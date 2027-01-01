import { isThere } from '../../test/is-there.ts';
import {
  memoryProject,
  openDocument,
  openProject,
  saveParagraphs,
} from '../../test/open-project.ts';
import { compareProposal, propose } from '../../test/proposing.ts';
import { writeIn } from '../grimspec/file-steps.ts';
import { PROPOSALS, inWindow } from '../grimspec/kept-files.ts';
import type { OpenProject } from './open-project.ts';
import { markProposal } from './proposal-marks.ts';
import { settleShared, sharedVersions, takeVersion, versionText } from './proposal-shared.ts';
import { applyDecided } from './proposals.ts';
import { memoryFiles, textBytes } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';

const paragraphs = (...texts: string[]) => texts.map((text) => ({ text: [{ text }] }));

/** Each paragraph's words, in a document of the opened. */
const words = async (opened: OpenProject, id: string) =>
  (await openDocument(opened, id)).map(({ text }) => text.map((piece) => piece.text).join(''));

/**
 * A project whose First holds three paragraphs, and three proposals: p and q change its second
 * paragraph each their own way, p its third too, and r only its third.
 */
async function twoOnOne() {
  const { dir, files, id } = await memoryProject({
    items: [{ key: 'first', title: 'First', text: 'one' }],
  });
  const opened = await openProject(memoryFiles([...files.all()]), dir);
  const first = id('first');
  await saveParagraphs(opened, first, paragraphs('alpha words', 'beta words', 'gamma words'));
  opened.files.takeChanges();
  const making =
    (...texts: string[]) =>
    (copy: OpenProject) =>
      saveParagraphs(copy, first, paragraphs(...texts));
  await propose(opened, 'p', making('alpha words', 'beta p', 'gamma p'), 'Beta as p');
  await propose(opened, 'q', making('alpha words', 'beta q', 'gamma words'));
  await propose(opened, 'r', making('alpha words', 'beta words', 'gamma r'), 'Gamma as r');
  const keyOf = async (name: string, text: string) =>
    (await compareProposal(opened, name)).changes.find(({ words: said }) => said === text)!.key;
  return { opened, first, keyOf };
}

const patch = async (opened: OpenProject, name: string) =>
  await isThere(opened.files.promises, inWindow(opened.project.dir, `${PROPOSALS}/${name}.patch`));

describe('two proposals that change one paragraph', () => {
  it("give that paragraph's change each proposal's version, the one chosen first", async () => {
    const { opened, first, keyOf } = await twoOnOne();
    const shared = await sharedVersions(opened, 'p', ['q', 'r']);
    expect(shared).toEqual({
      [await keyOf('p', 'beta p')]: [
        { proposal: 'p', subject: 'Beta as p', key: await keyOf('p', 'beta p'), text: 'beta p' },
        { proposal: 'q', subject: 'q', key: await keyOf('q', 'beta q'), text: 'beta q' },
      ],
      [await keyOf('p', 'gamma p')]: [
        { proposal: 'p', subject: 'Beta as p', key: await keyOf('p', 'gamma p'), text: 'gamma p' },
        { proposal: 'r', subject: 'Gamma as r', key: await keyOf('r', 'gamma r'), text: 'gamma r' },
      ],
    });
    expect(await sharedVersions(opened, 'q', ['p'])).toEqual({
      [await keyOf('q', 'beta q')]: [
        { proposal: 'q', subject: 'q', key: await keyOf('q', 'beta q'), text: 'beta q' },
        { proposal: 'p', subject: 'Beta as p', key: await keyOf('p', 'beta p'), text: 'beta p' },
      ],
    });
    expect(await words(opened, first)).toEqual(['alpha words', 'beta words', 'gamma words']);
  });

  it('give none where no other proposal changes the same paragraph', async () => {
    const { opened } = await twoOnOne();
    expect(await sharedVersions(opened, 'q', ['r'])).toEqual({});
  });

  it('are those that put paragraphs in at one place of one document', async () => {
    const { dir, files, id } = await memoryProject({
      items: [
        { key: 'first', title: 'First', text: 'one' },
        { key: 'second', title: 'Second', text: 'one' },
      ],
    });
    const opened = await openProject(files, dir);
    for (const [name, key, texts] of [
      ['p', 'first', ['one', 'by p']],
      ['q', 'first', ['one', 'by q']],
      ['r', 'first', ['by r', 'one']],
      ['s', 'second', ['one', 'by s']],
    ] as const) {
      await propose(opened, name, (copy) => saveParagraphs(copy, id(key), paragraphs(...texts)));
    }
    const shared = Object.values(await sharedVersions(opened, 'p', ['q', 'r', 's']));
    expect(shared.map((versions) => versions.map(({ text }) => text))).toEqual([['by p', 'by q']]);
  });

  it('fail for a file that can not be read, though the patch can be', async () => {
    const { opened } = await twoOnOne();
    vi.spyOn(opened.files.promises, 'readFile').mockRejectedValue(
      new Error('EACCES: permission denied'),
    );
    await expect(sharedVersions(opened, 'p', ['q'])).rejects.toThrow('permission denied');
  });

  it('pass over a proposal that can not be read', async () => {
    const { opened, keyOf } = await twoOnOne();
    await writeIn(
      opened.files.promises,
      inWindow(opened.project.dir, `${PROPOSALS}/broken.patch`),
      textBytes('diff --git a/x b/x\nBinary files a/x and b/x differ\n'),
    );
    expect(Object.keys(await sharedVersions(opened, 'q', ['broken', 'p']))).toEqual([
      await keyOf('q', 'beta q'),
    ]);
  });

  it('wait for a proposal not read yet', async () => {
    const { opened } = await twoOnOne();
    const qPatch = inWindow(opened.project.dir, `${PROPOSALS}/q.patch`);
    const entries = [...opened.files.all()].filter(([file]) => file !== qPatch);
    const waiting = await openProject(memoryFiles(entries, [qPatch]), opened.project.dir);
    await expect(sharedVersions(waiting, 'p', ['q'])).rejects.toThrow(
      `scriv-tools did not read in the bytes of ${qPatch}.`,
    );
  });

  it("make one version's text: the document as the project has it, with that change alone", async () => {
    const { opened, first, keyOf } = await twoOnOne();
    const made = await versionText(opened, 'p', await keyOf('p', 'beta p'), first);
    expect(made.map(({ text }) => text.map((piece) => piece.text).join(''))).toEqual([
      'alpha words',
      'beta p',
      'gamma words',
    ]);
  });

  it('make the document as the project has it for a change that a proposal no longer makes', async () => {
    const { opened, first } = await twoOnOne();
    expect(await versionText(opened, 'p', 'gone', first)).toEqual(
      await openDocument(opened, first),
    );
  });

  it('once settled with one version, apply as the person left them, both patches go, and the commit takes the document', async () => {
    const { opened, first, keyOf } = await twoOnOne();
    const [p, q] = [await keyOf('p', 'beta p'), await keyOf('q', 'beta q')];
    await takeVersion(opened, { proposal: 'q', key: q }, first, [
      { proposal: 'p', key: p, mark: 'denied', item: first },
      { proposal: 'q', key: q, mark: 'approved', item: first },
    ]);
    await markProposal(opened, 'p', [await keyOf('p', 'gamma p')], 'denied');
    const { subjects, files } = await applyDecided(opened, ['p', 'q']);
    expect(subjects).toEqual(['Beta as p', 'q']);
    expect(files).toContain(`Files/Data/${first}/content.rtf`);
    expect(await words(opened, first)).toEqual(['alpha words', 'beta q', 'gamma words']);
    expect([await patch(opened, 'p'), await patch(opened, 'q'), await patch(opened, 'r')]).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('once joined in place, apply as typed, and keep the changes left undecided', async () => {
    const { opened, first, keyOf } = await twoOnOne();
    const [p, q] = [await keyOf('p', 'beta p'), await keyOf('q', 'beta q')];
    await saveParagraphs(opened, first, paragraphs('alpha words', 'beta p and q', 'gamma words'));
    await settleShared(opened, [
      { proposal: 'p', key: p, mark: 'approved', item: first },
      { proposal: 'q', key: q, mark: 'approved', item: first },
    ]);
    expect((await applyDecided(opened, ['p', 'q'])).left).toBe(true);
    expect(await words(opened, first)).toEqual(['alpha words', 'beta p and q', 'gamma words']);
    expect(await patch(opened, 'q')).toBe(false);
    const left = await compareProposal(opened, 'p');
    expect([left.changes.map(({ words: said }) => said), left.marks]).toEqual([['gamma p'], {}]);
  });
});

describe('the marks of a paragraph two proposals change', () => {
  it('are kept beside each patch as settled, and a mark pressed later keeps them typed over', async () => {
    const { opened, first, keyOf } = await twoOnOne();
    const [p, q] = [await keyOf('p', 'beta p'), await keyOf('q', 'beta q')];
    await settleShared(opened, [
      { proposal: 'p', key: p, mark: 'denied', item: first },
      { proposal: 'q', key: q, mark: 'approved', item: first },
    ]);
    const kept = async (name: string) =>
      JSON.parse(
        new TextDecoder().decode(
          await opened.files.promises.readFile(
            inWindow(opened.project.dir, `${PROPOSALS}/${name}.marks.json`),
          ),
        ),
      );
    expect([await kept('p'), await kept('q')]).toEqual([
      { [p]: { typed: true, mark: 'denied', shared: first } },
      { [q]: { typed: true, mark: 'approved', shared: first } },
    ]);
    expect((await compareProposal(opened, 'p')).marks).toEqual({ [p]: 'denied' });
    await markProposal(opened, 'p', [p], undefined);
    expect(await kept('p')).toEqual({ [p]: { typed: true } });
  });
});

describe('a change that is settled without its document', () => {
  it('keeps the places that the person typed over', async () => {
    const { opened, keyOf } = await twoOnOne();
    const key = await keyOf('p', 'beta p');
    const steps = await settleShared(opened, [{ proposal: 'p', key, mark: 'approved' }]);
    expect(steps).toEqual([{ proposal: 'p', key, is: { mark: 'approved' }, to: undefined }]);
    expect((await compareProposal(opened, 'p')).marks).toEqual({ [key]: 'approved' });
  });
});
