import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  memoryFiles,
  readFileTextAsync,
  runSteps,
  STEP_STATE_VERSION,
  stepOutput,
  textBytes,
} from 'scriv-tools';
import type { WrittenFile } from 'scriv-tools';
import { fixtureModel, keepingGraph, modelWithPage } from '../../test/fixture-project.ts';
import { fixtureGraph, makeProject, post, pre, withPosts, withPres } from '../../test/graphs.ts';
import { UnchangedError } from '../compile/compile-graph-error.ts';
import { compiledBy } from '../compile/graph-order.ts';
import { bypassNode, scriptNode } from '../graph/change-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { StepScript } from '../graph/step-script.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import { TOOL_WORDS } from './tools.ts';
import type { ChainTools, ToolCall, ToolEnd, ToolOutput, ToolRunner } from './tools.ts';
import { toolNodes } from './tool-nodes.ts';
import { startWholeCompile } from './whole-compile.ts';
import type { ToolChain } from './whole-compile.ts';

/** The real output folder of the fixture, whose page compiles to `intro.md`. */
const OUTPUT = '/fixtures/docs';

/** The `.grimspec` that keeps the graph. */
const GRIMSPEC = '/fixtures/Fixture.grimspec';

/** The graph's file, which is there before a run, as a `.grimspec` holds it. */
const GRAPH_FILE = `${GRIMSPEC}/${COMPILE_GRAPH_FILE}`;

/** Write's text of the fixture's page. */
const PAGE: WrittenFile = { file: `${OUTPUT}/intro.md`, text: 'Hello world\n' };

/** A script in a step's place, which runs this tool. */
const script = (tool: string, changed: Partial<StepScript> = {}): StepScript => ({
  tool,
  arguments: [],
  environment: {},
  shell: false,
  ...changed,
});

/** What a tool does: it reaches the files, prints, and ends with an exit code, or with success. */
type Tool = (
  call: ToolCall,
  output: ToolOutput,
  disk: ReturnType<typeof memoryFiles>['promises'],
) => Promise<number | void>;

/** A tool that prints an error, and fails. */
const failing: Tool = async (_call, output) => {
  output.err('It broke.\n');
  return 3;
};

/** A computer in memory, with its tools by their full paths. */
function computer(tools: Record<string, Tool> = {}) {
  const files = memoryFiles([[GRAPH_FILE, textBytes('')]]);
  const calls: ToolCall[] = [];
  const runner: ToolRunner = {
    words: TOOL_WORDS,
    async run(call, _stop, output): Promise<ToolEnd> {
      calls.push(call);
      return { exitCode: (await tools[call.program]!(call, output, files.promises)) ?? 0 };
    },
    list: async (folder) => ({
      files: [...files.all().keys()]
        .filter((file) => file.startsWith(`${folder}/`))
        .map((file) => path.relative(folder, file)),
      unread: [],
    }),
    read: (file) => readFileTextAsync(files.promises, file),
  };
  /** The path of each file that a run left in the `.grimspec`. */
  const left = () => [...files.all().keys()].filter((file) => file !== GRAPH_FILE);
  /** Each line that the run warned with. */
  const warned: string[] = [];
  return { files, calls, runner, left, warned };
}

/** Starts the whole compile of the fixture by a graph, on a computer. */
async function started(
  graph: CompileGraph,
  { files, runner, warned }: Pick<ReturnType<typeof computer>, 'files' | 'runner' | 'warned'>,
  model?: GrimSpecModel,
  stop = new AbortController().signal,
) {
  const kept = await keepingGraph(model ?? (await fixtureModel()), graph);
  const fileSystem = files.promises;
  return await startWholeCompile({
    model: kept,
    output: OUTPUT,
    fileSystem,
    tools: runner,
    stop,
    warn: (line) => void warned.push(line),
  });
}

/** Starts the whole compile of the fixture by a graph, on the project itself. */
async function inPlace(
  graph: CompileGraph,
  { files, runner, warned }: ReturnType<typeof computer>,
  stop = new AbortController(),
  write = async (file: string, content: string | Uint8Array) => {
    await files.promises.writeFile(file, content);
    return true;
  },
) {
  return (await startWholeCompile({
    model: await keepingGraph(await fixtureModel(), graph),
    output: OUTPUT,
    toFolder: true,
    inPlace: { write },
    fileSystem: files.promises,
    tools: runner,
    stop: stop.signal,
    warn: (line) => void warned.push(line),
  }))!;
}

/** The whole compile of the fixture's page by a graph, on a computer. */
async function whole(graph: CompileGraph, on: ReturnType<typeof computer>) {
  const run = (await started(graph, on))!;
  try {
    return await run.finish([PAGE]);
  } finally {
    await run.remove();
  }
}

/** A formatter that puts "2" for "world" in each file that it takes. */
const formats: Tool = async ({ args }, _output, disk) => {
  for (const file of args) {
    await disk.writeFile(file, (await readFileTextAsync(disk, file)).replace('world', '2'));
  }
};

/** A post node that formats each of Write's files. */
const formatter = post('/bin/format', { inputs: [{ node: WRITE_NODE }] });

/** The arguments of a node that runs a format's script, on no file. */
const RUNS_SCRIPT = { arguments: ['<$grimspecfolder>/scripts/4EF6'] };

/** The fixture's run, whose caller gives the tools, and what it was asked. */
async function askedRun(graph: CompileGraph, on: ReturnType<typeof computer>, no?: 'pre' | 'post') {
  const chains: ToolChain[] = [];
  const kept = new Map<string, string>();
  const given = async (): Promise<ChainTools> => ({
    ...on.runner,
    output: (id) => ({
      add: (text) => void kept.set(id, `${kept.get(id) ?? ''}${text}`),
      end: async () => {},
    }),
  });
  const run = startWholeCompile({
    model: await keepingGraph(await fixtureModel(), graph),
    output: OUTPUT,
    toFolder: true,
    fileSystem: on.files.promises,
    tools: { ...on.runner, run: () => Promise.reject(new Error('Not these tools.')) },
    async toolsFor(chain) {
      chains.push(chain);
      if (chain.starts === no) {
        throw new Error('The person said no.');
      }
      return await given();
    },
    scriptTools: given,
    stop: new AbortController().signal,
    warn: (line) => void on.warned.push(line),
  });
  return { chains, kept, run };
}

/** One node before the compile, and one after it. */
function bothChains(): CompileGraph {
  const both = withPosts({ a: formatter });
  const stage = 'before-compile';
  both.nodes[stage] = withPres({ fill: pre('/bin/fill') }).nodes[stage];
  return both;
}
/** A tool that prints a word. */
const says: Tool = async (_call, output) => output.out('Done.');

describe('startWholeCompile', () => {
  it.each([
    ['holds none', fixtureGraph()],
    ['bypasses each', bypassNode(withPosts({ a: post() }), 'a', true)],
    ['only makes projects', withPosts({ a: makeProject() })],
  ])('starts nothing where the graph runs no tool: it %s', async (_, graph) => {
    const on = computer();
    expect(await started(graph, on)).toBeUndefined();
    expect(on.left()).toEqual([]);
  });

  it('starts nothing for a project with no .grimspec', async () => {
    const { files, runner } = computer();
    const model = await fixtureModel();
    const { signal } = new AbortController();
    expect(
      await startWholeCompile({
        model,
        output: OUTPUT,
        fileSystem: files.promises,
        tools: runner,
        stop: signal,
        warn: () => {},
      }),
    ).toBeUndefined();
  });

  it('runs the post nodes on a copy, gives the files by their real paths, and leaves no file', async () => {
    const on = computer({ '/bin/format': formats });
    expect(await whole(withPosts({ a: formatter, copy: makeProject() }), on)).toEqual({
      texts: new Map([[PAGE.file, 'Hello 2\n']]),
      made: new Map(),
    });
    expect(on.calls[0]!.args[0]).toMatch(
      /^\/fixtures\/Fixture\.grimspec\/uncompile\/[^/]+\/output\/intro\.md$/,
    );
    expect(on.left()).toEqual([]);
  });

  it('gives a tool a copy of the script that a format keeps, which leaves the kept one alone', async () => {
    const on = computer({
      '/bin/sh': async ({ args }, _output, disk) => {
        expect(await disk.readFile(args[0]!, 'utf8')).toBe('echo');
        await disk.writeFile(args[0]!, 'changed');
      },
    });
    const model = await fixtureModel();
    const kept = `${GRIMSPEC}/scripts/4EF6`;
    await model.project.files.writeAll([[kept, textBytes('echo')]]);
    await on.files.promises.mkdir(`${GRIMSPEC}/scripts`, { recursive: true });
    await on.files.promises.writeFile(kept, 'echo');
    const run = await started(withPosts({ a: post('/bin/sh', RUNS_SCRIPT) }), on, model);
    await run!.finish([PAGE]);
    await run!.remove();
    expect(on.calls[0]!.args[0]).toMatch(
      /^\/fixtures\/Fixture\.grimspec\/uncompile\/[^/]+\/grimspec\/scripts\/4EF6$/,
    );
    expect(await on.files.promises.readFile(kept, 'utf8')).toBe('echo');
    expect(on.left()).toEqual([kept]);
  });

  it('gives a tool the kept script itself where it compiles in place', async () => {
    const on = computer({ '/bin/sh': async () => {} });
    const run = await inPlace(withPosts({ a: post('/bin/sh', RUNS_SCRIPT) }), on);
    await run.write([{ file: PAGE.file, content: PAGE.text }]);
    expect(on.calls[0]!.args[0]).toBe(`${GRIMSPEC}/scripts/4EF6`);
  });

  it('gives each Markdown file that a tool makes besides, and no other file', async () => {
    const on = computer({
      '/bin/index': async ({ place: { folder } }, _output, disk) => {
        await disk.writeFile(path.join(folder, 'index.md'), '# Index\n');
        await disk.writeFile(path.join(folder, 'index.html'), '<h1>');
      },
    });
    const { made } = await whole(withPosts({ a: post('/bin/index') }), on);
    expect(made).toEqual(new Map([[`${OUTPUT}/index.md`, '# Index\n']]));
  });

  it('stops where a tool leaves no file that the project compiles to', async () => {
    const on = computer({ '/bin/format': async ({ args }, _output, disk) => disk.rm(args[0]!) });
    await expect(whole(withPosts({ a: formatter }), on)).rejects.toThrow(
      `Nothing changed, because the tools of After Compile leave no such file: ${PAGE.file}.`,
    );
  });

  it('stops where a post node fails with no branch for it, and gives what it printed', async () => {
    const on = computer({ '/bin/format': failing });
    const failed = whole(withPosts({ a: formatter }), on);
    await expect(failed).rejects.toThrow(
      new UnchangedError('the tool of "a", /bin/format, failed', ' It printed:\nIt broke.'),
    );
    expect(on.left()).toEqual([]);
  });

  it('goes on past a failure that a branch takes', async () => {
    const on = computer({ '/bin/lint': failing, '/bin/format': formats });
    const graph = withPosts(
      { lint: post('/bin/lint'), a: formatter },
      { w: { from: 'lint', to: 'a', on: 'failure' } },
    );
    expect((await whole(graph, on)).texts.get(PAGE.file)).toBe('Hello 2\n');
  });

  describe('with tools from the caller for each chain', () => {
    it('asks before the first tool of each, with where it runs and what Write wrote', async () => {
      const on = computer({ '/bin/fill': says, '/bin/format': formats });
      const { chains, kept, run } = await askedRun(bothChains(), on);
      const waited = (await run)!;
      expect(chains.map(({ starts, saved }) => [starts, saved.written])).toEqual([['pre', []]]);
      const [file] = await waited.write([{ file: PAGE.file, content: PAGE.text }]);
      expect(file!.content).toBe('Hello 2\n');
      const { saved, copy } = chains[1]!;
      expect(chains[1]!.starts).toBe('post');
      expect(saved.written).toEqual([path.join(saved.outputFolder, 'intro.md')]);
      expect(copy()).toMatchObject({ project: saved.project, grimspec: saved.grimspec });
      expect([...kept]).toEqual([['fill', 'Done.']]);
      await waited.remove();
      expect(on.left()).toEqual([]);
    });

    it('names the copy of each file that a node names, by the file that it is a copy of', async () => {
      const on = computer({ '/bin/format': async () => {} });
      const config = path.join(OUTPUT, 'format.json');
      await on.files.promises.mkdir(OUTPUT, { recursive: true });
      await on.files.promises.writeFile(config, '{}');
      const named = post('/bin/format', { arguments: ['--config', 'format.json'] });
      const { chains, run } = await askedRun(withPosts({ a: named }), on);
      const waited = (await run)!;
      await waited.write([{ file: PAGE.file, content: PAGE.text }]);
      const { copy, saved } = chains[0]!;
      expect(copy().output).toEqual({
        folder: saved.outputFolder,
        real: OUTPUT,
        files: new Map([['format.json', config]]),
        held: new Map([[config, new TextEncoder().encode('{}')]]),
      });
      await waited.remove();
    });

    it('asks with the graph as the project keeps it, whose full paths lead to the real files', async () => {
      const on = computer({ '/bin/format': async () => {} });
      const config = path.join(OUTPUT, 'format.json');
      await on.files.promises.mkdir(OUTPUT, { recursive: true });
      await on.files.promises.writeFile(config, '{}');
      const named = post('/bin/format', { arguments: ['--config', config] });
      const { chains, run } = await askedRun(withPosts({ a: named }), on);
      const waited = (await run)!;
      await waited.write([{ file: PAGE.file, content: PAGE.text }]);
      const { graph, saved } = chains[0]!;
      expect(toolNodes(graph)).toMatchObject([{ settings: { arguments: ['--config', config] } }]);
      expect(on.calls.map(({ args }) => args)).toEqual([
        ['--config', path.join(saved.outputFolder, 'format.json')],
      ]);
      await waited.remove();
    });

    it('runs no tool where the caller gives none, and leaves no folder', async () => {
      const on = computer({ '/bin/fill': says });
      await expect((await askedRun(bothChains(), on, 'pre')).run).rejects.toThrow(
        'The person said no.',
      );
      expect(on.calls).toEqual([]);
      expect(on.left()).toEqual([]);
      const { run } = await askedRun(withPosts({ a: formatter }), on, 'post');
      const waited = (await run)!;
      await expect(waited.write([{ file: PAGE.file, content: PAGE.text }])).rejects.toThrow(
        'said no',
      );
      await waited.remove();
      expect(on.calls).toEqual([]);
    });
  });

  it('gives the project as the pre-process nodes left their copy of it', async () => {
    const model = await modelWithPage('Hello world');
    const on = computer({
      '/bin/fill': async ({ args: [copy] }, _output, disk) => {
        const page = path.join(copy!, 'Files', 'Data', 'INTRO');
        await disk.writeFile(path.join(page, 'content.rtf'), '{\\rtf1\\ansi Filled in}');
        await disk.rm(path.join(page, 'content.styles'));
      },
    });
    const graph = withPres({ fill: pre('/bin/fill', { arguments: ['<$projectpath>'] }) });
    const run = (await started(graph, on, model))!;
    const page = path.join(model.project.dir, 'Files', 'Data', 'INTRO');
    const { promises } = run.model.project.files;
    expect(await readFileTextAsync(promises, path.join(page, 'content.rtf'))).toContain(
      'Filled in',
    );
    await expect(promises.stat(path.join(page, 'content.styles'))).rejects.toThrow('ENOENT');
    expect(run.runs.get('fill')).toEqual({ exitCode: 0, artifact: stepOutput({ written: [] }) });
    await expect(runSteps(compiledBy(run.model, graph, run.runs))).resolves.not.toHaveLength(0);
    await run.remove();
  });

  it('gives a pre-process node no artifact where it leaves none that can be read', async () => {
    const on = computer({ '/bin/fill': async () => {} });
    const graph = withPres({ fill: pre('/bin/fill', { output: { artifact: 'missing.json' } }) });
    const run = (await started(graph, on))!;
    expect(run.runs.get('fill')).toEqual({ exitCode: 0 });
    await run.remove();
  });

  it('gives the one file of a project that compiles to one, by its real path', async () => {
    const on = computer({ '/bin/format': formats });
    const model = await fixtureModel();
    const one = { ...model, project: { ...model.project, customFields: [] } };
    const kept = await keepingGraph(
      one,
      withPosts({ a: post('/bin/format', { arguments: ['<$outputname>.md'] }) }),
    );
    const { signal } = new AbortController();
    const output = '/fixtures/README.md';
    const run = (await startWholeCompile({
      model: kept,
      output,
      fileSystem: on.files.promises,
      tools: on.runner,
      stop: signal,
      warn: () => {},
    }))!;
    expect((await run.finish([{ file: output, text: 'Hello world\n' }])).texts).toEqual(
      new Map([[output, 'Hello 2\n']]),
    );
    await run.remove();
  });

  it('stops where a node names a file beside the one file of the project', async () => {
    const on = computer({ '/bin/format': formats });
    const model = await fixtureModel();
    const one = { ...model, project: { ...model.project, customFields: [] } };
    const pdf = post('/bin/format', { arguments: ['-o', '/fixtures/site/book.pdf'] });
    const running = startWholeCompile({
      model: await keepingGraph(one, withPosts({ a: pdf })),
      output: '/fixtures/site/book.md',
      fileSystem: on.files.promises,
      tools: on.runner,
      stop: new AbortController().signal,
      warn: () => {},
    });
    await expect(running).rejects.toThrow('"a" leads to /fixtures/site.');
  });

  it('stops where a pre-process node fails, and removes its folder', async () => {
    const on = computer({ '/bin/fill': failing });
    await expect(started(withPres({ fill: pre('/bin/fill') }), on)).rejects.toThrow(
      'Nothing changed, because the tool of "fill", /bin/fill, failed. It printed:\nIt broke.',
    );
    expect(on.left()).toEqual([]);
  });

  it("runs a script in a step's place on the step's input, with the project's copy", async () => {
    let read: { version: number; project: string; step: { id: string }; state: object } | undefined;
    const on = computer({
      '/bin/tidy': async ({ input }, output) => {
        read = JSON.parse(input!);
        output.out(JSON.stringify({ version: STEP_STATE_VERSION, state: read!.state }));
      },
    });
    const run = (await started(
      scriptNode(fixtureGraph(), 'transformations', script('/bin/tidy')),
      on,
    ))!;
    expect(read!.step.id).toBe('transformations');
    expect(read!.project).toMatch(/\/uncompile\/[^/]+\/project\/Fixture\.scriv$/);
    expect(run.runs.get('transformations')).toEqual({
      version: STEP_STATE_VERSION,
      state: read!.state,
    });
    await run.remove();
  });

  it("stops where a script in a step's place fails, with all that it printed", async () => {
    const on = computer({ '/bin/tidy': failing });
    const graph = scriptNode(fixtureGraph(), 'transformations', script('/bin/tidy'));
    await expect(started(graph, on)).rejects.toThrow(
      'the tool of "transformations", /bin/tidy, failed. It printed:\nIt broke.',
    );
  });

  describe("a script in Write's place", () => {
    const writing = scriptNode(
      fixtureGraph(),
      WRITE_NODE,
      script('/bin/write', { arguments: ['<$outputfolder>'] }),
    );

    it('writes the files, which the post nodes take', async () => {
      const on = computer({
        '/bin/write': async ({ args: [folder] }, output, disk) => {
          const file = path.join(folder!, 'intro.md');
          await disk.writeFile(file, 'Its own world\n');
          output.out(JSON.stringify(stepOutput({ written: [file] })));
        },
        '/bin/format': formats,
      });
      const graph = structuredClone(writing);
      Object.assign(graph.nodes['after-compile'], { nodes: { a: formatter }, wires: {} });
      expect(await whole(graph, on)).toEqual({
        texts: new Map([[PAGE.file, 'Its own 2\n']]),
        made: new Map(),
        writeScript: '/bin/write',
      });
    });

    it('stops before the post nodes where it names a file that it did not write', async () => {
      const on = computer({
        '/bin/write': async (_call, output) =>
          output.out(JSON.stringify(stepOutput({ written: [`${OUTPUT}/none.md`] }))),
        '/bin/format': formats,
      });
      const graph = structuredClone(writing);
      Object.assign(graph.nodes['after-compile'], { nodes: { a: formatter }, wires: {} });
      const run = await inPlace(graph, on);
      await expect(run.write([{ file: PAGE.file, content: PAGE.text }])).rejects.toThrow(
        `The compile stopped, because the script in place of Write, /bin/write, names a file that it did not write: ${OUTPUT}/none.md.`,
      );
      expect(on.calls.map(({ program }) => program)).toEqual(['/bin/write']);
    });

    it('stops, and names the script, where it leaves out a compiled file', async () => {
      const on = computer({
        '/bin/write': async (_call, output) =>
          output.out(JSON.stringify(stepOutput({ written: [] }))),
      });
      await expect(whole(writing, on)).rejects.toThrow(
        `because the script in place of Write, /bin/write, or a tool after it, leaves no such file: ${PAGE.file}.`,
      );
    });
  });

  it('stops once a stop ended the run', async () => {
    const stop = new AbortController();
    const on = computer({
      '/bin/fill': async () => {
        stop.abort('stopped');
      },
    });
    const graph = withPres({ fill: pre('/bin/fill') });
    await expect(started(graph, on, undefined, stop.signal)).rejects.toThrow(
      'Nothing changed, because a stop ended the run of the tools.',
    );
  });

  it('writes no file after a stop, and none after one that comes between two files', async () => {
    for (const before of [0, 1]) {
      const stop = new AbortController();
      const on = computer({ '/bin/format': formats });
      const wrote: string[] = [];
      const run = await inPlace(withPosts({ a: formatter }), on, stop, async (file) => {
        wrote.push(file);
        stop.abort('stopped');
        return true;
      });
      if (before === 0) {
        stop.abort('stopped');
      }
      const files = ['a.md', 'b.md'].map((name) => ({ file: `${OUTPUT}/${name}`, content: 'x' }));
      await expect(run.write(files)).rejects.toThrow('a stop ended the run of the tools.');
      expect(wrote).toHaveLength(before);
      expect(on.calls).toEqual([]);
    }
  });

  it('stops on a folder of the run that it cannot read', async () => {
    const on = computer({ '/bin/format': formats });
    on.runner.list = async () => ({ files: [], unread: ['No.'] });
    await expect(whole(withPosts({ a: formatter }), on)).rejects.toThrow(
      'Nothing changed, because the run could not read each file. No.',
    );
  });

  it('removes its folder where the copy of the project fails', async () => {
    const on = computer({ '/bin/format': formats });
    const { promises } = on.files;
    const write = promises.writeFile.bind(promises);
    vi.spyOn(promises, 'writeFile').mockImplementation(async (file, data) => {
      if (file.includes('/project/')) {
        throw new Error('No room.');
      }
      await write(file, data);
    });
    await expect(started(withPosts({ a: formatter }), on)).rejects.toThrow('No room.');
    expect(on.left()).toEqual([]);
  });

  it('stops before it writes a file that the project compiles to outside the output', async () => {
    const on = computer({ '/bin/format': formats });
    const run = (await started(withPosts({ a: formatter }), on))!;
    const before = on.left();
    const file = path.join(OUTPUT, '../../../../../README.md');
    await expect(run.finish([{ file, text: '# Read me\n' }])).rejects.toThrow(
      `Nothing changed, because the project compiles to ${file}, which is outside the output folder, ${OUTPUT}.`,
    );
    expect(on.left()).toEqual(before);
    expect(on.calls).toEqual([]);
    await run.remove();
  });

  it("gives Write's files as the tools left their copies, with an image as its bytes", async () => {
    const on = computer({ '/bin/format': formats });
    const graph = withPosts({
      a: post('/bin/format', { inputs: [{ node: WRITE_NODE, pattern: '*.md' }] }),
    });
    const run = (await started(graph, on))!;
    const image = { file: `${OUTPUT}/images/a.png`, content: Uint8Array.of(1, 2) };
    expect(await run.write([{ file: PAGE.file, content: PAGE.text }, image])).toEqual([
      { file: PAGE.file, content: 'Hello 2\n' },
      image,
    ]);
    const stray = { file: '/elsewhere/README.md', content: '' };
    await expect(run.write([stray])).rejects.toThrow('is outside the output folder');
    await run.remove();
    expect(on.files.all().has(PAGE.file)).toBe(false);
  });

  it("stops where a tool removes its copy of one of Write's files, and leaves the real one", async () => {
    const on = computer({ '/bin/format': async ({ args }, _output, disk) => disk.rm(args[0]!) });
    const run = (await started(withPosts({ a: formatter }), on))!;
    await on.files.promises.mkdir(OUTPUT, { recursive: true });
    await on.files.promises.writeFile(PAGE.file, 'As it is');
    await expect(run.write([{ file: PAGE.file, content: PAGE.text }])).rejects.toThrow(
      `Nothing changed, because the tools of After Compile leave no such file: ${PAGE.file}.`,
    );
    await run.remove();
    expect(await on.files.promises.readFile(PAGE.file, 'utf8')).toBe('As it is');
  });

  it('writes in place, outside the output folder too, and makes no folder of its own', async () => {
    const on = computer({ '/bin/format': formats });
    const run = await inPlace(withPosts({ a: formatter }), on);
    const readme = `${path.dirname(OUTPUT)}/README.md`;
    const left = await run.write([{ file: readme, content: 'Hello world\n' }]);
    await run.remove();
    expect(left).toEqual([{ file: readme, content: 'Hello 2\n' }]);
    expect(on.left()).toEqual([readme]);
  });

  it('stops a tool that a script before it gives a real file', async () => {
    const real = `${OUTPUT}/intro.md`;
    const on = computer({
      '/bin/list': async (_call, output) =>
        output.out(JSON.stringify(stepOutput({ written: [real] }))),
      '/bin/format': formats,
    });
    const graph = withPosts({ a: post('/bin/format', { inputs: [{ script: '/bin/list' }] }) });
    await expect(whole(graph, on)).rejects.toThrow(`/bin/format was to run on ${OUTPUT}`);
    expect(on.calls.map(({ program }) => program)).toEqual(['/bin/list']);
  });

  it("stops a script in a step's place that a tool before it leads to the real output by a link", async () => {
    const on = computer({
      // The files in memory hold no link, so the real path of the folder stands in for one.
      '/bin/link': async ({ args }, _output, disk) => {
        const realpath = disk.realpath.bind(disk);
        vi.spyOn(disk, 'realpath').mockImplementation((at) =>
          realpath(at.replace(args[0]!, OUTPUT)),
        );
      },
      '/bin/tidy': async ({ args, input }, output, disk) => {
        await disk.writeFile(`${await disk.realpath(args[0]!)}/intro.md`, 'changed');
        output.out(
          JSON.stringify({ version: STEP_STATE_VERSION, state: JSON.parse(input!).state }),
        );
      },
    });
    const real = `${OUTPUT}/intro.md`;
    await on.files.promises.mkdir(OUTPUT, { recursive: true });
    await on.files.promises.writeFile(real, 'kept');
    const names = { arguments: ['<$outputfolder>/figures'] };
    const graph = scriptNode(
      withPres({ link: pre('/bin/link', names) }),
      'transformations',
      script('/bin/tidy', names),
    );
    const { run } = await askedRun(graph, on);
    await expect(run).rejects.toThrow(`/bin/tidy was to run on ${OUTPUT}`);
    expect(on.calls.map(({ program }) => program)).toEqual(['/bin/link']);
    expect(await on.files.promises.readFile(real, 'utf8')).toBe('kept');
  });

  it('stops on a stop that comes while it reads the files that the tools left', async () => {
    const stop = new AbortController();
    const on = computer({ '/bin/format': formats });
    const { promises } = on.files;
    on.runner.read = async (file) => {
      stop.abort('stopped');
      return await readFileTextAsync(promises, file);
    };
    const run = (await started(withPosts({ a: formatter }), on, undefined, stop.signal))!;
    await expect(run.finish([PAGE])).rejects.toThrow('a stop ended the run of the tools.');
    await run.remove();
  });

  it("keeps the tool's own error where it can't remove the folder, and says which folder stays", async () => {
    const on = computer({ '/bin/fill': failing });
    vi.spyOn(on.files.promises, 'rm').mockRejectedValue(new Error('It is busy.'));
    await expect(started(withPres({ fill: pre('/bin/fill') }), on)).rejects.toThrow('It broke.');
    expect(on.warned).toEqual([
      expect.stringMatching(
        /^The folder \/fixtures\/Fixture\.grimspec\/uncompile\/[^/]+ stays, because its removal failed: It is busy\. Remove it yourself\.$/,
      ),
    ]);
  });

  it('warns where the folder of the runs stays for another reason than a run beside it', async () => {
    const on = computer({ '/bin/format': formats });
    vi.spyOn(on.files.promises, 'rmdir').mockRejectedValue(
      Object.assign(new Error('No.'), { code: 'EPERM' }),
    );
    await whole(withPosts({ a: formatter }), on);
    expect(on.warned).toHaveLength(1);
  });

  it('removes its folder twice with no warning', async () => {
    const on = computer({ '/bin/format': formats });
    const run = (await started(withPosts({ a: formatter }), on))!;
    await run.remove();
    await run.remove();
    expect(on.warned).toEqual([]);
  });

  it('takes its lines back out of a .gitignore, but not after another change to the file', async () => {
    const file = `${GRIMSPEC}/.gitignore`;
    for (const [added, left] of [
      ['', '/mine/'],
      ['/new/\n', '/uncompile/'],
    ] as const) {
      const on = computer({ '/bin/format': formats });
      const { promises } = on.files;
      await on.files.writeAll([[file, textBytes('/mine/')]]);
      const run = (await started(withPosts({ a: formatter }), on))!;
      const during = await readFileTextAsync(promises, file);
      expect(during).toContain('/uncompile/');
      await promises.writeFile(file, `${during}${added}`);
      await run.remove();
      const after = await readFileTextAsync(promises, file);
      expect(added === '' ? after === left : after.includes(left)).toBe(true);
    }
  });

  it('keeps the lines of the .gitignore while another run has its folder there', async () => {
    const on = computer({ '/bin/format': formats });
    await on.files.writeAll([[`${GRIMSPEC}/uncompile/other/note`, textBytes('')]]);
    await whole(withPosts({ a: formatter }), on);
    expect(await readFileTextAsync(on.files.promises, `${GRIMSPEC}/.gitignore`)).toContain(
      '/uncompile/',
    );
  });

  it('keeps the folder of another run, and a .gitignore that lists the folder already', async () => {
    const on = computer({ '/bin/format': formats });
    const other = `${GRIMSPEC}/uncompile/other/note`;
    const ignore = '# The copies that an uncompile runs the tools on\n/uncompile/\n';
    await on.files.writeAll([
      [other, textBytes('')],
      [`${GRIMSPEC}/.gitignore`, textBytes(ignore)],
    ]);
    await whole(withPosts({ a: formatter }), on);
    expect(on.left().toSorted()).toEqual([`${GRIMSPEC}/.gitignore`, other]);
    expect(await readFileTextAsync(on.files.promises, `${GRIMSPEC}/.gitignore`)).toBe(ignore);
  });
});
