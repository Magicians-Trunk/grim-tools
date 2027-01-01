import { PROPOSAL_TOOLS } from '../../test/proposal-tools.ts';
import {
  addDocument,
  memoryProject,
  openProject,
  saveParagraphs,
} from '../../test/open-project.ts';
import { compareProposal, propose } from '../../test/proposing.ts';
import { PatchError } from './patch-types.ts';
import { blobName } from './patch-write.ts';
import { markProposal } from './proposal-marks.ts';
import { madeWith, proposed } from './proposal-merge.ts';
import { sharedVersions } from './proposal-shared.ts';
import { writtenOf } from './proposal-view.ts';
import { applyDecided, checkProposal, countProposal, listProposals } from './proposals.ts';
import { flatten, memoryFiles, mergeProjects } from 'scriv-tools';
import type { ProjectVersion } from 'scriv-tools';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

// The library's merge, counted, to see which merges the opened makes again and which it keeps.
vi.mock('scriv-tools', async (original) => {
  const library = await original<typeof import('scriv-tools')>();
  return { ...library, mergeProjects: vi.fn<typeof library.mergeProjects>(library.mergeProjects) };
});

afterEach(() => {
  vi.mocked(mergeProjects).mockClear();
});

/** How many merges the project has had made since the last call. */
function mergesMade() {
  const made = vi.mocked(mergeProjects).mock.calls.length;
  vi.mocked(mergeProjects).mockClear();
  return made;
}

const paragraphs = (...texts: string[]) => texts.map((text) => ({ text: [{ text }] }));

/** The first document's three paragraphs, with the first one's words as `first`. */
const firstWith = (first: string) => paragraphs(first, 'beta words', 'gamma words');

/** A project with two documents, open, and the files it starts with. */
async function fixture() {
  const { dir, files, id } = await memoryProject({
    items: [
      { key: 'first', title: 'First', text: 'one' },
      { key: 'second', title: 'Second', text: 'other' },
    ],
  });
  const start = await openProject(memoryFiles([...files.all()]), dir);
  await saveParagraphs(start, id('first'), firstWith('alpha words'));
  const entries: [string, Uint8Array][] = [...start.files.all()];
  return { id, entries, opened: await openProject(memoryFiles(entries), dir) };
}

/** Each paragraph's words, in a document as a proposal's merge makes it. */
const madeWords = async (made: Awaited<ReturnType<typeof proposed>>, id: string) =>
  (await writtenOf({ ...made.merged, proposals: PROPOSAL_TOOLS }, id)).map(({ text }) =>
    text.map((piece) => piece.text).join(''),
  );

/** A document's text, as a version of the project gives it. */
const textIn = ({ documents }: ProjectVersion, id: string) => documents.promises.text(id);

/** A copy of each of the files that `needs` names by blob, as git gives them to the window. */
const blobsOf = (entries: [string, Uint8Array][], needs: string[]) =>
  new Map(
    entries.flatMap(([, bytes]) => {
      const found = needs.find((name) => blobName(bytes).startsWith(name));
      return found ? [[found, bytes.slice()] as const] : [];
    }),
  );

describe('a proposal’s merge', () => {
  it('is made once while the project stays as it is, and again from each change to its files', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', async (copy) => {
      await saveParagraphs(copy, id('first'), firstWith('alpha theirs words'));
      await addDocument(copy, undefined);
    });
    const first = await proposed(opened, 'p', new Map());
    expect(await proposed(opened, 'p', new Map())).toBe(first);
    await saveParagraphs(opened, id('second'), paragraphs('mine'));
    const mine = await proposed(opened, 'p', new Map());
    expect(await madeWords(mine, id('second'))).toEqual(['mine']);
    await saveParagraphs(opened, id('second'), paragraphs('mine again'));
    const again = await proposed(opened, 'p', new Map());
    expect(await madeWords(again, id('second'))).toEqual(['mine again']);
    expect(await proposed(opened, 'p', new Map())).toBe(again);
    const fresh = await addDocument(opened, undefined);
    const items = flatten((await proposed(opened, 'p', new Map())).merged.project.binder);
    expect(items.map((item) => item.id)).toContain(fresh);
  });

  it('takes each document that the proposal leaves alone as the open project read it', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    const { merged } = await proposed(opened, 'p', new Map());
    expect(await textIn(merged, id('second'))).toBe(await textIn(opened, id('second')));
    expect(await textIn(merged, id('first'))).not.toBe(await textIn(opened, id('first')));
    const [base, ours, theirs] = vi.mocked(mergeProjects).mock.lastCall!;
    for (const version of [base, ours, theirs]) {
      expect(await textIn(version, id('second'))).toBe(await textIn(opened, id('second')));
    }
  });

  it('is made with edits, and leaves the documents of the open project as they were', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    const { edits } = await proposed(opened, 'p', new Map());
    const before = await opened.documents.promises.text(id('first'));
    const was = structuredClone(before);
    const made = await madeWith(opened, edits);
    expect(before).toEqual(was);
    expect(await opened.documents.promises.text(id('first'))).toBe(before);
    expect(await made.documents.promises.text(id('second'))).toBe(
      await opened.documents.promises.text(id('second')),
    );
  });

  it('is made once for two calls that need it at one time', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    mergesMade();
    const [one, other, count] = await Promise.all([
      proposed(opened, 'p', new Map()),
      proposed(opened, 'p', new Map()),
      countProposal(opened, 'p'),
    ]);
    expect(other).toBe(one);
    expect(count).toBe(1);
    expect(mergesMade()).toBe(1);
  });

  it('keeps nothing when it fails, for each call that shares it', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    const refused = new Error('EACCES: permission denied');
    mergesMade();
    vi.mocked(mergeProjects).mockRejectedValueOnce(refused);
    const both = await Promise.allSettled([
      proposed(opened, 'p', new Map()),
      countProposal(opened, 'p'),
    ]);
    expect(both.map((each) => 'reason' in each && each.reason)).toEqual([refused, refused]);
    expect(mergesMade()).toBe(1);
    expect(await countProposal(opened, 'p')).toBe(1);
    expect(mergesMade()).toBe(1);
  });

  it('is made again for a call that shares it, once the call that made it stops', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    const stopped = {
      ...opened,
      copyOf: opened,
      proposals: { ...PROPOSAL_TOOLS, isStopped: () => true },
    };
    mergesMade();
    vi.mocked(mergeProjects).mockRejectedValueOnce(new Error('Nobody waits.'));
    const [first, other] = await Promise.allSettled([
      proposed(stopped, 'p', new Map()),
      countProposal(opened, 'p'),
    ]);
    expect([first.status, other]).toEqual(['rejected', { status: 'fulfilled', value: 1 }]);
    expect(mergesMade()).toBe(2);
  });

  it('is not kept from a copy that the open project went on from', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await listProposals(opened);
    const files = memoryFiles([...opened.files.all()]);
    const copy = { ...(await openProject(files, opened.project.dir)), copyOf: opened };
    await saveParagraphs(copy, id('second'), paragraphs('as the copy has it'));
    await saveParagraphs(opened, id('second'), paragraphs('mine'));
    mergesMade();
    expect([await countProposal(copy, 'p'), mergesMade()]).toEqual([1, 1]);
    expect([await countProposal(opened, 'p'), mergesMade()]).toEqual([1, 1]);
  });

  it('is made again for a call after a change that comes while it runs', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    const merge = vi.mocked(mergeProjects).getMockImplementation()!;
    const started = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const going = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    mergesMade();
    for (const [at, start] of started.entries()) {
      vi.mocked(mergeProjects).mockImplementationOnce(async (...versions) => {
        start.resolve();
        await going[at]!.promise;
        return await merge(...versions);
      });
    }
    const before = proposed(opened, 'p', new Map());
    await started[0]!.promise;
    await saveParagraphs(opened, id('second'), paragraphs('mine'));
    const after = proposed(opened, 'p', new Map());
    await started[1]!.promise;
    going[0]!.resolve();
    expect(await madeWords(await before, id('second'))).toEqual(['other']);
    going[1]!.resolve();
    expect(await madeWords(await after, id('second'))).toEqual(['mine']);
    expect(await proposed(opened, 'p', new Map())).toBe(await after);
    expect(mergesMade()).toBe(2);
  });

  it('shares nothing with the merge of another proposal that runs at the same time', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await propose(opened, 'q', (copy) => saveParagraphs(copy, id('second'), paragraphs('theirs')));
    const [p, q] = await Promise.all([
      proposed(opened, 'p', new Map()),
      proposed(opened, 'q', new Map()),
    ]);
    const [first, second] = [id('first'), id('second')];
    expect((await madeWords(p, first))[0]).toBe('alpha theirs');
    expect(await madeWords(p, second)).toEqual(['other']);
    expect((await madeWords(q, first))[0]).toBe('alpha words');
    expect(await madeWords(q, second)).toEqual(['theirs']);
    expect([[...p.base.keys()], [...q.base.keys()]].map((files) => files.join())).toEqual([
      expect.not.stringContaining(second),
      expect.not.stringContaining(first),
    ]);
  });

  it('is kept while the person marks its changes', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    const first = await proposed(opened, 'p', new Map());
    expect(await madeWords(first, id('first'))).toEqual([
      'alpha theirs',
      'beta words',
      'gamma words',
    ]);
    const [change] = (await compareProposal(opened, 'p')).changes;
    await markProposal(opened, 'p', [change!.key], 'approved');
    expect(await proposed(opened, 'p', new Map())).toBe(first);
  });

  it("is not kept for the list, which keeps each proposal's count", async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await propose(opened, 'q', (copy) => saveParagraphs(copy, id('second'), paragraphs('theirs')));
    await propose(opened, 'r', (copy) => addDocument(copy, undefined));
    mergesMade();
    expect((await listProposals(opened)).map(({ count }) => count)).toEqual([1, 1, 1]);
    expect(mergesMade()).toBe(3);
    expect((await listProposals(opened)).map(({ count }) => count)).toEqual([1, 1, 1]);
    expect(mergesMade()).toBe(0);
    await proposed(opened, 'p', new Map());
    expect(mergesMade()).toBe(1);
  });

  it('gives the list a count from the merge it keeps, with no merge of its own', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await proposed(opened, 'p', new Map());
    mergesMade();
    expect((await listProposals(opened)).map(({ count }) => count)).toEqual([1]);
    expect(mergesMade()).toBe(0);
  });

  it('is kept for the proposal last asked about in full, and of the others only what their shared paragraphs read', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await propose(opened, 'q', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha other')),
    );
    await propose(opened, 'r', (copy) => saveParagraphs(copy, id('second'), paragraphs('theirs')));
    mergesMade();
    expect(Object.values(await sharedVersions(opened, 'p', ['q', 'r']))).toHaveLength(1);
    expect(mergesMade()).toBe(3);
    const own = await proposed(opened, 'p', new Map());
    await sharedVersions(opened, 'p', ['q', 'r']);
    expect(mergesMade()).toBe(0);
    await proposed(opened, 'r', new Map());
    expect(mergesMade()).toBe(1);
    expect(await proposed(opened, 'p', new Map())).not.toBe(own);
    expect(mergesMade()).toBe(1);
  });

  it('makes no merge when the window reads every proposal again and nothing has changed', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await propose(opened, 'q', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha other')),
    );
    await propose(opened, 'r', (copy) => saveParagraphs(copy, id('second'), paragraphs('theirs')));
    const readAll = async () => {
      await listProposals(opened);
      for (const name of ['p', 'q', 'r']) {
        await countProposal(opened, name);
        await checkProposal(opened, name);
      }
      await compareProposal(opened, 'p');
      await sharedVersions(opened, 'p', ['q', 'r']);
    };
    await readAll();
    expect(mergesMade()).toBe(4);
    await readAll();
    expect(mergesMade()).toBe(0);
  });

  it("reads each proposal's count, check and shared paragraphs again from its patch once it is written again", async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await propose(opened, 'q', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha other')),
    );
    const textsOfQ = async () =>
      Object.values(await sharedVersions(opened, 'p', ['q'])).flatMap((versions) =>
        versions.filter(({ proposal }) => proposal === 'q').map(({ text }) => text),
      );
    expect(await textsOfQ()).toEqual(['alpha other']);
    expect([await countProposal(opened, 'q'), await checkProposal(opened, 'q')]).toEqual([
      1,
      { problems: [] },
    ]);
    await propose(opened, 'q', async (copy) => {
      await saveParagraphs(copy, id('first'), firstWith('alpha else'));
      await saveParagraphs(copy, id('second'), paragraphs('theirs'));
    });
    mergesMade();
    expect(await textsOfQ()).toEqual(['alpha else']);
    expect([await countProposal(opened, 'q'), await checkProposal(opened, 'q')]).toEqual([
      2,
      { problems: [] },
    ]);
    expect(mergesMade()).toBe(2);
  });

  it('is made once for the proposal Apply Decided applies first, for its check and its apply', async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await propose(opened, 'q', (copy) => saveParagraphs(copy, id('second'), paragraphs('theirs')));
    for (const name of ['p', 'q']) {
      const [change] = (await compareProposal(opened, name)).changes;
      await markProposal(opened, name, [change!.key], 'approved');
    }
    mergesMade();
    expect((await applyDecided(opened, ['p', 'q'])).subjects).toEqual(['p', 'q']);
    // p once for its check and its apply, q for its check, and q again over what p wrote.
    expect(mergesMade()).toBe(3);
  });

  it("is made again once a file changes, from the project's files as they stand", async () => {
    const { id, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await propose(opened, 'q', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha other')),
    );
    const first = await proposed(opened, 'p', new Map());
    await listProposals(opened);
    expect(await proposed(opened, 'p', new Map())).toBe(first);
    mergesMade();
    await saveParagraphs(opened, id('second'), paragraphs('mine'));
    const again = await proposed(opened, 'p', new Map());
    expect(again).not.toBe(first);
    expect(await madeWords(again, id('second'))).toEqual(['mine']);
    expect(await countProposal(opened, 'q')).toBe(1);
    expect(mergesMade()).toBe(2);
  });

  it('is made from the files git gives, in a copy each time as the window sends them, and fails without them', async () => {
    const { id, entries, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await saveParagraphs(opened, id('first'), firstWith('alpha mine'));
    const { needs } = (await listProposals(opened))[0]!;
    const made = await proposed(opened, 'p', blobsOf(entries, needs));
    expect(made.conflicts).not.toEqual([]);
    expect(await proposed(opened, 'p', blobsOf(entries, needs))).toBe(made);
    await expect(proposed(opened, 'p', new Map())).rejects.toThrow(PatchError);
  });

  it('is kept for the base git gives, beside what the shared paragraphs read of another, and fails with none', async () => {
    const { id, entries, opened } = await fixture();
    await propose(opened, 'p', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha theirs')),
    );
    await propose(opened, 'q', (copy) =>
      saveParagraphs(copy, id('first'), firstWith('alpha other')),
    );
    await saveParagraphs(opened, id('first'), firstWith('alpha mine'));
    const [listed, otherListed] = await listProposals(opened);
    const given = blobsOf(entries, [...listed!.needs, ...otherListed!.needs]);
    mergesMade();
    await sharedVersions(opened, 'p', ['q'], [...given]);
    expect(mergesMade()).toBe(2);
    const own = await proposed(opened, 'p', given);
    await sharedVersions(opened, 'p', ['q'], [...given]);
    expect(mergesMade()).toBe(0);
    await expect(proposed(opened, 'p', new Map())).rejects.toThrow(PatchError);
    expect(await proposed(opened, 'p', given)).toBe(own);
    expect(mergesMade()).toBe(0);
  });
});
