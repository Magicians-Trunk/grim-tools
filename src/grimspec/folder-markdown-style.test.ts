import * as fs from 'node:fs';
import * as path from 'node:path';
import { openProject, projectDocuments } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { hasDraftText } from './folder-markdown-style.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** The item of the Draft that the tests write in. */
const ITEM = 'INTRO';

/** A project whose Draft has this text in one item, and no other. */
async function drafted(text?: string) {
  const scriv = writeProject(path.join(newFolder(), 'Book.scriv'));
  const data = path.join(scriv, 'Files', 'Data');
  for (const each of fs.readdirSync(data)) {
    fs.rmSync(path.join(data, each), { recursive: true });
  }
  if (text !== undefined) {
    writeFiles([[path.join(data, ITEM, 'content.rtf'), `{\\rtf1\\ansi ${text}}`]]);
  }
  const project = await openProject(scriv);
  const { promises } = projectDocuments(project.dir, project.files);
  return { project, promises };
}

describe('the text of a Draft', () => {
  it('is what its items hold', async () => {
    const empty = await drafted();
    expect(await hasDraftText(empty.project, empty.promises)).toBe(false);
    const written = await drafted('Words');
    expect(await hasDraftText(written.project, written.promises)).toBe(true);
  });

  it('is what an Undo is about to give an item, in place of what the item holds', async () => {
    const empty = await drafted();
    const words = {
      [ITEM]: [{ text: [{ text: '' }] }, { text: [{ text: 'Wo' }, { text: 'rds' }] }],
    };
    expect(await hasDraftText(empty.project, empty.promises, words)).toBe(true);
    const written = await drafted('Words');
    const none = { [ITEM]: [{ text: [{ text: '' }] }] };
    expect(await hasDraftText(written.project, written.promises, none)).toBe(false);
    expect(await hasDraftText(written.project, written.promises, { [ITEM]: [] })).toBe(false);
  });
});
