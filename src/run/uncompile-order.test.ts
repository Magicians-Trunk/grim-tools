/** The uncompile by a compile graph, as a program calls it, on a file system in memory of its own. */
import * as path from 'node:path';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { add, commit, init } from 'isomorphic-git';
import {
  applyUncompile,
  compileFiles,
  folderDrift,
  readFileTextAsync,
  readModel,
  readUncompile,
  targetFileField,
  uncompileChanges,
} from 'scriv-tools';
import type { UncompileFiles } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureCopy } from '../../test/fixture-project.ts';
import { chain, post, pre } from '../../test/graphs.ts';
import { withLanguage } from '../graph/change-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { scrivenerGraph, WRITE_NODE } from '../graph/scrivener-graph.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { TOOL_WORDS } from './tools.ts';
import type { ToolCall, ToolRunner } from './tools.ts';
import { UncommittedGraphError, uncompileOrder } from './uncompile-order.ts';
import type { UncompileOrderInput } from './uncompile-order.ts';
import type { ToolChain } from './whole-compile.ts';

const TOP = '/work';
const GRIMSPEC = `${TOP}/Book.grimspec`;
const DOCS = `${TOP}/docs`;
const PAGE = `${DOCS}/intro.md`;
const GRAPH = path.join(GRIMSPEC, COMPILE_GRAPH_FILE);

/** Who commits. */
const AUTHOR = { name: 'A Person', email: 'person@example.com' };

/** The files of the fixture's page, which a formatter of After Compile puts "2" for "world" in. */
const FORMATS = post('/bin/format', { inputs: [{ node: WRITE_NODE }] });

/** The graph with these nodes after Write. */
function withPost(graph: CompileGraph): CompileGraph {
  Object.assign(graph.nodes['after-compile'], { nodes: { a: FORMATS }, wires: {} });
  return graph;
}

/** The graph with a node before the compile. */
function withPre(graph: CompileGraph): CompileGraph {
  Object.assign(graph.nodes['before-compile'], {
    nodes: { b: pre('/bin/fill') },
    wires: chain('b', 'before-compile'),
  });
  return graph;
}

/** The page as the formatter leaves it. */
const formatted = (text: string) => text.replace('world', '2');

/** What a committed project is made of. */
interface Made {
  /** Changes the graph. With none, the `.grimspec` keeps no graph. */
  graph?: (graph: CompileGraph) => CompileGraph;
  /** Changes the page from what the compile writes, as the tools after Write do. */
  format?: (text: string) => string;
  /** Leaves the graph out of the commit. */
  isGraphUncommitted?: boolean;
  /** Where the `.scriv` is. */
  scriv?: string;
}

/** A project in a git repository, committed with the page that it compiles to, and its order. */
async function committed({
  graph,
  format = (text) => text,
  isGraphUncommitted = false,
  scriv = `${GRIMSPEC}/Book.scriv`,
}: Made = {}) {
  const { promises: fileSystem } = memoryFileSystem();
  const repo = { fs: { promises: fileSystem }, dir: TOP };
  const write = async (file: string, held: string | Uint8Array) => {
    await fileSystem.mkdir(path.dirname(file), { recursive: true });
    await fileSystem.writeFile(file, held);
  };
  await fileSystem.mkdir(GRIMSPEC, { recursive: true });
  await init(repo);
  const files = fixtureCopy(scriv);
  for (const [file, held] of files) {
    await write(file, held);
  }
  const model = await readModel(scriv, undefined, undefined, fileSystem);
  const { files: written } = await compileFiles(model, targetFileField(model.project)!);
  const [intro] = written;
  const page = format(intro!.text);
  await write(PAGE, page);
  if (graph !== undefined) {
    await write(GRAPH, writeGraph(graph(await scrivenerGraph(model))));
  }
  const kept = graph !== undefined && !isGraphUncommitted ? [GRAPH] : [];
  for (const file of [...files.map(([each]) => each), PAGE, ...kept]) {
    await add({ ...repo, filepath: path.relative(TOP, file) });
  }
  await commit({ ...repo, message: 'The project', author: AUTHOR });

  const calls: ToolCall[] = [];
  const warned: string[] = [];
  const tools: ToolRunner = {
    words: TOOL_WORDS,
    async run(call) {
      calls.push(call);
      for (const file of call.args.filter((each) => each.endsWith('.md'))) {
        const text = await readFileTextAsync(fileSystem, file);
        await fileSystem.writeFile(file, formatted(text));
      }
      return { exitCode: 0 };
    },
    async list(folder) {
      const listed = await fileSystem.readdir(folder, { recursive: true, withFileTypes: true });
      const left = listed
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)));
      return { files: left, unread: [] };
    },
    read: (file) => readFileTextAsync(fileSystem, file),
  };
  const stopping = new AbortController();
  const input: UncompileOrderInput = {
    scriv,
    grimspec: GRIMSPEC,
    output: DOCS,
    fileSystem,
    tools,
    stop: stopping.signal,
    warn: (line) => void warned.push(line),
  };
  const given = (order: UncompileFiles['order']): UncompileFiles => ({
    project: scriv,
    output: DOCS,
    fileSystem,
    order,
  });
  const edit = async (was: string, now: string) => {
    const text = await readFileTextAsync(fileSystem, PAGE);
    expect(text).toContain(was);
    await fileSystem.writeFile(PAGE, text.replace(was, now));
  };
  return { fileSystem, page, calls, warned, input, given, edit, stopping, scriv };
}

/** The files that differ, or why nothing says so. */
async function lookedAt({ input, given }: Awaited<ReturnType<typeof committed>>) {
  const { order, end } = uncompileOrder(input);
  try {
    const drift = await folderDrift(given(order));
    return drift.state === 'compared' ? drift.files : drift.state;
  } finally {
    await end();
  }
}

/** Ends a run before its tools. */
function beforeTools(): never {
  throw new Error('This run takes no tools.');
}

describe('uncompileOrder', () => {
  it("compares the files with the compile in Scrivener's order where the .grimspec keeps no graph", async () => {
    const made = await committed();
    expect(await lookedAt(made)).toEqual([]);
    await made.edit('Hello', 'Goodbye');
    expect(await lookedAt(made)).toEqual([PAGE]);
  });

  it("takes Scrivener's order for a .scriv with no .grimspec", async () => {
    const made = await committed();
    const input = { ...made.input, grimspec: undefined };
    expect(await lookedAt({ ...made, input })).toEqual([]);
  });

  it('runs the tools of the graph on copies, and compares the files with what they leave', async () => {
    const made = await committed({ graph: withPost, format: formatted });
    expect(await lookedAt(made)).toEqual([]);
    expect(made.calls.map(({ program }) => program)).toEqual(['/bin/format']);
    const [ran] = made.calls;
    expect(ran!.args.every((each) => each.startsWith(`${GRIMSPEC}/uncompile/`))).toBe(true);
    expect(await readFileTextAsync(made.fileSystem, PAGE)).toBe(made.page);
    expect(await made.fileSystem.readdir(GRIMSPEC)).not.toContain('uncompile');
  });

  it('gives the chain of each run to what allows its tools, which can stop it', async () => {
    const made = await committed({ graph: (graph) => withPost(withPre(graph)) });
    const asked: [ToolChain['starts'], string[]][] = [];
    const toolsFor = async ({ starts, graph }: ToolChain) => {
      asked.push([starts, Object.keys(graph.nodes['before-compile'].nodes)]);
      throw new Error('Not allowed.');
    };
    await expect(lookedAt({ ...made, input: { ...made.input, toolsFor } })).rejects.toThrow(
      'Not allowed.',
    );
    expect(asked).toEqual([['pre', ['b']]]);
    expect(made.calls).toEqual([]);
    expect(await made.fileSystem.readdir(GRIMSPEC)).not.toContain('uncompile');
  });

  it('brings a change to a file back past a tool that also changed it', async () => {
    const made = await committed({ graph: withPost, format: formatted });
    await made.edit('Hello', 'Goodbye');
    const { order, end } = uncompileOrder(made.input);
    const read = await readUncompile(made.given(order));
    const { isWhole } = await applyUncompile(read, await uncompileChanges(read));
    await end();
    expect(isWhole).toBe(true);
    // The project now compiles to the changed file, which stays as the person left it.
    expect(await readFileTextAsync(made.fileSystem, PAGE)).toContain('Goodbye');
    expect(await lookedAt(made)).toEqual([]);
    expect(await made.fileSystem.readdir(GRIMSPEC)).not.toContain('uncompile');
  });

  it.each([
    ['the one given where the graph keeps none', undefined, 'fr-FR'],
    ['the one that the graph keeps', 'de-DE', 'de-DE'],
  ])('compiles both states in one language: %s', async (_, kept, language) => {
    const made = await committed({
      graph: (graph) => withPre(kept === undefined ? graph : withLanguage(graph, kept)),
    });
    const { order, end } = uncompileOrder({ ...made.input, language: 'fr-FR' });
    const { models } = await readUncompile(made.given(order));
    expect(models.model.language).toBe(language);
    expect(models.committed.language).toBe(language);
    await end();
  });

  it('says so where the last commit does not hold the graph of a .grimspec beside the project', async () => {
    const made = await committed({
      graph: (graph) => graph,
      isGraphUncommitted: true,
      scriv: `${TOP}/Book.scriv`,
    });
    const looked = lookedAt(made);
    await expect(looked).rejects.toThrow(UncommittedGraphError);
    await expect(looked).rejects.toMatchObject({ scriv: made.scriv, file: GRAPH });
  });

  it('makes no copy where what comes before the tools ends the run', async () => {
    const made = await committed({ graph: withPost });
    const mkdir = vi.spyOn(made.fileSystem, 'mkdir');
    await expect(lookedAt({ ...made, input: { ...made.input, beforeTools } })).rejects.toThrow(
      'This run takes no tools.',
    );
    expect(mkdir).not.toHaveBeenCalled();
    expect(made.calls).toEqual([]);
    const bare = await committed({ graph: (graph) => graph });
    expect(await lookedAt({ ...bare, input: { ...bare.input, beforeTools } })).toEqual([]);
  });

  it('starts no tool once the person stopped it', async () => {
    const made = await committed({ graph: withPost });
    made.stopping.abort('stopped');
    await expect(lookedAt(made)).rejects.toThrow('a stop ended');
    expect(made.calls).toEqual([]);
    expect(await made.fileSystem.readdir(GRIMSPEC)).not.toContain('uncompile');
  });
});
