/** Typing over a proposal of a document, and what the project's file is once each change is decided. */
import { memoryProject, openDocument, openProject, saveParagraphs } from './open-project.ts';
import { compareProposal, propose, proposedDocument } from './proposing.ts';
import type { OpenProject } from '../src/proposal/open-project.ts';
import { ownedText } from '../src/proposal/owned-text.ts';
import { wordsOf as plainOf } from '../src/proposal/proposal-typed.ts';
import { blobName } from '../src/proposal/patch-write.ts';
import { markProposal, markTyped } from '../src/proposal/proposal-marks.ts';
import type { Mark } from '../src/proposal/proposal-reading.ts';
import { applyDecided, listProposals } from '../src/proposal/proposals.ts';
import { memoryFiles } from 'scriv-tools';
import type { WrittenParagraph } from 'scriv-tools';

/** Paragraphs as the app reads them: a blank one has no text. */
export const paragraphsOf = (...texts: string[]): WrittenParagraph[] =>
  texts.map((text) => ({ text: text === '' ? [] : [{ text }] }));

/** Each paragraph's words, without its notes. */
export const wordsOf = (paragraphs: readonly WrittenParagraph[]) => paragraphs.map(plainOf);

const made = memoryProject({ items: [{ key: 'first', title: 'First', text: 'one' }] });

/** A project whose document holds some paragraphs, with a proposal, p, that makes others of them. */
export async function proposingOver(was: WrittenParagraph[], proposed: WrittenParagraph[]) {
  const { dir, files, id } = await made;
  const first = id('first');
  const opened = await openProject(memoryFiles(files.all()), dir);
  await saveParagraphs(opened, first, was);
  await propose(opened, 'p', (copy) => saveParagraphs(copy, first, proposed));
  await listProposals(opened);
  const base = [...opened.files.all().values()];

  /** The project opened again from its files, with what git gives of those that the proposal starts from. */
  async function reopened() {
    const again = await openProject(memoryFiles(opened.files.all()), dir);
    const { needs } = (await listProposals(again))[0]!;
    const blobs = base.flatMap((bytes): [string, Uint8Array][] => {
      const need = needs.find((each) => blobName(bytes).startsWith(each));
      return need === undefined ? [] : [[need, bytes]];
    });
    return { again, blobs };
  }

  /** The document's paragraphs in an open project. */
  const held = async (from: OpenProject) => wordsOf(await openDocument(from, first));

  return {
    opened,
    first,
    reopened,
    /** The document as the project's file holds it. */
    file: () => held(opened),
    /** The document's paragraphs as the proposal makes them, as the editor reads them. */
    proposed: async () => (await proposedDocument(opened, 'p', first)).proposed,
    /** Types over the proposal, as Edit and Markdown mode do, and saves. It gives the changes reached. */
    async type(typed: WrittenParagraph[], approve = false) {
      const { ours, proposed: text, lines, changes } = await proposedDocument(opened, 'p', first);
      const owned = ownedText(ours, text, typed, lines, changes);
      await saveParagraphs(opened, first, owned.paragraphs);
      await markTyped(opened, 'p', owned.approved, approve, owned.places);
      return owned;
    },
    /** What the editor shows once the project is opened again. */
    async shown() {
      const { again, blobs } = await reopened();
      return await proposedDocument(again, 'p', first, blobs);
    },
    /** The document once every change is marked so and applied, in the project opened again. */
    async decided(mark: Mark) {
      const { again, blobs } = await reopened();
      const { changes } = await compareProposal(again, 'p', blobs);
      await markProposal(
        again,
        'p',
        changes.map(({ key }) => key),
        mark,
      );
      const { left } = await applyDecided(again, ['p'], blobs);
      return { left, file: await held(again) };
    },
  };
}
