import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import {
  flatten,
  openProject,
  readModel,
  saveProject,
  setCustomField,
  targetFileField,
} from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';
import { ran, stdout } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';
import { scrivenerGraph } from '../graph/scrivener-graph.ts';
import { COMPILE_GRAPH_FILE, featureFile } from '../grimspec/grimspec-format.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** The Document suffix of the project's format. */
const SUFFIX = 'The End';

/** The text around the items of each section layout of the format. */
const LAYOUT_TEXT = /<(Prefix|Suffix)[^>]*><!\[CDATA\[\{\\rtf1.*?<\/\1>/gs;

/** Gives the format of a project the Document suffix, as its only text around the items. */
function withSuffix(scriv: string): void {
  const file = path.join(scriv, 'Settings', 'Compile Formats', 'Fixture Format.scrformat');
  const layout = `<Layout><DocumentSuffix>${SUFFIX}</DocumentSuffix></Layout>`;
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(
    file,
    text.replaceAll(LAYOUT_TEXT, '').replace('<Transformations>', `${layout}$&`),
  );
}

/** Has the untitled item of a project compile to `last.md`, after the page's `intro.md`. */
async function withLastFile(scriv: string): Promise<void> {
  const project = await openProject(scriv);
  const untitled = flatten(project.binder).find(({ id }) => id === 'UNTITLED')!;
  setCustomField(project, untitled, targetFileField(project)!, 'last.md');
  await saveProject(project);
}

/** A `.grimspec` in a git repository, whose project compiles to two files, and which keeps `choice`. */
async function keeping(choice: 'every' | 'last' | undefined) {
  const top = newFolder();
  await initRepo(top);
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  withSuffix(scriv);
  await withLastFile(scriv);
  const graph = withIngestSettings(await scrivenerGraph(await readModel(scriv)), {
    rules: { all: { match: 'path', pattern: '*.md', sectionType: 'T-SECTION' } },
  });
  writeFiles([
    [path.join(grimspec, COMPILE_GRAPH_FILE), writeGraph(graph)],
    ...(choice === undefined
      ? []
      : ([
          [path.join(grimspec, featureFile('compile')), JSON.stringify({ documentSuffix: choice })],
        ] as const)),
  ]);
  return { top, grimspec, docs: path.join(top, 'docs') };
}

/** The names of the files in a folder that end with the Document suffix. */
const endedIn = (docs: string) =>
  fs
    .readdirSync(docs)
    .filter((file) => fs.readFileSync(path.join(docs, file), 'utf8').endsWith(SUFFIX))
    .toSorted();

/** Stages each file of a repository, and commits it. */
async function commitAll(top: string): Promise<void> {
  const files = fs
    .readdirSync(top, { recursive: true, encoding: 'utf8' })
    .filter((file) => !file.startsWith('.git/') && fs.statSync(path.join(top, file)).isFile());
  await stage(top, ...files);
  await commitFiles(top, {}, 'The project');
}

describe('the files that the Document suffix ends, as the .grimspec keeps them', () => {
  it.each([
    [undefined, ['intro.md', 'last.md']],
    ['last' as const, ['last.md']],
  ])('is what project compile takes: %s', async (choice, ended) => {
    const { grimspec, docs } = await keeping(choice);
    expect((await ran('project', 'compile', grimspec, '-o', docs)).exit).toBe(EXIT.done);
    expect(endedIn(docs)).toEqual(ended);
  });

  it('gives way to --suffix-files', async () => {
    const { grimspec, docs } = await keeping('last');
    await ran('project', 'compile', grimspec, '-o', docs, '--suffix-files', 'every');
    expect(endedIn(docs)).toEqual(['intro.md', 'last.md']);
  });

  it('is what --check compares the staged files with', async () => {
    const { top, grimspec, docs } = await keeping('last');
    const line = ['project', 'compile', grimspec, '-o', docs];
    await ran(...line, '--suffix-files', 'last');
    await stage(top, 'docs/intro.md', 'docs/last.md');
    const { stderr, exit } = await ran(...line, '--check');
    expect(exit).toBe(EXIT.done);
    expect(stderr).not.toContain('is different from the compile');
  });

  it('does not stop a compile to one file, which ends with the suffix', async () => {
    const { grimspec } = await keeping('last');
    expect(await stdout('project', 'compile', grimspec, '--one-file')).toContain(SUFFIX);
  });

  it('is what project uncompile compares the files with', async () => {
    const { top, grimspec, docs } = await keeping('last');
    await ran('project', 'compile', grimspec, '-o', docs, '--suffix-files', 'last');
    await commitAll(top);
    expect(await ran('project', 'uncompile', grimspec, '-o', docs, '--dry-run')).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
  });

  it('is what project uncompile takes from the last commit, whatever the disk holds now', async () => {
    const { top, grimspec, docs } = await keeping('last');
    await ran('project', 'compile', grimspec, '-o', docs);
    await commitAll(top);
    writeFiles([
      [path.join(grimspec, featureFile('compile')), JSON.stringify({ documentSuffix: 'every' })],
    ]);
    // A fresh clone has no record, which would say that the files are as the compile wrote them.
    fs.rmSync(path.join(grimspec, WRITTEN_FILES));
    const line = ['project', 'uncompile', grimspec, '-o', docs, '--dry-run'];
    expect(await ran(...line)).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
    expect((await ran(...line, '--suffix-files', 'every')).exit).not.toBe(EXIT.done);
  });

  it('is what Check the round trip compares the files with', async () => {
    const { grimspec, docs } = await keeping('last');
    writeFiles([[path.join(docs, 'new.md'), 'Words.\n']]);
    const { stderr, exit } = await ran('item', 'ingest', grimspec, 'id:PART', docs);
    expect(stderr).not.toContain('differs');
    expect(exit).toBe(EXIT.done);
  });
});
