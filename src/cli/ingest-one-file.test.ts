import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { flatten, openProject, readModel, readForEditing, readParagraphs } from 'scriv-tools';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { ran } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { ingestScript } from '../../test/graphs.ts';
import { noTools, tools } from '../../test/tool-process.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';
import { BEFORE_INGEST } from '../graph/levels.ts';
import { scrivenerGraph } from '../graph/scrivener-graph.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);
vi.mock(
  'node:child_process',
  async () => (await import('../../test/tool-process.ts')).childProcess,
);

afterEach(noTools);

/**
 * A project whose Ingest stage keeps the folder `docs` beside its `.grimspec`, with a step of Before
 * ingest that takes the folder. The folder holds a `README.md` at its top and one in `guide`.
 */
async function keepingFolder() {
  const top = newFolder();
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const docs = path.join(top, 'docs');
  writeFiles([
    [path.join(docs, 'README.md'), 'Top.\n'],
    [path.join(docs, 'guide', 'README.md'), 'Guide.\n'],
  ]);
  const graph = withIngestSettings(await scrivenerGraph(await readModel(scriv)), {
    rules: {},
    folder: '../docs',
  });
  const fetch = ingestScript('/bin/fetch', { arguments: ['<$outputfolder>'] });
  Object.assign(graph.nodes[BEFORE_INGEST], { nodes: { fetch }, wires: {} });
  fs.writeFileSync(path.join(grimspec, COMPILE_GRAPH_FILE), writeGraph(graph));
  const ingest = (source: string) =>
    ran('item', 'ingest', grimspec, 'id:PART', source, '--allow-tools');
  /** The path of each file and folder that an item of the project keeps, in the binder's order. */
  const paths = async () =>
    flatten((await openProject(scriv)).binder).flatMap(({ metadata }) =>
      Object.values(metadata?.custom ?? {}),
    );
  /** The text of the item of each file, by the path that the item keeps. */
  const textsNow = async () => {
    const { project, documents } = await readForEditing(await openProject(scriv));
    const items = flatten(project.binder).filter(
      ({ type, metadata }) => type === 'Text' && metadata?.custom.targetfile,
    );
    const words: Record<string, string> = {};
    for (const { id, metadata } of items) {
      words[metadata!.custom.targetfile!] = readParagraphs(
        project,
        await documents.promises.text(id),
      )
        .map(({ text }) => text.map((piece) => piece.text).join(''))
        .join('\n');
    }
    return words;
  };
  return { docs, ingest, paths, words: textsNow };
}

describe('item ingest of a part of the folder that the Ingest stage keeps', () => {
  it('updates the item of a file by its path from that folder, and makes no second page', async () => {
    const { docs, ingest, paths } = await keepingFolder();
    const given: string[][] = [];
    tools.held = {
      '/bin/fetch': (args) => {
        given.push(args);
        return {};
      },
    };
    expect((await ingest(docs)).exit).toBe(EXIT.difference);
    const before = await paths();
    expect(before).toEqual(expect.arrayContaining(['README.md', 'guide', 'guide/README.md']));
    const file = path.join(docs, 'guide', 'README.md');
    fs.writeFileSync(file, 'Other words.\n');
    const { exit, stderr } = await ingest(file);
    expect(stderr).toContain('The ingest makes 0 new items, and changes 1.');
    // The layout of this project writes text of its own, so the check names the file that came in.
    expect(exit).toBe(EXIT.difference);
    expect(stderr).toContain(`${file} differs from the compile`);
    expect(stderr).toContain('but 1 file differs');
    expect(await paths()).toEqual(before);
    expect(given).toEqual([[docs], [docs]]);
  });

  it('takes the file through a link to the folder, and stops at a file from another folder', async () => {
    const { docs, ingest, words } = await keepingFolder();
    const given: string[][] = [];
    tools.held = {
      '/bin/fetch': (args) => {
        given.push(args);
        return {};
      },
    };
    await ingest(docs);
    const top = path.dirname(docs);
    fs.symlinkSync(docs, path.join(top, 'alias'));
    writeFiles([
      [path.join(docs, 'guide', 'README.md'), 'Other words.\n'],
      [path.join(top, 'other', 'README.md'), 'Not of this project.\n'],
    ]);
    const linked = await ingest(path.join(top, 'alias', 'guide', 'README.md'));
    expect(linked.stderr).toContain('The ingest makes 0 new items, and changes 1.');
    const now = await words();
    expect(now).toMatchObject({ 'README.md': 'Top.', 'guide/README.md': 'Other words.' });
    const { exit, stderr } = await ingest(path.join(top, 'other', 'README.md'));
    expect(exit).toBe(EXIT.usage);
    expect(stderr).toContain(`that the project keeps, ${docs}.`);
    expect(await words()).toEqual(now);
    expect(given).toEqual([[docs], [docs]]);
  });
});
