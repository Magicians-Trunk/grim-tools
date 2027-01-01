import * as path from 'pathe';
import { memoryFiles, stepOutput, textBytes } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  chain,
  fixtureGraph,
  ingestScript,
  makeProject,
  post,
  projectSettings,
  pre,
  withPosts,
  withPres,
} from '../../test/graphs.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { scriptNode } from '../graph/change-graph.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import {
  AFTER_COMPILE,
  AFTER_INGEST,
  BEFORE_COMPILE,
  BEFORE_INGEST,
  ROUND_TRIP,
} from '../graph/levels.ts';
import { moveNode } from '../graph/move-node.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { allowedIn, withAllowed } from './allowed-tools.ts';
import { hashOf } from './hash-of.ts';
import { projectNodeIds } from './made-outside.ts';
import { ownToolIds } from './own-tools.ts';
import { toolGate } from './tool-trust.ts';
import type { ProjectCopy } from './project-copy.ts';
import type { NodeToAllow, ToolGateInput } from './tool-gate.ts';
import { readYes } from './tool-yes.ts';
import type { ToolsYes } from './tool-yes.ts';
import { TOOL_WORDS } from './tools.ts';
import type { ChainTools, ToolCall } from './tools.ts';

const RUN = '/repo/scripts/run.sh';
/** The person's home folder, which holds no repository of the tests. */
const HOME = '/people/ada';
const PLACE = {
  project: '/repo/Book.grimspec/Book.scriv',
  savedAs: '/repo/docs/book.pdf',
  outputFolder: '/repo/docs',
  written: [] as string[],
  toFolder: false,
};

/** Where an ingest runs its steps: the folder that it reads. */
const INGEST = { ...PLACE, savedAs: '/repo/docs', toFolder: true };
const INGEST_TOOLS = [BEFORE_INGEST, AFTER_INGEST] as const;

/** The files of a clone, and one tool outside it. */
const repo = () =>
  memoryFiles(
    [
      RUN,
      '/repo/scripts/plain',
      '/repo/scripts/filter.lua',
      '/repo/scripts/notes.md',
      '/repo/docs/book.pdf',
      '/repo/docs/book.md',
      '/repo/docs/tidy.sh',
      '/repo/Book.grimspec/scripts/own.sh',
      '/repo/Book.grimspec/Book.scriv/Book.scrivx',
      '/opt/tool.sh',
    ].map((file) => [file, textBytes('one')]),
  );

type Settings = Partial<NodeSettings<'post'>>;

/** A person who answers each question, on the files of a clone, with what is kept of each yes. */
function person(answers: boolean[] = [], files = repo()) {
  const ask = vi.fn<ToolGateInput['ask']>(async () => answers.shift() ?? true);
  const kept: { yes: ToolsYes | undefined } = { yes: undefined };
  const gate = (
    graph: CompileGraph,
    place = PLACE,
    around: ToolGateInput['around'] = 'compile',
    preview?: ToolGateInput['preview'],
  ) =>
    toolGate({
      graph,
      around,
      place,
      preview,
      roots: ['/repo'],
      tracked: async () => [...files.all().keys()].filter((file) => file.startsWith('/repo/')),
      list: async () => ['book.pdf', 'book.md', 'tidy.sh'],
      fileSystem: files.promises,
      home: HOME,
      committed: async () => undefined,
      yes: () => kept.yes,
      keep: (yes) => void (kept.yes = yes),
      ask,
    });
  const allowed = (graph: CompileGraph, place = PLACE) =>
    gate(graph, place).allowed(ownToolIds(graph));
  const ingest = (graph: CompileGraph, place = INGEST) =>
    gate(graph, place, 'ingest').allowed(ownToolIds(graph, INGEST_TOOLS));
  const write = (file: string, text: string) => files.promises.writeFile(file, textBytes(text));
  return { ask, kept, gate, allowed, ingest, write, files };
}

/** The tools of a question, with no project. */
const toolsIn = (nodes: readonly NodeToAllow[]) =>
  nodes.filter((node) => node.type !== 'make-project');

/** A graph with one post node. */
const one = (tool: string, changed?: Settings) => withPosts({ a: post(tool, changed) });

type IngestSteps = Record<string, ReturnType<typeof ingestScript>>;

/** A graph with these steps before the ingest and after it. */
function aroundIngest(before: IngestSteps, after: IngestSteps = {}, graph = fixtureGraph()) {
  Object.assign(graph.nodes[BEFORE_INGEST], {
    nodes: before,
    wires: chain(...Object.keys(before)),
  });
  const stage = graph.nodes[AFTER_INGEST];
  Object.assign(stage.nodes, after);
  stage.wires = chain(...Object.keys(after), ROUND_TRIP);
  return graph;
}

/** Whether a change to a file asks again, for a post node that got a yes. */
async function asksAgain(graph: CompileGraph, file: string) {
  const { ask, allowed, write } = person();
  await allowed(graph);
  await allowed(graph);
  expect(ask).toHaveBeenCalledOnce();
  await write(file, 'two');
  await allowed(graph);
  return ask.mock.calls.length > 1;
}

/** Tools that note each call. */
function machine() {
  const calls: ToolCall[] = [];
  const tools: ChainTools = {
    words: TOOL_WORDS,
    run: async (call) => {
      calls.push(call);
      return { exitCode: 0 };
    },
    list: async () => ({ files: [], unread: [] }),
    read: async () => '',
    output: () => ({ add() {}, end: async () => {} }),
  };
  return { calls, tools };
}

describe('ownToolIds', () => {
  it('gives each node before and after the compile that runs a tool', () => {
    const graph = withPres(
      { b: pre(), off: { ...pre(), bypassed: true } },
      undefined,
      withPosts({ a: post(), made: makeProject() }),
    );
    graph.nodes['before-ingest'].nodes = { c: ingestScript() };
    expect(ownToolIds(graph).toSorted()).toEqual(['a', 'b']);
    expect(ownToolIds(graph, ['pre'])).toEqual(['b']);
  });

  it('gives each step around the ingest that is on, by its stage', () => {
    const graph = aroundIngest(
      { c: ingestScript(), off: { ...ingestScript(), bypassed: true } },
      { d: ingestScript() },
    );
    expect(ownToolIds(graph, [BEFORE_INGEST])).toEqual(['c']);
    expect(ownToolIds(graph, [AFTER_INGEST])).toEqual(['d']);
    expect(ownToolIds(graph)).toEqual([]);
  });
});

describe('the yes to the steps around an ingest', () => {
  it('asks once, with each step before the ingest and after it, and none of the compile', async () => {
    const { ask, ingest } = person();
    const graph = aroundIngest(
      { b: ingestScript('/bin/b') },
      { a: ingestScript('/bin/a') },
      one('/bin/c'),
    );
    expect(await ingest(graph)).toBe(true);
    expect(await ingest(graph)).toBe(true);
    expect(ask).toHaveBeenCalledExactlyOnceWith(
      [
        expect.objectContaining({ id: 'b', type: BEFORE_INGEST, allowed: false }),
        expect.objectContaining({ id: 'a', type: AFTER_INGEST, allowed: false }),
      ],
      false,
    );
  });

  it('is no yes to the tools of the compile, and theirs is none to it', async () => {
    const { ask, ingest, allowed } = person();
    const graph = aroundIngest({ b: ingestScript('/bin/b') }, {}, one('/bin/c'));
    await allowed(graph);
    expect(ask).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'a' })], false);
    await ingest(graph);
    expect(ask).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'b' })], false);
    await allowed(graph);
    await ingest(graph);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it.each<[string, IngestSteps]>([
    ['a new step', { b: ingestScript('/bin/b'), n: ingestScript('/bin/n') }],
    ['another tool', { b: ingestScript('/bin/n') }],
    ['an argument', { b: ingestScript('/bin/b', { arguments: ['-x'] }) }],
  ])('asks again for %s', async (_, steps) => {
    const { ask, ingest } = person();
    await ingest(aroundIngest({ b: ingestScript('/bin/b') }));
    await ingest(aroundIngest(steps));
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.lastCall![1]).toBe(true);
  });

  it('asks again when a file that it runs changes, by a path from the folder too', async () => {
    const { ask, ingest, write } = person();
    const graph = aroundIngest({ b: ingestScript('/bin/sh', { arguments: ['./tidy.sh'] }) });
    await ingest(graph);
    await write('/repo/docs/tidy.sh', 'two');
    await ingest(graph);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks again when a step moves between the stages, and nothing for a move in its own', async () => {
    const { ask, ingest } = person();
    const graph = aroundIngest({ a: ingestScript('/bin/a'), b: ingestScript('/bin/b') });
    await ingest(graph);
    await ingest(moveNode(graph, 'b', { before: 'a' }));
    expect(ask).toHaveBeenCalledOnce();
    await ingest(moveNode(graph, 'a', { before: ROUND_TRIP }));
    expect(ask).toHaveBeenLastCalledWith(
      [
        expect.objectContaining({ id: 'b', allowed: true }),
        expect.objectContaining({ id: 'a', type: AFTER_INGEST, allowed: false }),
      ],
      true,
    );
  });

  it('covers the folder that it was given for, and no other that the ingest reads', async () => {
    const { ask, ingest } = person();
    for (const folder of [undefined, '/opt']) {
      ask.mockClear();
      const graph = aroundIngest({ b: ingestScript(folder ? '/bin/c' : '/bin/b', { folder }) });
      const reading = (outputFolder: string) =>
        ingest(graph, { ...INGEST, savedAs: outputFolder, outputFolder });
      await reading('/repo/docs');
      await reading('/repo/docs/../docs');
      expect(ask).toHaveBeenCalledOnce();
      await reading('/repo');
      expect(ask).toHaveBeenCalledTimes(2);
      expect(ask.mock.lastCall![1]).toBe(true);
      expect(ask.mock.lastCall![0]).toMatchObject([
        { allowed: false, place: { folder: folder ?? '/repo' } },
      ]);
      // A yes to one folder takes no yes to another away.
      await reading('/repo/docs');
      expect(ask).toHaveBeenCalledTimes(2);
    }
  });

  it('covers where a link leads, and asks again right before the start where it leads elsewhere', async () => {
    const { ask, gate, files } = person([true, false]);
    const { calls, tools } = machine();
    // The files in memory hold no link, so the test follows this one itself.
    const real = files.promises.realpath.bind(files.promises);
    let leads = '/repo/docs';
    vi.spyOn(files.promises, 'realpath').mockImplementation((at) =>
      real(at === '/repo/in' ? leads : at),
    );
    const place = { ...INGEST, savedAs: '/repo/in', outputFolder: '/repo/in' };
    const graph = aroundIngest({ b: ingestScript('/bin/b') });
    const { allowed, guarded } = gate(graph, place, 'ingest');
    expect(await allowed(['b'])).toBe(true);
    leads = '/repo';
    const guard = guarded(tools, () => '');
    guard.output('b');
    const run = { program: '/bin/b', args: [], place: { folder: '/repo/in', environment: {} } };
    const { signal } = new AbortController();
    expect(await guard.run(run, signal, { out() {}, err() {} })).toEqual({ exitCode: 1 });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(calls).toEqual([]);
  });

  it('runs no step after a no, right before its start too', async () => {
    const { gate, ingest, write } = person([true, false]);
    const { calls, tools } = machine();
    const graph = aroundIngest({ b: ingestScript(RUN) });
    await ingest(graph);
    await write(RUN, 'two');
    const guard = gate(graph, INGEST, 'ingest').guarded(tools, () => 'Not allowed.');
    guard.output('b');
    const run = guard.run(
      { program: RUN, args: [], place: { folder: '/repo/docs', environment: {} } },
      new AbortController().signal,
      { out() {}, err() {} },
    );
    expect(await run).toEqual({ exitCode: 1 });
    expect(calls).toEqual([]);
  });
});

describe('toolGate', () => {
  it('asks again for a script that a command line names by a placeholder', async () => {
    const graph = one('/bin/echo', { shell: true, arguments: ['; <$outputfolder>/tidy.sh'] });
    expect(await asksAgain(graph, '/repo/docs/tidy.sh')).toBe(true);
  });

  it('stops on an argument that no file can be matched to, and names the node', async () => {
    const files = repo();
    await files.promises.writeFile(`/repo/scripts/${'a'.repeat(60)}`, textBytes('one'));
    const { allowed, ask } = person([], files);
    const slow = `/repo/scripts/${'*a'.repeat(12)}x`;
    await expect(allowed(one('/bin/sh', { arguments: [slow] }))).rejects.toThrow(
      `The compile graph can't run "a". The name pattern "${'*a'.repeat(12)}x" takes too many steps`,
    );
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks once, with each tool of the graph, before any of them runs', async () => {
    const { ask, allowed } = person();
    const graph = withPres({ b: pre('/bin/b') }, undefined, one('/bin/a'));
    expect(await allowed(graph)).toBe(true);
    expect(await allowed(graph)).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
    const [tools, again] = ask.mock.calls[0]!;
    expect(tools).toMatchObject([
      { id: 'b', type: 'pre', allowed: false },
      { id: 'a', type: 'post', allowed: false },
    ]);
    expect(again).toBe(false);
  });

  it('asks nothing for a graph that runs no tool', async () => {
    const { ask, allowed } = person();
    expect(await allowed(withPosts({}))).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('keeps no yes after a no, so it asks the next time', async () => {
    const { ask, allowed, kept } = person([false, true]);
    expect(await allowed(one('/bin/a'))).toBe(false);
    expect(kept.yes).toBeUndefined();
    expect(await allowed(one('/bin/a'))).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it.each<[string, string, Settings]>([
    ['the tool', '/bin/b', {}],
    ['an argument', '/bin/a', { arguments: ['-x'] }],
    ['the folder', '/bin/a', { folder: '/other' }],
    ['the environment', '/bin/a', { environment: { A: '1' } }],
    ['the shell', '/bin/a', { shell: true }],
    ['the inputs', '/bin/a', { inputs: [{ files: ['a.md'] }] }],
    ['the output', '/bin/a', { output: { files: ['a.md'] } }],
    ['how often it runs', '/bin/a', { runFor: 'all-files' }],
  ])('asks again when %s changes, and again when it changes back', async (_, tool, changed) => {
    const { ask, allowed } = person();
    await allowed(one('/bin/a'));
    await allowed(one(tool, changed));
    expect(ask).toHaveBeenLastCalledWith([expect.objectContaining({ allowed: false })], true);
    await allowed(one('/bin/a'));
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it('asks again when the step moves to the other stage, and nothing for a move in its own', async () => {
    const { ask, allowed } = person();
    const graph = withPosts({ a: post('/bin/a'), b: post('/bin/b') });
    await allowed(graph);
    await allowed(moveNode(graph, 'b', { before: 'a' }));
    expect(ask).toHaveBeenCalledOnce();
    await allowed(moveNode(graph, 'a', { before: BEFORE_COMPILE }));
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask).toHaveBeenLastCalledWith(
      [
        expect.objectContaining({ id: 'a', type: 'pre', allowed: false }),
        expect.objectContaining({ id: 'b', type: 'post', allowed: true }),
      ],
      true,
    );
  });

  it('asks nothing when only the order of the environment or a time limit changes', async () => {
    const { ask, allowed } = person();
    await allowed(one('/bin/a', { environment: { A: '1', B: '2' } }));
    await allowed(one('/bin/a', { environment: { B: '2', A: '1' }, timeLimit: 3 }));
    expect(ask).toHaveBeenCalledOnce();
  });

  it.each<[string, string, Settings, string]>([
    ['the tool', RUN, {}, RUN],
    [
      'a file with no ending',
      '/bin/t',
      { arguments: ['--with=/repo/scripts/plain'] },
      '/repo/scripts/plain',
    ],
    [
      'a filter',
      '/bin/pandoc',
      { folder: '/repo', arguments: ['--lua-filter=scripts/filter.lua'] },
      '/repo/scripts/filter.lua',
    ],
    [
      'a document that an interpreter runs',
      '/bin/python3.12',
      { arguments: ['-u', '/repo/scripts/notes.md'] },
      '/repo/scripts/notes.md',
    ],
    [
      'a document in a command string',
      '/bin/sh',
      { arguments: ['-ec', '. /repo/scripts/notes.md'] },
      '/repo/scripts/notes.md',
    ],
    [
      'a document in a shell line',
      '/bin/x',
      { shell: true, arguments: ['/repo/scripts/notes.md'] },
      '/repo/scripts/notes.md',
    ],
    ['a file of the environment', '/bin/bash', { environment: { BASH_ENV: RUN } }, RUN],
    ['a script that gives the inputs', '/bin/x', { inputs: [{ script: RUN }] }, RUN],
    ['an input set by hand', '/bin/sh', { inputs: [{ files: ['tidy.sh'] }] }, '/repo/docs/tidy.sh'],
    [
      'a script through the output folder',
      '/bin/x',
      { arguments: ['<$outputfolder>/../scripts/run.sh'] },
      RUN,
    ],
    [
      'a script by the name of the output',
      '/bin/x',
      { arguments: ['<$outputname>.md.sh', '<$outputfolder>/tidy.sh'] },
      '/repo/docs/tidy.sh',
    ],
    [
      'a script through the project',
      '/bin/x',
      { arguments: ['<$projectpath>/../scripts/own.sh'] },
      '/repo/Book.grimspec/scripts/own.sh',
    ],
  ])('asks again when the content changes of %s', async (_, tool, changed, file) => {
    expect(await asksAgain(one(tool, changed), file)).toBe(true);
  });

  it.each<[string, string, Settings, string]>([
    ['a tool outside the project', '/opt/tool.sh', {}, '/opt/tool.sh'],
    [
      'a document that a tool writes',
      '/bin/pandoc',
      { arguments: ['-o', '/repo/docs/book.pdf'] },
      '/repo/docs/book.pdf',
    ],
    [
      'a document that a tool takes first',
      '/bin/pandoc',
      { arguments: ['/repo/docs/book.md'] },
      '/repo/docs/book.md',
    ],
    [
      'a file that a word too long to be a pattern names',
      '/bin/sh',
      { arguments: ['*'.repeat(5000)] },
      RUN,
    ],
    [
      'a file in a folder outside the project',
      '/bin/sh',
      { arguments: ['/opt', '/opt/*'] },
      '/opt/tool.sh',
    ],
    [
      'a file whose name is a part of a word',
      '/bin/sh',
      { arguments: ['trundle', 'run-all'] },
      RUN,
    ],
  ])('asks nothing when the content changes of %s', async (_, tool, changed, file) => {
    expect(await asksAgain(one(tool, changed), file)).toBe(false);
  });

  it('keeps the yes for the files of each output folder', async () => {
    const { ask, allowed } = person();
    const graph = one('/bin/x', { arguments: ['tidy.sh'] });
    const elsewhere = { ...PLACE, savedAs: '/tmp/book.pdf', outputFolder: '/tmp' };
    await allowed(graph, elsewhere);
    await allowed(graph);
    expect(ask).toHaveBeenCalledTimes(2);
    await allowed(graph, elsewhere);
    await allowed(graph);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks again for another output folder, where the tool runs in it', async () => {
    const { ask, allowed } = person();
    const elsewhere = { ...PLACE, savedAs: '/repo/book.pdf', outputFolder: '/repo' };
    await allowed(one('/bin/x'));
    await allowed(one('/bin/x'), elsewhere);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.lastCall![0]).toMatchObject([{ allowed: false, place: { folder: '/repo' } }]);
    await allowed(one('/bin/x', { folder: '/opt' }));
    await allowed(one('/bin/x', { folder: '/opt' }), elsewhere);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it('covers the folder of a preview after its compile, and none that the caller makes before it', async () => {
    const { ask, gate } = person();
    const graph = withPres({ b: pre('/bin/b') }, {}, one('/bin/a'));
    const preview = async (made: string, folder: string | undefined) => {
      const place = { ...PLACE, savedAs: made, outputFolder: made };
      return await gate(graph, place, 'compile', { folder }).allowed(ownToolIds(graph));
    };
    await preview('/repo/run-1', '/repo/preview');
    await preview('/repo/run-2', '/repo/preview');
    await preview('/repo/run-3', undefined);
    expect(ask).toHaveBeenCalledOnce();
    expect(toolsIn(ask.mock.lastCall![0]).map(({ place }) => place?.folder)).toEqual([
      undefined,
      '/repo/preview',
    ]);
    await preview('/repo/run-4', '/repo');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('keeps only hashes, never a setting or a content', async () => {
    const { allowed, kept } = person();
    await allowed(one(RUN, { environment: { KEY: 'secret' } }));
    const hash = expect.stringMatching(/^[\da-f]{64}$/);
    expect(kept.yes).toEqual({
      tools: {
        a: {
          now: {
            around: 'compile',
            settings: hash,
            places: [hash],
            files: { [RUN]: hash },
            wrote: {},
          },
        },
      },
      compiled: {},
    });
  });
});

describe('the tools that a gate guards', () => {
  const call: ToolCall = { program: RUN, args: [], place: { folder: '/', environment: {} } };
  const { signal } = new AbortController();

  it('run after a yes, and ask again for a script that changed since', async () => {
    const { ask, gate, write } = person([true, false, true]);
    const { calls, tools } = machine();
    const { allowed, guarded } = gate(one(RUN));
    await allowed(['a']);
    const err = vi.fn<(text: string) => void>();
    const printed = { out() {}, err };
    const run = guarded(tools, () => 'Not allowed.');
    run.output('a');
    expect(await run.run(call, signal, printed)).toEqual({ exitCode: 0 });
    await write(RUN, 'two');
    expect(await run.run(call, signal, printed)).toEqual({ exitCode: 1 });
    expect(err).toHaveBeenCalledExactlyOnceWith('Not allowed.\n');
    // A no holds for the rest of the run.
    expect(await run.run(call, signal, printed)).toEqual({ exitCode: 1 });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(calls).toHaveLength(1);
  });
});

describe('what the runs write', () => {
  const { signal } = new AbortController();
  const printed = { out() {}, err() {} };
  const args = [RUN, '-o', '/repo/docs/out.json'];
  const graph = one('/bin/sh', { arguments: args });
  const call: ToolCall = {
    program: '/bin/sh',
    args,
    place: { folder: '/repo/docs', environment: {} },
  };

  it("asks nothing by itself: the tool's own file, and what the compile saved", async () => {
    const { ask, gate, write, kept } = person();
    const { tools } = machine();
    const written = { ...PLACE, written: ['/repo/docs/book.md'] };
    for (const text of ['one', 'two', 'three']) {
      await write('/repo/docs/book.md', text);
      const { allowed, guarded } = gate(graph, written);
      expect(await allowed(['a'])).toBe(true);
      const writes: ChainTools = {
        ...tools,
        run: async () => {
          await write('/repo/docs/out.json', text);
          return { exitCode: 0 };
        },
      };
      const writing = guarded(writes, () => '');
      writing.output('a');
      await writing.run(call, signal, printed);
    }
    expect(ask).toHaveBeenCalledOnce();
    expect(Object.keys(kept.yes!.tools['a']!.now!.wrote)).toEqual(['/repo/docs/out.json']);
    expect(Object.keys(kept.yes!.compiled)).toEqual(['/repo/docs/book.md']);
  });

  it('asks again at the start of a tool whose file changed after the yes, and runs it after a yes', async () => {
    const { ask, gate, write } = person();
    const { calls, tools } = machine();
    const { allowed, guarded } = gate(graph);
    await allowed(['a']);
    await write(RUN, 'evil');
    const guard = guarded(tools, () => '');
    guard.output('a');
    expect(await guard.run(call, signal, printed)).toEqual({ exitCode: 0 });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(calls).toHaveLength(1);
  });

  it('keeps no yes for a graph with no tool, whatever the compile saved', async () => {
    const { allowed, kept } = person();
    expect(await allowed(withPosts({}), { ...PLACE, written: ['/repo/docs/book.md'] })).toBe(true);
    expect(kept.yes).toBeUndefined();
  });
});

/** A graph with a script in the place of Write, and a post node. */
function scripted() {
  const script = { tool: '/bin/write', arguments: [], environment: {}, shell: false };
  return scriptNode(one('/bin/a'), WRITE_NODE, script);
}

describe('a script in the place of a step', () => {
  it('is in the question of a caller that runs it, before the post nodes, and in no other', async () => {
    const { ask, kept, files } = person();
    const given: ToolGateInput = {
      graph: scripted(),
      around: 'compile',
      place: PLACE,
      roots: ['/repo'],
      tracked: async () => [],
      list: async () => [],
      fileSystem: files.promises,
      home: HOME,
      committed: async () => undefined,
      yes: () => kept.yes,
      keep: (yes) => void (kept.yes = yes),
      ask,
    };
    await toolGate(given).allowed(['a']);
    expect(ask.mock.calls[0]![0].map(({ id }) => id)).toEqual(['a']);
    await toolGate({ ...given, scripts: true }).allowed(['a', WRITE_NODE]);
    expect(ask.mock.calls[1]![0].map(({ id, type }) => [id, type])).toEqual([
      [WRITE_NODE, 'step'],
      ['a', 'post'],
    ]);
    await toolGate({ ...given, scripts: true }).allowed(['a', WRITE_NODE]);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

describe('allowedIn', () => {
  it('gives each yes of the file, and none that is in no form of a yes', () => {
    const yes = { tools: {}, compiled: { '/b': 'z' } };
    const held = { projects: { '/a': yes, '/b': { a: true } } };
    expect([...allowedIn(held)]).toEqual([['/a', yes]]);
    expect(allowedIn(undefined).size).toBe(0);
  });
});

describe('withAllowed', () => {
  it('puts the yes of one project in, and leaves the others', () => {
    const yes = { tools: {}, compiled: {} };
    const other = { tools: {}, compiled: { '/b': 'z' } };
    expect(withAllowed({ projects: { '/a': other } }, '/b', yes)).toEqual({
      projects: { '/a': other, '/b': yes },
    });
    expect(withAllowed(undefined, '/b', yes)).toEqual({ projects: { '/b': yes } });
  });
});

describe('readYes', () => {
  it('takes only what a yes keeps', () => {
    const yes = {
      tools: {
        a: {
          now: { around: 'compile', settings: 'x', places: ['p'], files: { '/a': 'y' }, wrote: {} },
        },
      },
      compiled: { '/b': 'z' },
    };
    expect(readYes(yes)).toEqual(yes);
    expect(readYes({ a: true })).toBeUndefined();
  });
});

it('finds a node of After Compile in a group', () => {
  const graph = one('/bin/a');
  const stage = graph.nodes[AFTER_COMPILE];
  stage.nodes = {
    g: { type: 'group', bypassed: false, settings: { name: 'G' }, nodes: stage.nodes, wires: {} },
  };
  expect(ownToolIds(graph)).toEqual(['a']);
});

describe("a yes to a format's script", () => {
  const GRIMSPEC = '/repo/Book.grimspec';
  const COPY = `${GRIMSPEC}/uncompile/1/grimspec`;
  const KEPT = `${GRIMSPEC}/scripts/4EF6.md`;
  const ARGUMENT = '<$grimspecfolder>/scripts/4EF6.md';

  /** A person whose `.grimspec` keeps a script that git does not track, and a run's copy of it. */
  function keeping(copied = false, answers: boolean[] = []) {
    const files = repo();
    const ask = vi.fn<ToolGateInput['ask']>(async () => answers.shift() ?? true);
    const kept: { yes: ToolsYes | undefined } = { yes: undefined };
    const tracked: string[] = [];
    const write = async (file: string, text: string) => {
      await files.promises.mkdir(file.slice(0, file.lastIndexOf('/')), { recursive: true });
      await files.promises.writeFile(file, textBytes(text));
    };
    const gate = (
      graph: CompileGraph,
      inCopy = copied,
      output?: ProjectCopy['output'],
      written: string[] = [],
    ) =>
      toolGate({
        around: 'compile',
        graph,
        place: { ...PLACE, written, ...(output && { outputFolder: output.folder }) },
        roots: ['/repo'],
        grimspec: GRIMSPEC,
        tracked: async () => tracked,
        list: async () => [],
        ...(inCopy || output
          ? { copy: () => ({ project: `${COPY}/Book.scriv`, grimspec: COPY, output }) }
          : {}),
        ...(output ? { preview: { folder: undefined } } : {}),
        fileSystem: files.promises,
        home: HOME,
        committed: async () => undefined,
        yes: () => kept.yes,
        keep: (yes) => void (kept.yes = yes),
        ask,
      });
    return { ask, gate, write, files, kept, tracked };
  }

  it.each<[string, string, Settings]>([
    ['an interpreter', '/bin/sh', { arguments: [ARGUMENT] }],
    ['an interpreter with options', '/usr/bin/env', { arguments: ['ruby', '-Uw', ARGUMENT] }],
    ['a program of no known name', '/opt/odd', { arguments: [ARGUMENT] }],
    ['a command line', '/bin/sh', { shell: true, arguments: [`${ARGUMENT} | cat`] }],
    ['an environment variable', '/opt/odd', { environment: { FILE: KEPT } }],
  ])('goes with its content, where the node runs it with %s', async (_, tool, changed) => {
    const { ask, gate, write } = keeping();
    await write(KEPT, 'one');
    const graph = one(tool, changed);
    expect(await gate(graph).allowed(['a'])).toBe(true);
    expect(await gate(graph).allowed(['a'])).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
    expect(toolsIn(ask.mock.calls[0]![0])[0]!.files).toMatchObject([
      { real: KEPT, first: true, ofFormat: true },
    ]);
    await write(KEPT, 'two');
    expect(await gate(graph).allowed(['a'])).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[1]![0][0]!.allowed).toBe(false);
  });

  it('holds for the copy that a run gets, until the copy differs, and shows the kept file', async () => {
    const { ask, gate, write, files } = keeping(true);
    await write(KEPT, 'one');
    await write(`${COPY}/scripts/4EF6.md`, 'one');
    await files.promises.mkdir(`${COPY}/Book.scriv`, { recursive: true });
    const graph = one('/bin/sh', { arguments: [ARGUMENT] });
    expect(await gate(graph, false).allowed(['a'])).toBe(true);
    const { calls, tools } = machine();
    const guarded = gate(graph).guarded(tools, ({ program }) => program);
    const place = { folder: '/repo/docs', environment: {} };
    const output = { out() {}, err() {} };
    const { signal } = new AbortController();
    const runs = () => {
      guarded.output('a');
      const args = [`${COPY}/scripts/4EF6.md`];
      return guarded.run({ program: '/bin/sh', args, place }, signal, output);
    };
    expect(await runs()).toEqual({ exitCode: 0 });
    expect(ask).toHaveBeenCalledOnce();
    ask.mockResolvedValue(false);
    await write(`${COPY}/scripts/4EF6.md`, 'two');
    expect(await runs()).toEqual({ exitCode: 1 });
    expect(calls).toHaveLength(1);
    expect(toolsIn(ask.mock.calls[1]![0])[0]!.files).toMatchObject([
      { real: KEPT, ofFormat: true },
    ]);
  });

  it('holds for the copy of a file of the output folder, by the file that it is a copy of', async () => {
    const { ask, gate, write, files } = keeping();
    const own = '/repo/docs/format.cjs';
    const output = `${GRIMSPEC}/uncompile/2/output`;
    await write(own, 'one');
    await write(`${output}/format.cjs`, 'one');
    await files.promises.mkdir(`${COPY}/Book.scriv`, { recursive: true });
    const graph = one('/bin/sh', { arguments: ['format.cjs'] });
    const { tools } = machine();
    const copied = new Map([['format.cjs', own]]);
    const runs = async (copiesOf = copied) => {
      const copies = { folder: output, real: '/repo/docs', files: copiesOf, held: new Map() };
      const guarded = gate(graph, false, copies).guarded(tools, ({ program }) => program);
      guarded.output('a');
      return await guarded.run(
        { program: '/bin/sh', args: ['format.cjs'], place: { folder: output, environment: {} } },
        new AbortController().signal,
        { out() {}, err() {} },
      );
    };
    await runs();
    await runs();
    expect(ask).toHaveBeenCalledOnce();
    expect(toolsIn(ask.mock.calls[0]![0])[0]!.files).toMatchObject([{ real: own }]);
    await write(own, 'two');
    await write(`${output}/format.cjs`, 'two');
    await runs();
    expect(ask).toHaveBeenCalledTimes(2);
    // A file that a tool made there is a copy of none, so it counts by what it holds.
    await write(`${output}/format.cjs`, 'made');
    await runs(new Map());
    expect(ask).toHaveBeenCalledTimes(3);
    expect(toolsIn(ask.mock.lastCall![0])[0]!.files).toMatchObject([
      { real: own, hash: await hashOf(textBytes('made')) },
    ]);
  });

  it.each([
    ['/bin/sh', 'made.cjs', '/repo/site'],
    ['/bin/format', './made.json', '/repo/docs'],
  ])('holds for what a run made for %s, by where it goes', async (program, named, goesTo) => {
    const { ask, gate, write, files } = keeping();
    await files.promises.mkdir(`${COPY}/Book.scriv`, { recursive: true });
    await write('/repo/docs/.prettierrc', 'config');
    const graph = one(program, { arguments: [named, './.prettierrc'] });
    const run = async (id: string, text: string) => {
      const folder = `${GRIMSPEC}/uncompile/${id}/output`;
      await write(`${folder}/${path.basename(named)}`, text);
      await write(`${folder}/.prettierrc`, 'config');
      const copied = new Map([['.prettierrc', '/repo/docs/.prettierrc']]);
      const copies = { folder, real: '/repo/docs', files: copied, held: new Map(), goesTo };
      const guarded = gate(graph, false, copies).guarded(machine().tools, (each) => each.program);
      guarded.output('a');
      await guarded.run(
        { program, args: [named, './.prettierrc'], place: { folder, environment: {} } },
        new AbortController().signal,
        { out() {}, err() {} },
      );
    };
    await run('2', 'one');
    await run('3', 'one');
    expect(ask).toHaveBeenCalledOnce();
    expect(toolsIn(ask.mock.lastCall![0])[0]!.files.map(({ real }) => real)).toEqual([
      `${goesTo}/${path.basename(named)}`,
      '/repo/docs/.prettierrc',
    ]);
    await run('4', 'two');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('covers no copy of a file outside the project, as it covers no such file', async () => {
    const { ask, gate, write, files } = keeping();
    await files.promises.mkdir(`${COPY}/Book.scriv`, { recursive: true });
    const folder = `${GRIMSPEC}/uncompile/2/output`;
    await write('/other/.prettierrc', 'one');
    await write(`${folder}/.prettierrc`, 'one');
    const copied = new Map([['.prettierrc', '/other/.prettierrc']]);
    const copies = { folder, real: '/other', files: copied, held: new Map() };
    await gate(one('/bin/format', { arguments: ['./.prettierrc'] }), false, copies).allowed(['a']);
    expect(toolsIn(ask.mock.lastCall![0])[0]!.files).toEqual([]);
  });

  it('holds for what the copy has, and not for what the real file has at the question', async () => {
    const { ask, gate, write, files } = keeping();
    const config = '/repo/docs/.prettierrc';
    const folder = `${GRIMSPEC}/uncompile/2/output`;
    await write(config, 'allowed');
    await write(`${folder}/.prettierrc`, 'never allowed');
    await files.promises.mkdir(`${COPY}/Book.scriv`, { recursive: true });
    const graph = one('/bin/format', { arguments: ['./.prettierrc'] });
    /** The gate of a run that read the config with this text. */
    const planned = (text: string) =>
      gate(graph, false, {
        folder,
        real: '/repo/docs',
        files: new Map([['.prettierrc', config]]),
        held: new Map([[config, textBytes(text)]]),
      });
    await planned('allowed').allowed(['a']);
    await planned('allowed').allowed(['a']);
    expect(ask).toHaveBeenCalledOnce();
    const next = planned('never allowed');
    await next.allowed(['a']);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(toolsIn(ask.mock.lastCall![0])[0]!.files).toMatchObject([
      { real: config, hash: await hashOf(textBytes('never allowed')) },
    ]);
    // What the real file has now is not what the tool gets, so it asks nothing.
    await files.promises.rm(config);
    const guarded = next.guarded(machine().tools, ({ program }) => program);
    guarded.output('a');
    const call = { program: '/bin/format', args: ['./.prettierrc'] };
    const ended = await guarded.run(
      { ...call, place: { folder, environment: {} } },
      new AbortController().signal,
      { out() {}, err() {} },
    );
    expect(ended).toEqual({ exitCode: 0 });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks once for a file of the output folder, before the run copies it', async () => {
    const { ask, gate, write, files } = keeping();
    await write('/repo/docs/format.cjs', 'one');
    const output = `${GRIMSPEC}/uncompile/2/output`;
    await files.promises.mkdir(`${COPY}/Book.scriv`, { recursive: true });
    await files.promises.mkdir(output, { recursive: true });
    const copied = new Map<string, string>();
    const copies = { folder: output, real: '/repo/docs', files: copied, held: new Map() };
    const given = gate(one('/bin/sh', { arguments: ['format.cjs'] }), false, copies);
    expect(await given.allowed(['a'])).toBe(true);
    await write(`${output}/format.cjs`, 'one');
    copied.set('format.cjs', '/repo/docs/format.cjs');
    const guarded = given.guarded(machine().tools, ({ program }) => program);
    guarded.output('a');
    await guarded.run(
      { program: '/bin/sh', args: ['format.cjs'], place: { folder: output, environment: {} } },
      new AbortController().signal,
      { out() {}, err() {} },
    );
    expect(ask).toHaveBeenCalledOnce();
  });

  describe('for a compiled page that a script takes, on copies', () => {
    const SCRIPT = '/repo/scripts/run.sh';
    const REAL = '/repo/docs';

    /** A project whose run on copies compiled a page, with what starts the node's tool there. */
    async function onCopies(
      named: string,
      {
        tool = SCRIPT,
        stays = false,
        settings = {},
        before = 'old page',
        real = REAL,
        saves = false,
      }: {
        tool?: string;
        stays?: boolean;
        settings?: Settings;
        before?: string;
        real?: string;
        saves?: boolean;
      } = {},
    ) {
      const { ask, gate, write, files, kept, tracked } = keeping();
      const goesTo = stays ? undefined : REAL;
      await files.promises.mkdir(`${COPY}/Book.scriv`, { recursive: true });
      await write(SCRIPT, 'script');
      await write(`${REAL}/tool.cjs`, 'tool');
      if (before !== '') {
        await write(`${REAL}/p.md`, before);
      }
      const graph = (args = [named]) => one(tool, { arguments: args, ...settings });
      const copied = new Map<string, string>();
      const environment = settings.environment ?? {};
      const planned = async (id: string, page: string, held = graph()) => {
        const folder = `${GRIMSPEC}/uncompile/${id}/output`;
        await write(`${folder}/p.md`, page);
        const copies = { folder, real, files: copied, held: new Map(), goesTo };
        const made = gate(held, false, copies, saves ? [`${folder}/p.md`] : []);
        const isAllowed = await made.allowed(['a']);
        const start = async (args = [named], program = tool) => {
          const guarded = made.guarded(machine().tools, (each) => each.program);
          guarded.output('a');
          return await guarded.run(
            { program, args, place: { folder, environment } },
            new AbortController().signal,
            { out() {}, err() {} },
          );
        };
        return { folder, isAllowed, start };
      };
      return { ask, write, graph, planned, copied, files, kept, tracked };
    }

    /** The files of the last question, each with the hash that it shows. */
    const shown = (ask: Awaited<ReturnType<typeof onCopies>>['ask']) =>
      Object.fromEntries(
        toolsIn(ask.mock.lastCall![0])[0]!.files.map(({ real, hash }) => [real, hash]),
      );

    it.each<[string, string, Parameters<typeof onCopies>[1]]>([
      ['by its name', 'p.md', {}],
      ['by its name, where the output folder has none', 'p.md', { before: '' }],
      ['with an interpreter', 'p.md', { tool: '/bin/sh' }],
      ['by a name pattern', '*.md', {}],
      ['by the folder that it is in', '.', {}],
    ])('asks once %s, and shows the new page', async (_, named, given) => {
      const { ask, planned } = await onCopies(named, given);
      const { start } = await planned('2', 'new page');
      expect(await start()).toEqual({ exitCode: 0 });
      expect(ask).toHaveBeenCalledOnce();
      expect(shown(ask)[`${REAL}/p.md`]).toBe(await hashOf(textBytes('new page')));
    });

    it('asks once where the script is a file of the output folder too', async () => {
      const { ask, planned, copied, write } = await onCopies('p.md', { tool: './tool.cjs' });
      const { folder, start } = await planned('2', 'new page');
      await write(`${folder}/tool.cjs`, 'tool');
      copied.set('tool.cjs', `${REAL}/tool.cjs`);
      expect(await start()).toEqual({ exitCode: 0 });
      expect(ask).toHaveBeenCalledOnce();
    });

    it('goes by the real place of a page that the run gives to no folder', async () => {
      const { ask, planned, kept } = await onCopies('p.md', { stays: true, saves: true });
      expect(await (await planned('2', 'new page')).start()).toEqual({ exitCode: 0 });
      expect(ask).toHaveBeenCalledOnce();
      expect(Object.keys(shown(ask)).toSorted()).toEqual([`${REAL}/p.md`, SCRIPT]);
      expect(await (await planned('3', 'new page')).start()).toEqual({ exitCode: 0 });
      expect(ask).toHaveBeenCalledOnce();
      await planned('4', 'another page');
      expect(ask).toHaveBeenCalledTimes(2);
      // The run saved no page to the real folder, so the yes keeps none as saved there.
      expect(kept.yes!.compiled).toEqual({});
    });

    it('covers a page that goes to no folder where the real place is outside the project', async () => {
      const { ask, planned } = await onCopies('p.md', { stays: true, real: '/other' });
      await planned('2', 'new page');
      expect(shown(ask)['/other/p.md']).toBe(await hashOf(textBytes('new page')));
    });

    it.each<[string, string[], Settings]>([
      ['a second argument', [`--config=./tool.cjs`, 'p.md'], {}],
      ['the environment', [], { environment: { PAGE: 'p.md' } }],
    ])('asks again where git tracks the page of %s and it changed', async (_, args, given) => {
      const { ask, planned, graph, write, copied, tracked } = await onCopies('p.md', {
        settings: given,
      });
      tracked.push(`${REAL}/p.md`);
      copied.set('tool.cjs', `${REAL}/tool.cjs`);
      const { folder, start } = await planned('2', 'new page', graph(args));
      await write(`${folder}/tool.cjs`, 'tool');
      expect(await start(args)).toEqual({ exitCode: 0 });
      const before = ask.mock.calls.length;
      await write(`${folder}/p.md`, 'changed since');
      ask.mockResolvedValue(false);
      expect(await start(args)).toEqual({ exitCode: 1 });
      expect(ask).toHaveBeenCalledTimes(before + 1);
      expect(shown(ask)[`${REAL}/p.md`]).toBe(await hashOf(textBytes('changed since')));
    });

    it('covers the page of the run and the real one apart, where the tool gets both', async () => {
      const args = [`${REAL}/p.md`, 'p.md'];
      const { ask, planned, graph, write, tracked } = await onCopies('p.md');
      tracked.push(`${REAL}/p.md`);
      const { folder, start } = await planned('2', 'new page', graph(args));
      expect(await start(args)).toEqual({ exitCode: 0 });
      await write(`${folder}/p.md`, 'changed since');
      ask.mockResolvedValue(false);
      expect(await start(args)).toEqual({ exitCode: 1 });
      expect(shown(ask)).toMatchObject({
        [`${REAL}/p.md`]: await hashOf(textBytes('old page')),
        [`${folder}/p.md`]: await hashOf(textBytes('changed since')),
      });
    });

    it('asks nothing in the next run with the same page', async () => {
      const { ask, planned } = await onCopies('p.md');
      await (await planned('2', 'new page')).start();
      expect(await (await planned('3', 'new page')).start()).toEqual({ exitCode: 0 });
      expect(ask).toHaveBeenCalledOnce();
    });

    it('goes by the real page where the node runs in a folder of its own', async () => {
      const { ask, planned } = await onCopies('p.md', { settings: { folder: REAL } });
      await planned('2', 'new page');
      expect(shown(ask)[`${REAL}/p.md`]).toBe(await hashOf(textBytes('old page')));
    });

    it('asks again for another page in the next run', async () => {
      const { ask, planned } = await onCopies('p.md');
      await planned('2', 'new page');
      await planned('3', 'another page');
      expect(ask).toHaveBeenCalledTimes(2);
    });

    type Run = Awaited<ReturnType<Awaited<ReturnType<typeof onCopies>>['planned']>>;
    type Made = Awaited<ReturnType<typeof onCopies>>;

    it.each<[string, (made: Made, run: Run) => Promise<{ exitCode: number }>]>([
      [
        'the page',
        async ({ write }, { folder, start }) => {
          await write(`${folder}/p.md`, 'changed since');
          return await start();
        },
      ],
      [
        'the script',
        async ({ write }, { start }) => {
          await write(SCRIPT, 'changed since');
          return await start();
        },
      ],
      [
        'the file that the command line names',
        async ({ write }, { folder, start }) => {
          await write(`${folder}/other.md`, 'never shown');
          return await start(['other.md']);
        },
      ],
      [
        'the tool',
        async ({ write }, { start }) => {
          await write('/repo/scripts/other.sh', 'never shown');
          return await start(['p.md'], '/repo/scripts/other.sh');
        },
      ],
    ])('asks again right before the start where %s changed after the yes', async (_, change) => {
      const made = await onCopies('p.md');
      const run = await made.planned('2', 'new page');
      made.ask.mockResolvedValue(false);
      expect(await change(made, run)).toEqual({ exitCode: 1 });
      expect(made.ask).toHaveBeenCalledTimes(2);
    });

    it('asks again where the settings of the node change', async () => {
      const { ask, graph, planned } = await onCopies('p.md');
      await planned('2', 'new page');
      await planned('3', 'new page', graph(['p.md', '--write']));
      expect(ask).toHaveBeenCalledTimes(2);
    });
  });

  it('asks again where the script writes over itself', async () => {
    const { ask, gate, write } = keeping();
    await write(KEPT, 'one');
    const graph = one('/bin/sh', { arguments: [ARGUMENT] });
    const { tools } = machine();
    const run = vi.fn<ChainTools['run']>(async () => {
      await write(KEPT, 'two');
      return { exitCode: 0 };
    });
    const first = gate(graph);
    await first.allowed(['a']);
    const guarded = first.guarded({ ...tools, run }, ({ program }) => program);
    guarded.output('a');
    await guarded.run(
      { program: '/bin/sh', args: [KEPT], place: { folder: '/repo/docs', environment: {} } },
      new AbortController().signal,
      { out() {}, err() {} },
    );
    await gate(graph).allowed(['a']);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

/** A graph whose tool runs the script that the `.grimspec` keeps, with an option. */
const running = (option: string) =>
  one('/bin/sh', { arguments: ['<$grimspecfolder>/scripts/own.sh', option] });

describe('the yes to the tools of the last commit', () => {
  const GRIMSPEC = '/repo/Book.grimspec';
  const KEPT = `${GRIMSPEC}/scripts/own.sh`;
  const COPY = `${GRIMSPEC}/uncompile/1/grimspec`;
  const { signal } = new AbortController();
  const printed = { out() {}, err() {} };

  /** A person with a project in git, whose compile runs its tools now, and a look those of the commit. */
  function withCommit() {
    const files = repo();
    const committed = new Map<string, Uint8Array>();
    const ask = vi.fn<ToolGateInput['ask']>(async () => true);
    const kept: { yes: ToolsYes | undefined } = { yes: undefined };
    const gate = (graph: CompileGraph, runsCommitted: boolean) =>
      toolGate({
        graph,
        around: 'compile',
        place: PLACE,
        roots: ['/repo'],
        grimspec: GRIMSPEC,
        tracked: async () => [],
        list: async () => [],
        ...(runsCommitted && {
          copy: () => ({ project: `${COPY}/Book.scriv`, grimspec: COPY }),
          preview: { folder: undefined },
        }),
        fileSystem: files.promises,
        home: HOME,
        committed: async (file) => committed.get(file),
        runsCommitted,
        yes: () => kept.yes,
        keep: (yes) => void (kept.yes = yes),
        ask,
      });
    const write = (file: string, text: string) => files.promises.writeFile(file, textBytes(text));
    /** Commits this graph, and the script as it is on the disk. */
    async function commit(graph: CompileGraph) {
      committed.set(`${GRIMSPEC}/${COMPILE_GRAPH_FILE}`, textBytes(writeGraph(graph)));
      committed.set(KEPT, await files.promises.readFile(KEPT));
      await files.promises.mkdir(`${COPY}/scripts`, { recursive: true });
      await files.promises.mkdir(`${COPY}/Book.scriv`, { recursive: true });
      await files.promises.writeFile(`${COPY}/scripts/own.sh`, committed.get(KEPT)!);
    }
    /** Runs the node's tool on a script, with an option, and says how many questions that asked. */
    async function asks(graph: CompileGraph, runsCommitted: boolean, args: string[]) {
      const before = ask.mock.calls.length;
      const now = gate(graph, runsCommitted);
      expect(await now.allowed(['a'])).toBe(true);
      const guarded = now.guarded(machine().tools, () => '');
      guarded.output('a');
      const place = { folder: '/repo/docs', environment: {} };
      await guarded.run({ program: '/bin/sh', args, place }, signal, printed);
      return ask.mock.calls.length - before;
    }
    return {
      ask,
      kept,
      asks,
      write,
      committed,
      files,
      commit,
      compile: (option: string) => asks(running(option), false, [KEPT, option]),
      look: (option: string) => asks(running(option), true, [`${COPY}/scripts/own.sh`, option]),
    };
  }

  it('stands beside the yes to the tools of now, so neither run takes the yes of the other', async () => {
    const { commit, compile, look } = withCommit();
    await commit(running('-a'));
    expect(await compile('-a')).toBe(1);
    expect(await look('-a')).toBe(0);
    expect(await compile('-b')).toBe(1);
    expect(await look('-a')).toBe(0);
    expect(await compile('-b')).toBe(0);
    expect(await look('-a')).toBe(0);
  });

  it('stays where the compile asks for a new version before any look', async () => {
    const { commit, compile, look } = withCommit();
    await compile('-a');
    await commit(running('-a'));
    expect(await compile('-b')).toBe(1);
    expect(await look('-a')).toBe(0);
  });

  it('goes by the script as the commit holds it, while the disk has another', async () => {
    const { commit, compile, look, write } = withCommit();
    await commit(running('-a'));
    expect(await look('-a')).toBe(1);
    await write(KEPT, 'two');
    expect(await look('-a')).toBe(0);
    expect(await compile('-a')).toBe(1);
    expect(await look('-a')).toBe(0);
    expect(await compile('-a')).toBe(0);
  });

  it('holds for a script that only the commit still has', async () => {
    const { commit, look, files } = withCommit();
    await commit(running('-a'));
    await files.promises.rm(KEPT);
    expect(await look('-a')).toBe(1);
    expect(await look('-a')).toBe(0);
  });

  it('holds for a script that no commit has and no run copies, as the disk has it', async () => {
    const { asks, commit, write } = withCommit();
    const named = (option: string) => one('/bin/sh', { arguments: [RUN, option] });
    expect(await asks(named('-a'), false, [RUN, '-a'])).toBe(1);
    await commit(named('-a'));
    expect(await asks(named('-b'), false, [RUN, '-b'])).toBe(1);
    expect(await asks(named('-a'), true, [RUN, '-a'])).toBe(0);
    await write(RUN, 'two');
    expect(await asks(named('-b'), false, [RUN, '-b'])).toBe(1);
    expect(await asks(named('-a'), true, [RUN, '-a'])).toBe(1);
  });

  it('goes with a script that the last commit changed and the disk no longer has', async () => {
    const { commit, look, files, write } = withCommit();
    await commit(running('-a'));
    expect(await look('-a')).toBe(1);
    await write(KEPT, 'two');
    await commit(running('-a'));
    await files.promises.rm(KEPT);
    expect(await look('-a')).toBe(1);
  });

  it('is for no other old version', async () => {
    const { commit, compile, look, kept } = withCommit();
    await commit(running('-a'));
    await look('-a');
    await compile('-b');
    await commit(running('-b'));
    expect(await look('-b')).toBe(0);
    expect(kept.yes!.tools['a']!.committed).toEqual(kept.yes!.tools['a']!.now);
    expect(await compile('-a')).toBe(1);
    expect(await look('-b')).toBe(0);
    await commit(running('-c'));
    expect(await look('-c')).toBe(1);
  });

  it('stays while the page that its script takes is still to compile', async () => {
    const { ask, files, committed, kept } = withCommit();
    const graph = withPres({ b: pre() }, undefined, one(RUN, { arguments: ['p.md'] }));
    committed.set(`${GRIMSPEC}/${COMPILE_GRAPH_FILE}`, textBytes(writeGraph(graph)));
    committed.set('/repo/docs/p.md', textBytes('old page'));
    await files.promises.mkdir(`${COPY}/Book.scriv`, { recursive: true });
    const look = async (id: string, page: string) => {
      const folder = `${GRIMSPEC}/uncompile/${id}/output`;
      const output = { folder, real: '/repo/docs', files: new Map(), held: new Map() };
      const looks = (written: string[]) =>
        toolGate({
          graph,
          around: 'compile',
          place: { ...PLACE, outputFolder: folder, written },
          roots: ['/repo'],
          grimspec: GRIMSPEC,
          tracked: async () => ['/repo/docs/p.md'],
          list: async () => [],
          copy: () => ({ project: `${COPY}/Book.scriv`, grimspec: COPY, output }),
          preview: { folder: undefined },
          fileSystem: files.promises,
          home: HOME,
          committed: async (file) => committed.get(file),
          runsCommitted: true,
          yes: () => kept.yes,
          keep: (yes) => void (kept.yes = yes),
          ask,
        });
      await files.promises.mkdir(folder, { recursive: true });
      const before = ask.mock.calls.length;
      await looks([]).allowed(['b']);
      await files.promises.writeFile(`${folder}/p.md`, textBytes(page));
      await looks([`${folder}/p.md`]).allowed(['a']);
      return ask.mock.calls.length - before;
    };
    expect(await look('2', 'new page')).toBe(2);
    expect(await look('3', 'new page')).toBe(0);
    expect(await look('4', 'another page')).toBe(1);
  });

  it('goes with the last commit that no longer holds the graph, or holds none that reads', async () => {
    const { commit, compile, look, committed, kept } = withCommit();
    await commit(running('-a'));
    await look('-a');
    committed.set(`${GRIMSPEC}/${COMPILE_GRAPH_FILE}`, textBytes('{'));
    expect(await compile('-b')).toBe(1);
    expect(kept.yes!.tools['a']!.committed).toBeUndefined();
    committed.clear();
    expect(await compile('-b')).toBe(0);
  });
});

/** A graph that makes this project, and with it a tool where the test gives one. */
const making = (changed: Partial<NodeSettings<'make-project'>>, more = {}) =>
  withPosts({ made: makeProject({ inputs: [{ node: WRITE_NODE }], ...changed }), ...more });

/** A person who answers for the graph, with the gate of a run that makes projects. */
function maker(answers: boolean[] = [], home = HOME) {
  const { ask, kept, files } = person(answers);
  const made: string[] = [];
  const gate = (graph: CompileGraph) =>
    toolGate({
      graph,
      around: 'compile',
      projects: true,
      place: PLACE,
      roots: ['/repo', '/repo/Book.grimspec'],
      tracked: async () => [],
      list: async () => [],
      fileSystem: files.promises,
      home,
      committed: async () => undefined,
      yes: () => kept.yes,
      keep: (yes) => void (kept.yes = yes),
      ask,
    });
  const allowed = (graph: CompileGraph) => gate(graph).allowed(projectNodeIds(graph));
  /** Makes the project as a chain does, right after it starts the node. */
  async function makes(graph: CompileGraph, project: string) {
    const tools: ChainTools = {
      words: TOOL_WORDS,
      run: async () => ({ exitCode: 0 }),
      list: async () => ({ files: [], unread: [] }),
      read: async () => '',
      output: () => ({ add() {}, end: async () => {} }),
      makeProject: async (settings) => {
        made.push(settings.project);
        return { exitCode: 0, artifact: stepOutput({ written: [] }), said: [], placesRead: [] };
      },
    };
    const guarded = gate(graph).guarded(tools, ({ program, isProject }) =>
      isProject ? `no ${program}` : program,
    );
    guarded.output('made');
    return await guarded.makeProject!(projectSettings({ project }), [], '/repo/docs');
  }
  return { ask, kept, files, allowed, makes, made };
}

describe('a Make Project node that writes outside the project', () => {
  it('is in the question with the tools, and a yes holds until it changes', async () => {
    const { ask, allowed } = maker();
    const settings = { project: '/people/Made.scriv' };
    expect(await allowed(making(settings, { a: post('/bin/a') }))).toBe(true);
    expect(ask.mock.lastCall![0]).toMatchObject([
      { id: 'a', type: 'post' },
      { id: 'made', type: 'make-project', places: ['/people/Made.scriv'], allowed: false },
    ]);
    await allowed(making(settings, { a: post('/bin/a') }));
    expect(ask).toHaveBeenCalledOnce();
    const changes = [
      { ...settings, whenThere: 'make-again' as const },
      { ...settings, template: '/people/T.scrivtemplate' },
      { project: '/people/Other.scriv' },
    ];
    for (const [at, changed] of changes.entries()) {
      await allowed(making(changed));
      expect(ask).toHaveBeenCalledTimes(at + 2);
      expect(ask).toHaveBeenLastCalledWith(expect.anything(), true);
    }
  });

  it('is in no question where it writes in the repository of the project', async () => {
    const { ask, allowed, makes, made } = maker([false]);
    const graph = making({ project: '/repo/sub/Made.grimspec' });
    expect(await allowed(graph)).toBe(true);
    await makes(graph, '/repo/sub/Made.grimspec');
    expect(made).toHaveLength(1);
    expect(ask).not.toHaveBeenCalled();
  });

  it('goes by where a .grimspec in the repository keeps its .scriv', async () => {
    const { ask, allowed, files } = maker();
    await files.promises.mkdir('/people/Mine.scriv', { recursive: true });
    await files.promises.mkdir('/repo/In.grimspec', { recursive: true });
    const list = '{"scriv":[{"relative":"../../people/Mine.scriv"}]}';
    await files.promises.writeFile('/repo/In.grimspec/grimspec.scriv.json', list);
    await allowed(making({ project: '/repo/In.grimspec' }));
    expect(ask.mock.lastCall![0]).toMatchObject([{ places: ['/people/Mine.scriv'] }]);
  });

  it('keeps its yes once a .scriv beside its new .grimspec moved in', async () => {
    const { ask, allowed, files } = maker();
    const graph = making({ project: '/people/Made.grimspec' });
    await files.promises.mkdir('/people/Made.scriv', { recursive: true });
    await allowed(graph);
    expect(ask.mock.lastCall![0]).toMatchObject([
      { places: ['/people/Made.grimspec', '/people/Made.scriv'] },
    ]);
    await files.promises.mkdir('/people/Made.grimspec/Made.scriv', { recursive: true });
    await allowed(graph);
    expect(ask).toHaveBeenCalledOnce();
  });

  it.each(['/repo', '/repo/ada'])(
    'asks for each path outside the project where the repository is around the home folder %s',
    async (home) => {
      const { ask, allowed } = maker([], home);
      await allowed(making({ project: '/repo/sub/Made.scriv' }));
      expect(ask.mock.lastCall![0]).toMatchObject([{ places: ['/repo/sub/Made.scriv'] }]);
      await allowed(making({ project: '/repo/Book.grimspec/Made.scriv' }));
      expect(ask).toHaveBeenCalledOnce();
    },
  );

  it('makes nothing with no yes, right before it writes, and asks once in a chain', async () => {
    const { ask, makes, made } = maker([false]);
    const graph = making({ project: '/people/Made.scriv' });
    await expect(makes(graph, '/people/Made.scriv')).rejects.toThrow('no /people/Made.scriv');
    expect(made).toEqual([]);
    expect(ask).toHaveBeenCalledOnce();
    await makes(graph, '/people/Made.scriv');
    expect(made).toEqual(['/people/Made.scriv']);
  });
});
