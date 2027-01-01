import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import { openProject, readModel } from 'scriv-tools';
import type { MarkdownStyle } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ran } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';
import { scrivenerGraph } from '../graph/scrivener-graph.ts';
import { COMPILE_GRAPH_FILE, featureFile } from '../grimspec/grimspec-format.ts';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** The text around the items of each section layout of the format. */
const LAYOUT_TEXT = /<(Prefix|Suffix)[^>]*><!\[CDATA\[\{\\rtf1.*?<\/\1>/gs;

/** A file of a folder that writes lists with a dash. */
const DASHED = '- One\n  - Inner\n- Two\n\ntext';

/** The style of that file, as the compile file keeps it. */
const DASHED_STYLE = { listMark: '-', listIndent: 'marker' } as const;

/** A `.grimspec` in a git repository, which takes in the files of the folder `docs` beside it. */
async function repository({
  style,
  emptied = true,
  hasRules = true,
}: {
  style?: MarkdownStyle;
  emptied?: boolean;
  /** Whether the graph has settings for the ingest. */
  hasRules?: boolean;
}) {
  const top = newFolder();
  await initRepo(top);
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const format = path.join(scriv, 'Settings', 'Compile Formats', 'Fixture Format.scrformat');
  fs.writeFileSync(format, fs.readFileSync(format, 'utf8').replaceAll(LAYOUT_TEXT, ''));
  if (emptied) {
    for (const each of fs.readdirSync(path.join(scriv, 'Files', 'Data'))) {
      fs.rmSync(path.join(scriv, 'Files', 'Data', each), { recursive: true });
    }
  }
  const plain = await scrivenerGraph(await readModel(await openProject(scriv)));
  const graph = hasRules
    ? withIngestSettings(plain, {
        rules: { all: { match: 'path', pattern: '*.md', sectionType: 'T-SECTION' } },
      })
    : plain;
  writeFiles([
    [path.join(grimspec, COMPILE_GRAPH_FILE), writeGraph(graph)],
    [path.join(top, 'docs', 'a.md'), DASHED],
  ]);
  if (style !== undefined) {
    keep(grimspec, style);
  }
  return { top, grimspec, docs: path.join(top, 'docs') };
}

/** Makes Bullet List a list style with one level, as a new project's is. */
function makeListStyle(grimspec: string): void {
  const file = path.join(grimspec, 'Book.scriv', 'Files', 'styles.xml');
  const styles = fs.readFileSync(file, 'utf8');
  const marked = styles.replace(
    /(<Style [^>]*Name="Bullet List"[^>]*>[^]*?)(<\/Style>)/,
    '$1<Lists><ListItem>{disc}</ListItem></Lists>$2',
  );
  expect(marked).not.toBe(styles);
  fs.writeFileSync(file, marked);
}

/** The compile file of a `.grimspec`. */
const compileFile = (grimspec: string) => path.join(grimspec, featureFile('compile'));

/** Keeps a style in the compile file. */
const keep = (grimspec: string, markdown: MarkdownStyle) =>
  writeFiles([[compileFile(grimspec), JSON.stringify({ markdown })]]);

/** The style that a `.grimspec` keeps, or none. */
const kept = (grimspec: string): unknown =>
  fs.existsSync(compileFile(grimspec))
    ? JSON.parse(fs.readFileSync(compileFile(grimspec), 'utf8')).markdown
    : undefined;

/** Takes the folder in. */
const ingest = (grimspec: string, docs: string, ...options: string[]) =>
  ran('item', 'ingest', grimspec, 'id:PART', docs, ...options);

/** The file of the folder. */
const fileIn = (docs: string) => fs.readFileSync(path.join(docs, 'a.md'), 'utf8');

/** Stages each file of a repository, but for the record that git ignores, and commits it. */
async function commitAll(top: string): Promise<void> {
  const files = fs
    .readdirSync(top, { recursive: true, encoding: 'utf8' })
    .filter((file) => !file.startsWith('.git/') && fs.statSync(path.join(top, file)).isFile());
  await stage(top, ...files.filter((file) => !file.endsWith(WRITTEN_FILES)));
  await commitFiles(top, {}, 'The project');
}

describe('the numbers of a list that comes in with no settings for the ingest', () => {
  it.each([
    ['stay, so no message names them', {}, false],
    ['change where the project keeps no own numbers', { listNumbers: 'one' } as const, true],
  ])('%s', async (_, style, isNamed) => {
    const { grimspec, docs } = await repository({ style, hasRules: false });
    writeFiles([[path.join(docs, 'a.md'), '5. a\n6. b\n']]);
    const { stderr } = await ingest(grimspec, docs, '--dry-run');
    expect(stderr.includes('The compile numbers it from 1.')).toBe(isNamed);
  });
});

describe('the style of the lists and tables of a folder', () => {
  it('comes in with the first files, and the compile writes them back as they were', async () => {
    const { grimspec, docs } = await repository({});
    const { stderr } = await ingest(grimspec, docs);
    expect(stderr).not.toContain('differs');
    expect(kept(grimspec)).toEqual(DASHED_STYLE);
    await ran('project', 'compile', grimspec, '-o', docs);
    expect(fileIn(docs)).toBe(DASHED);
  });

  it('comes in with what an option of the command says', async () => {
    const { grimspec, docs } = await repository({});
    await ingest(grimspec, docs, '--list-mark', '+');
    expect(kept(grimspec)).toEqual({ ...DASHED_STYLE, listMark: '+' });
  });

  it('is not kept by --dry-run', async () => {
    const { grimspec, docs } = await repository({});
    expect((await ingest(grimspec, docs, '--dry-run')).stdout).toContain('--list-mark -');
    expect(kept(grimspec)).toBeUndefined();
  });

  it('does not change a project that keeps a style, or that has text', async () => {
    const styled = await repository({ style: { listMark: '+' } });
    await ingest(styled.grimspec, styled.docs);
    expect(kept(styled.grimspec)).toEqual({ listMark: '+' });
    const written = await repository({ emptied: false });
    await ingest(written.grimspec, written.docs);
    expect(kept(written.grimspec)).toBeUndefined();
  });

  it('gives way to an option of the compile', async () => {
    const { grimspec, docs } = await repository({});
    await ingest(grimspec, docs);
    await ran('project', 'compile', grimspec, '-o', docs, '--list-mark', '*');
    expect(fileIn(docs)).toContain('* One\n  * Inner\n');
  });

  it('keeps the indent of an inner item in a list style, where the project keeps no style', async () => {
    const { grimspec, docs } = await repository({});
    makeListStyle(grimspec);
    const nested = '* One\n    * Inner\n* Two\n\ntext';
    writeFiles([[path.join(docs, 'a.md'), nested]]);
    await ingest(grimspec, docs);
    expect(kept(grimspec)).toBeUndefined();
    await ran('project', 'compile', grimspec, '-o', docs);
    expect(fileIn(docs)).toBe(nested);
  });

  it('is what project uncompile takes from the last commit, whatever the disk holds now', async () => {
    const { top, grimspec, docs } = await repository({});
    await ingest(grimspec, docs);
    await ran('project', 'compile', grimspec, '-o', docs);
    await commitAll(top);
    keep(grimspec, { listMark: '+' });
    const line = ['project', 'uncompile', grimspec, '-o', docs, '--dry-run'];
    expect(await ran(...line)).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
    expect((await ran(...line, '--list-mark', '+')).exit).not.toBe(EXIT.done);
  });
});
