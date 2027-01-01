import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import { readModel } from 'scriv-tools';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';
import { ran } from '../../test/cli-streams.ts';
import { newFolder, writeProject } from '../../test/disk-project.ts';
import { chain, post, pre } from '../../test/graphs.ts';
import { noTools, tools } from '../../test/tool-process.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';
import { AFTER_COMPILE, BEFORE_COMPILE } from '../graph/levels.ts';
import { scrivenerGraph, WRITE_NODE } from '../graph/scrivener-graph.ts';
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

/** What a compile for LaTeX says of the file, and of the class that the fixture's format sets. */
const WRITES =
  'The compile writes Markdown for MultiMarkdown > LaTeX (.tex). Another tool, such as MultiMarkdown, makes the final file from it.';
const CLASS_LEFT = 'LaTeX document class';

/** What a compile with no post node adds. */
const ADD_A_POST_NODE =
  'To make the final file with the compile, add a post node that runs the tool to the compile graph.';

const ASKED = ['--format', 'Fixture Format', '--file-type', 'mmd-latex'];

/** Changes the text of a file of a project. */
function rewrite(file: string, piece: string, put: string): void {
  const text = fs.readFileSync(file, 'utf8');
  expect(text).toContain(piece);
  fs.writeFileSync(file, text.replace(piece, put));
}

/** The project's compile settings. */
const settingsOf = (scriv: string) => path.join(scriv, 'Settings', 'compile.xml');

/** Makes a type the project's current file type, with the fixture's format as its last one. */
function lastUsed(scriv: string, type: string): void {
  const file = settingsOf(scriv);
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(
    file,
    text
      .replace(/<CurrentFileType>[^<]*</u, `<CurrentFileType>${type}<`)
      .replace(
        /<LastUsedFormats>[\s\S]*<\/LastUsedFormats>/u,
        () => `<LastUsedFormats><${type}>FMT</${type}></LastUsedFormats>`,
      ),
  );
}

/** A project whose format compiles to these types, in a `.grimspec` whose graph `change` changes. */
async function kept(types: string[], change?: (graph: CompileGraph) => CompileGraph) {
  const top = newFolder();
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const format = path.join(scriv, 'Settings', 'Compile Formats', 'Fixture Format.scrformat');
  rewrite(format, '<Type>mmd</Type>', types.map((type) => `<Type>${type}</Type>`).join(''));
  if (!types.includes('mmd')) {
    lastUsed(scriv, types[0]!);
  }
  if (change !== undefined) {
    const graph = change(await scrivenerGraph(await readModel(scriv)));
    fs.writeFileSync(path.join(grimspec, COMPILE_GRAPH_FILE), writeGraph(graph));
  }
  return { top, grimspec, scriv, docs: path.join(top, 'docs') };
}

/** The graph with a post node that makes the final file. */
function withPost(graph: CompileGraph): CompileGraph {
  const nodes = { tex: post('/bin/tex', { inputs: [{ node: WRITE_NODE }] }) };
  Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: {} });
  return graph;
}

/** The graph with a node before the compile. */
function withPre(graph: CompileGraph): CompileGraph {
  Object.assign(graph.nodes[BEFORE_COMPILE], {
    nodes: { a: pre('/bin/a') },
    wires: chain('a', BEFORE_COMPILE),
  });
  return graph;
}

describe('--file-type', () => {
  it('names the type of a compile, which says that a post node can make the final file', async () => {
    const { grimspec, docs } = await kept(['mmd', 'mmd-latex'], (graph) => graph);
    const { exit, stderr } = await ran('project', 'compile', grimspec, '-o', docs, ...ASKED);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(WRITES);
    expect(stderr).toContain(CLASS_LEFT);
    expect(stderr).toContain(ADD_A_POST_NODE);
    const checked = await ran('project', 'compile', grimspec, '-o', docs, '--dry-run', ...ASKED);
    expect(checked.exit).toBe(EXIT.done);
    expect(checked.stderr).not.toContain(ADD_A_POST_NODE);
  });

  it('says it where the project keeps no graph, and never for MultiMarkdown (.md)', async () => {
    const { grimspec, docs } = await kept(['mmd', 'mmd-latex']);
    const latex = await ran('project', 'compile', grimspec, '-o', docs, ...ASKED);
    expect(latex.stderr).toContain(ADD_A_POST_NODE);
    const { stderr } = await ran('project', 'compile', grimspec, '-o', docs);
    expect(stderr).not.toContain(ADD_A_POST_NODE);
    expect(stderr).not.toContain('The compile writes Markdown for');
  });

  it('says nothing of a post node where the graph has one', async () => {
    tools.held = { '/bin/tex': () => ({}) };
    const { grimspec, docs } = await kept(['mmd', 'mmd-latex'], withPost);
    const line = ['project', 'compile', grimspec, '-o', docs, '--allow-tools'];
    const { stderr } = await ran(...line, ...ASKED);
    expect(stderr).toContain(WRITES);
    expect(stderr).not.toContain(ADD_A_POST_NODE);
    expect(tools.ran).toEqual(['/bin/tex']);
  });

  it('holds past a node before the compile, which reads the project again', async () => {
    tools.held = { '/bin/a': () => ({}) };
    const { grimspec, docs } = await kept(['mmd-html', 'mmd-latex'], withPre);
    const line = ['project', 'compile', grimspec, '-o', docs, '--allow-tools'];
    const { exit, stderr } = await ran(...line, ...ASKED);
    expect([exit, tools.ran]).toEqual([EXIT.done, ['/bin/a']]);
    expect(stderr).toContain(WRITES);
  });

  it("chooses the type of Scrivener's graph", async () => {
    const { grimspec } = await kept(['mmd']);
    const shown = await ran('graph', 'show', grimspec, ...ASKED);
    expect(shown.exit).toBe(EXIT.usage);
    expect(shown.stderr).toContain('It compiles to: mmd (MultiMarkdown (.md)).');
    const bypassed = await ran('graph', 'bypass', grimspec, 'styles', ...ASKED);
    expect(bypassed.stderr).toContain('It compiles to: mmd (MultiMarkdown (.md)).');
  });
});

/** The compile of a project for LaTeX, committed with the project, whose usual type is `mmd`. */
async function wroteLatex(change: (graph: CompileGraph) => CompileGraph, graphToo = true) {
  const made = await kept(['mmd', 'mmd-latex'], change);
  const format = path.join(made.scriv, 'Settings', 'Compile Formats', 'Fixture Format.scrformat');
  // Two documents share a file, with a page break between them.
  fs.writeFileSync(
    format,
    fs
      .readFileSync(format, 'utf8')
      .replaceAll('<Between Type="Double"/>', '<Between Type="PageBreak"/>'),
  );
  const scrivx = path.join(made.scriv, 'Fixture.scrivx');
  const text = fs.readFileSync(scrivx, 'utf8');
  fs.writeFileSync(
    scrivx,
    text.replace(
      /(UUID="UNTITLED"[\s\S]*?)<\/MetaData>/u,
      '$1<CustomMetaData><MetaDataItem><FieldID>targetfile</FieldID><Value>intro.md</Value></MetaDataItem></CustomMetaData></MetaData>',
    ),
  );
  await initRepo(made.top);
  await ran('project', 'compile', made.grimspec, '-o', made.docs, '--allow-tools', ...ASKED);
  await stage(made.top, ...(graphToo ? ['Book.grimspec'] : ['Book.grimspec/Book.scriv']), 'docs');
  await commitFiles(made.top, {}, 'The project');
  tools.ran = [];
  return made;
}

/** What the stop says of files that a compile for LaTeX wrote. */
const WROTE_LATEX =
  'At the last commit, the compiled files are what the format "Fixture Format" writes for mmd-latex (MultiMarkdown > LaTeX (.tex))';

/** The command stops once a person ends it while the tool runs. */
function interrupted() {
  process.listeners('SIGINT').at(-1)!('SIGINT');
  return { exit: 1 };
}

describe('files that a compile for another type wrote', () => {
  it('stop the uncompile, which runs the tools of each compile', async () => {
    tools.held = { '/bin/a': () => ({}), '/bin/tex': () => ({}) };
    const { grimspec, docs } = await wroteLatex((graph) => withPost(withPre(graph)));
    const line = ['project', 'uncompile', grimspec, '-o', docs, '--allow-tools'];
    const stopped = await ran(...line);
    expect([stopped.exit, stopped.stderr.includes(WROTE_LATEX)]).toEqual([EXIT.usage, true]);
    expect(tools.ran).toEqual(['/bin/a', '/bin/tex', '/bin/a', '/bin/tex']);
    expect((await ran(...line, ...ASKED)).exit).toBe(EXIT.done);
  });

  it('go in where a tool fails in the compile for that type', async () => {
    let runs = 0;
    tools.held = { '/bin/tex': () => ({}) };
    const { grimspec, docs } = await wroteLatex(withPost);
    // A fresh clone has no record, which would say that the files are as the compile wrote them.
    fs.rmSync(path.join(grimspec, WRITTEN_FILES));
    tools.held = { '/bin/tex': () => ({ exit: (runs += 1) - 1 }) };
    const line = ['project', 'uncompile', grimspec, '-o', docs, '--allow-tools', '--no-input'];
    const { stdout, stderr, exit } = await ran(...line);
    // The edits came to their questions, which nobody answers here. A stop would tell why on stderr.
    expect(stdout).toContain('intro.md');
    expect(stderr).toBe('');
    expect([exit, runs]).toEqual([EXIT.failed, 2]);
  });

  it("leave the project alone on a person's stop of that compile", async () => {
    let runs = 0;
    tools.held = { '/bin/tex': () => ({}) };
    const { grimspec, docs } = await wroteLatex(withPost);
    tools.held = { '/bin/tex': () => ((runs += 1) === 1 ? {} : interrupted()) };
    const line = ['project', 'uncompile', grimspec, '-o', docs, '--allow-tools', '--no-input'];
    const { exit, stderr } = await ran(...line);
    expect([exit, runs]).toEqual([EXIT.failed, 2]);
    expect(stderr).toContain('Nothing changed, because');
  });

  it.each([
    ['the graph', true],
    ['the project with no graph', false],
  ])('stop the ingest, where the commit holds %s', async (_name, graphToo) => {
    tools.held = { '/bin/a': () => ({}) };
    const { grimspec, docs } = await wroteLatex(
      (graph) => withIngestSettings(withPre(graph), { rules: {} }),
      graphToo,
    );
    const stopped = await ran('item', 'ingest', grimspec, 'id:PART', docs, '--allow-tools');
    expect([stopped.exit, stopped.stderr.includes(WROTE_LATEX)]).toEqual([EXIT.usage, true]);
    expect(tools.ran).toEqual(graphToo ? ['/bin/a', '/bin/a'] : []);
  });
});

/** What a stop on another type since the last commit says. */
const OTHER_TYPE =
  'The project now compiles for mmd-latex (MultiMarkdown > LaTeX (.tex)), and at the last commit for mmd-html (MultiMarkdown > Web Page (.html))';

/** A project committed with its compile for Web Page, which now compiles for LaTeX. */
async function retyped(change: (graph: CompileGraph) => CompileGraph) {
  const made = await kept(['mmd-html', 'mmd-latex'], change);
  await initRepo(made.top);
  await ran('project', 'compile', made.grimspec, '-o', made.docs);
  await stage(made.top, 'Book.grimspec', 'docs');
  await commitFiles(made.top, {}, 'The project');
  lastUsed(made.scriv, 'mmd-latex');
  return made;
}

describe('a file type that changed since the last commit', () => {
  it('stops the uncompile, until --file-type says which', async () => {
    const { grimspec, docs } = await retyped((graph) => graph);
    const line = ['project', 'uncompile', grimspec, '-o', docs, '--dry-run'];
    const stopped = await ran(...line, '--format', 'Fixture Format');
    expect(stopped.exit).toBe(EXIT.usage);
    expect(stopped.stderr).toContain(OTHER_TYPE);
    const goes = await ran(...line, '--format', 'Fixture Format', '--file-type', 'mmd-html');
    expect(goes.exit).toBe(EXIT.done);
  });

  it('stops the ingest, until --file-type says which, and the round trip takes the same', async () => {
    const { grimspec, docs } = await retyped((graph) =>
      withIngestSettings(graph, {
        rules: { all: { match: 'path', pattern: '*.md', sectionType: 'T-HEADING' } },
      }),
    );
    fs.writeFileSync(path.join(docs, 'new.md'), 'Words.\n');
    const line = ['item', 'ingest', grimspec, 'id:PART', docs, '--format', 'Fixture Format'];
    const stopped = await ran(...line);
    expect([stopped.exit, stopped.stderr.includes(OTHER_TYPE)]).toEqual([EXIT.usage, true]);
    const goes = await ran(...line, '--file-type', 'mmd-html');
    // The round trip compiled the project again, for the same type: the files lack its headings.
    expect(goes.exit).toBe(EXIT.difference);
    expect(goes.stderr).toContain('The ingest is saved, but 2 files differ from the compile');
    expect(goes.stderr).not.toContain(ADD_A_POST_NODE);
  });
});
