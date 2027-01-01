import { stepOutput } from 'scriv-tools';
import { EXIT } from '@magicians/command-line/exit-codes';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  chain as wiresOf,
  makeProject,
  post,
  pre,
  toolSettings,
  withPosts,
  withPres,
} from '../../test/graphs.ts';
import type { MadeProject } from '../compile/make-project.ts';
import type { Branch, CompileGraph, GroupNode } from '../graph/compile-graph.ts';
import { MINUTE_MS } from '../graph/post-settings.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { runPostNodes, runPreNodes } from './run-chain.ts';
import type { SavedCompile } from './run-chain.ts';
import { TOOL_WORDS } from './tools.ts';
import type { ChainTools, ToolCall, ToolEnd } from './tools.ts';

afterEach(() => void vi.useRealTimers());

/** Runs the chain with a Stop that the person never chooses, unless the test gives one. */
const runChain = (
  graph: CompileGraph,
  saved: SavedCompile,
  tools: ChainTools,
  stop = new AbortController().signal,
) => runPostNodes(graph, saved, tools, stop);

const OUT = '/out';
const SAVED: SavedCompile = {
  savedAs: '/out/p.md',
  outputFolder: OUT,
  written: ['/out/p.md'],
  toFolder: false,
};

/** A compile that Save as Folder saved, as two files in the folder. */
const IN_FOLDER: SavedCompile = {
  savedAs: OUT,
  outputFolder: OUT,
  written: ['/out/a.md', '/out/docs/b.md'],
  toFolder: true,
};

type Settings = NodeSettings<'post'>;

/** A node of the graph: a post node's settings, or a bypassed one's as `[settings, true]`. */
type Given = Settings | [Settings, boolean];

/**
 * A graph of post nodes in After Compile, with wires `from>to` and each wire's branch. A wire from
 * Write starts a chain, which the stage holds as a node that no wire comes to.
 */
const graphOf = (nodes: Record<string, Given>, wires: [string, string, Branch?][]): CompileGraph =>
  withPosts(
    Object.fromEntries(
      Object.entries(nodes).map(([id, given]) => {
        const [settings, bypassed] = Array.isArray(given) ? given : [given, false];
        return [id, { type: 'post' as const, bypassed, settings }];
      }),
    ),
    Object.fromEntries(
      wires
        .filter(([from]) => from !== 'write')
        .map(([from, to, on], at) => [`w${at}`, { from, to, ...(on === undefined ? {} : { on }) }]),
    ),
  );

/**
 * How a tool ends as the fake machine runs it: its exit code, what it prints to each stream, and
 * the files it adds.
 */
type Ending = ToolEnd & { out?: string; err?: string; makes?: [string, string][] };

/** A tool as the fake machine runs it: how it ends, from its arguments, and its run's Stop. */
type Tool = (args: readonly string[], stop: AbortSignal) => Ending | Promise<Ending>;

/** Makes no project, as a run that something stops. */
function unmade(project: string): never {
  throw new Error(`${project} is there already.`);
}

/** A project that the machine makes, as one file, with how the node ends. */
const madeProject =
  (exitCode: number) =>
  (project: string): MadeProject => ({
    exitCode,
    artifact: stepOutput({ written: [`${project}/a.scrivx`], removed: [], warnings: [] }),
    said: ['One.', 'Two.'],
    placesRead: [],
  });

/**
 * A machine in memory: its tools by path, the output folder's files with their text, and each
 * node's output file. A node whose ID is in `unwritable` can't write its output file. `projects` makes
 * each project.
 */
function machine(
  tools: Record<string, Tool>,
  files: Record<string, string> = { 'p.md': '#' },
  unread: string[] = [],
  unwritable: string[] = [],
  projects: (project: string) => MadeProject = unmade,
) {
  const held = new Map(Object.entries(files));
  const ran: ToolCall[] = [];
  const listed: string[] = [];
  /** What each node's output file holds, by the node's ID. */
  const written: Record<string, string> = {};
  /** The files that each project was made from, by the project's path. */
  const made: Record<string, readonly string[]> = {};
  /** Hears that the next tool starts. */
  let starts: (() => void) | undefined;
  const fake: ChainTools = {
    async makeProject({ project }, taken, outputFolder) {
      expect(outputFolder).toBe(OUT);
      made[project] = taken;
      return projects(project);
    },
    words: TOOL_WORDS,
    async run(call, stop, output) {
      const { program, args } = call;
      ran.push(call);
      starts?.();
      const { makes = [], out = '', err = '', ...end } = await tools[program]!(args, stop);
      makes.forEach(([file, text]) => held.set(file, text));
      output.out(out);
      output.err(err);
      return end;
    },
    output(id) {
      written[id] = '';
      return {
        add: (text) => void (written[id] += text),
        end: async () => {
          if (unwritable.includes(id)) {
            throw new Error(`${id} has no room.`);
          }
        },
      };
    },
    async list(folder) {
      listed.push(folder);
      return { files: [...held.keys()], unread };
    },
    async read(path) {
      const text = held.get(path.slice(OUT.length + 1));
      if (text === undefined) {
        throw new Error(`${path} is not there.`);
      }
      return text;
    },
  };
  /** Resolves as the next tool starts. */
  const started = () =>
    new Promise<void>((resolve) => {
      starts = resolve;
    });
  return { fake, ran, listed, written, started, made };
}

/** A node that takes Write's files and those of the artifact that a script prints. */
const taking = (script: string) =>
  toolSettings('/bin/a', { inputs: [{ node: 'write' }, { script }] });

const ok: Tool = () => ({ exitCode: 0, out: 'done\n' });
const failing =
  (exitCode: number): Tool =>
  () => ({ exitCode, err: 'broke\n' });

/** A tool that runs until its run stops, and ends as a stopped run does. */
const endless: Tool = (_args, stop) =>
  new Promise((resolve) =>
    stop.addEventListener('abort', () =>
      resolve({ exitCode: EXIT.failed, endedBy: stop.reason, out: 'partway\n' }),
    ),
  );

/** The line that the run adds to the output of a node that a stop ended. */
const STOPPED = `${TOOL_WORDS.stopped()}\n`;

/** The fixture's graph, whose After Compile holds one group of these nodes. */
function inGroup(nodes: GroupNode['nodes']): CompileGraph {
  const graph = withPosts({});
  Object.assign(graph.nodes['after-compile'], {
    nodes: { out: { type: 'group', settings: { name: 'Out' }, bypassed: false, nodes, wires: {} } },
  });
  return graph;
}

describe('the run of the post nodes after Write', () => {
  it('runs each node in turn on the files Write saved, in the output folder', async () => {
    const { fake, ran, written } = machine({ '/bin/a': ok, '/bin/b': ok });
    const graph = graphOf(
      {
        a: toolSettings('/bin/a', {
          inputs: [{ node: 'write' }],
          arguments: ['-o', '<$outputname>.html', '-C', '<$outputfolder>'],
          environment: { LANG: 'C' },
        }),
        b: toolSettings('/bin/b', { folder: '/work' }),
      },
      [
        ['write', 'a'],
        ['a', 'b'],
      ],
    );
    const chain = await runChain(graph, SAVED, fake);
    expect(ran).toEqual([
      {
        program: '/bin/a',
        args: ['-o', '/out/p.html', '-C', OUT, '/out/p.md'],
        place: { folder: OUT, environment: { LANG: 'C' } },
      },
      { program: '/bin/b', args: [], place: { folder: '/work', environment: {} } },
    ]);
    const none = stepOutput({ written: [] });
    expect(chain).toEqual({
      nodes: {
        a: { exitCode: 0, failures: [], artifact: none },
        b: { exitCode: 0, failures: [], artifact: none },
      },
      stopped: [],
    });
    expect(written).toEqual({ a: 'done\n', b: 'done\n' });
  });

  it('stops on a pattern that can never be matched, and names the node', async () => {
    const slow = `${'*a'.repeat(12)}x`;
    const name = 'a'.repeat(60);
    for (const source of [{ files: [slow] }, { node: 'write', pattern: slow }]) {
      const { fake, ran } = machine({ '/bin/a': ok }, { [name]: '#' });
      const graph = graphOf({ a: toolSettings('/bin/a', { inputs: [source] }) }, [['write', 'a']]);
      const saved = { ...IN_FOLDER, written: [`${OUT}/${name}`] };
      await expect(runChain(graph, saved, fake)).rejects.toThrow(
        `The compile graph can't run "a". The name pattern "${slow}" takes too many steps to match ${name}.`,
      );
      expect(ran).toEqual([]);
    }
  });

  it('follows the branches that match how a tool ended', async () => {
    const { fake, ran } = machine({
      '/bin/a': failing(3),
      '/bin/ok': ok,
      '/bin/bad': ok,
      '/bin/three': ok,
    });
    const graph = graphOf(
      {
        a: toolSettings('/bin/a'),
        ok: toolSettings('/bin/ok'),
        bad: toolSettings('/bin/bad'),
        three: toolSettings('/bin/three'),
      },
      [
        ['write', 'a'],
        ['a', 'ok', 'success'],
        ['a', 'bad', 'failure'],
        ['a', 'three', 3],
      ],
    );
    const chain = await runChain(graph, SAVED, fake);
    expect(ran.map(({ program }) => program)).toEqual(['/bin/a', '/bin/bad', '/bin/three']);
    expect(chain.stopped).toEqual([]);
    expect(chain.nodes.a?.exitCode).toBe(3);
  });

  it('stops the chain at a failure with no branch for it, unless the node goes on', async () => {
    const tools = { '/bin/a': failing(2), '/bin/b': ok };
    const wires: [string, string][] = [
      ['write', 'a'],
      ['a', 'b'],
    ];
    const stopping = machine(tools);
    const stopped = await runChain(
      graphOf({ a: toolSettings('/bin/a'), b: toolSettings('/bin/b') }, wires),
      SAVED,
      stopping.fake,
    );
    expect(stopped).toEqual({
      nodes: {
        a: {
          exitCode: 2,
          failures: [{ args: [], exitCode: 2 }],
          artifact: stepOutput({ written: [] }),
        },
      },
      stopped: ['a'],
    });
    const going = machine(tools);
    const goes = graphOf(
      { a: toolSettings('/bin/a', { stopOnFailure: false }), b: toolSettings('/bin/b') },
      wires,
    );
    expect(Object.keys((await runChain(goes, SAVED, going.fake)).nodes)).toEqual(['a', 'b']);
  });

  it('passes the chain on past a bypassed node without running it', async () => {
    const { fake, ran } = machine({ '/bin/a': ok, '/bin/b': ok });
    const graph = graphOf({ a: [toolSettings('/bin/a'), true], b: toolSettings('/bin/b') }, [
      ['write', 'a'],
      ['a', 'b'],
    ]);
    expect(Object.keys((await runChain(graph, SAVED, fake)).nodes)).toEqual(['b']);
    expect(ran.map(({ program }) => program)).toEqual(['/bin/b']);
  });

  it('runs the tool for every file, and keeps each run that fails', async () => {
    const codes: Record<string, number> = { '/out/b.md': 4, '/out/c.md': 9 };
    const { fake, ran, written } = machine({
      '/bin/a': ([file]) => ({ exitCode: codes[file!] ?? 0, out: `${file}\n` }),
    });
    const saved = { ...SAVED, written: ['/out/a.md', '/out/b.md', '/out/c.md'] };
    const graph = graphOf({ a: toolSettings('/bin/a', { inputs: [{ node: 'write' }] }) }, [
      ['write', 'a'],
    ]);
    const chain = await runChain(graph, saved, fake);
    expect(ran.map(({ args }) => args)).toEqual([['/out/a.md'], ['/out/b.md'], ['/out/c.md']]);
    expect(written.a).toBe('/out/a.md\n/out/b.md\n/out/c.md\n');
    expect(chain.nodes.a).toMatchObject({
      exitCode: 4,
      failures: [
        { args: ['/out/b.md'], exitCode: 4 },
        { args: ['/out/c.md'], exitCode: 9 },
      ],
    });
    expect(chain.stopped).toEqual(['a']);
  });

  it("gives the next node the files of the artifact a tool writes, and says when it can't read one", async () => {
    const artifact = JSON.stringify(stepOutput({ written: ['/out/p.html'] }));
    const { fake, ran, written } = machine({
      '/bin/a': () => ({
        exitCode: 0,
        makes: [
          ['p.html', ''],
          ['a.json', artifact],
        ],
      }),
      '/bin/b': ok,
      '/bin/c': ok,
    });
    const graph = graphOf(
      {
        a: toolSettings('/bin/a', { output: { artifact: 'a.json' } }),
        b: toolSettings('/bin/b', {
          inputs: [{ node: 'a' }],
          output: { artifact: 'missing.json' },
        }),
        c: toolSettings('/bin/c', { inputs: [{ node: 'b' }] }),
      },
      [
        ['write', 'a'],
        ['a', 'b'],
        ['b', 'c'],
      ],
    );
    const chain = await runChain(graph, SAVED, fake);
    expect(ran.map(({ args }) => args)).toEqual([[], ['/out/p.html'], []]);
    expect(chain.nodes.a?.artifact).toEqual(stepOutput({ written: ['/out/p.html'] }));
    const file = '/out/missing.json';
    const noArtifact = TOOL_WORDS.artifact({ file, reason: `${file} is not there.` });
    expect(chain.nodes.b).toEqual({ exitCode: 0, failures: [], noArtifact });
    expect(written.b).toBe(`done\n${noArtifact}\n`);
  });

  it('gives no reason for the missing artifact of a tool that failed', async () => {
    const { fake } = machine({ '/bin/a': () => ({ exitCode: 2 }) });
    const node = toolSettings('/bin/a', { output: { artifact: 'missing.json' } });
    const { nodes } = await runChain(graphOf({ a: node }, [['write', 'a']]), SAVED, fake);
    expect(nodes.a?.exitCode).toBe(2);
    expect(nodes.a).not.toHaveProperty('noArtifact');
  });

  it('makes the artifact of files set by hand from those in the output folder after the run', async () => {
    const { fake } = machine({
      '/bin/a': () => ({ exitCode: 0, makes: [['site/index.html', '']] }),
    });
    const graph = graphOf({ a: toolSettings('/bin/a', { output: { files: ['site/*.html'] } }) }, [
      ['write', 'a'],
    ]);
    expect((await runChain(graph, SAVED, fake)).nodes.a?.artifact).toEqual(
      stepOutput({ written: ['/out/site/index.html'] }),
    );
  });

  it('takes the files of an artifact that a script prints, and fails the node when it prints none', async () => {
    const printed = JSON.stringify(stepOutput({ written: ['/out/x.md'] }));
    const { fake, ran, written } = machine({
      '/bin/list': () => ({ exitCode: 0, out: printed, err: 'listing\n' }),
      '/bin/junk': () => ({ exitCode: 0, out: 'not JSON' }),
      '/bin/gone': failing(5),
      '/bin/a': ok,
    });
    const listed = graphOf({ a: taking('/bin/list') }, [['write', 'a']]);
    expect((await runChain(listed, SAVED, fake)).nodes.a?.exitCode).toBe(0);
    // What the script prints to stdout is its artifact, which stays out of the node's output.
    expect(written.a).toBe('listing\ndone\ndone\n');
    expect(ran).toEqual([
      { program: '/bin/list', args: [], place: { folder: OUT, environment: {} } },
      { program: '/bin/a', args: ['/out/p.md'], place: { folder: OUT, environment: {} } },
      { program: '/bin/a', args: ['/out/x.md'], place: { folder: OUT, environment: {} } },
    ]);
    const runs = ran.length;
    const junk = await runChain(graphOf({ a: taking('/bin/junk') }, [['write', 'a']]), SAVED, fake);
    expect(junk.nodes.a).toEqual({ exitCode: EXIT.failed, failures: [] });
    expect(written.a).toMatch(
      /^not JSON\/bin\/junk printed no output artifact, so the node did not run its tool\. .+\n$/,
    );
    const gone = await runChain(graphOf({ a: taking('/bin/gone') }, [['write', 'a']]), SAVED, fake);
    expect(gone).toEqual({ nodes: { a: { exitCode: 5, failures: [] } }, stopped: ['a'] });
    expect(written.a).toBe('broke\n');
    expect(ran.slice(runs).map(({ program }) => program)).toEqual(['/bin/junk', '/bin/gone']);
  });

  it("takes Write's files by the ID of the graph's Write node, for a node inside a group too", async () => {
    const { fake, ran } = machine({ '/bin/a': ok });
    const settings = toolSettings('/bin/a', { inputs: [{ node: WRITE_NODE }] });
    const node = { type: 'post' as const, bypassed: false, settings };
    await runChain(inGroup({ a: node }), SAVED, fake);
    expect(ran.map(({ args }) => args)).toEqual([['/out/p.md']]);
  });

  it('reads the output folder only for a node with files set by hand', async () => {
    const { fake, listed } = machine({ '/bin/a': ok, '/bin/b': ok, '/bin/c': ok });
    const graph = graphOf(
      {
        a: toolSettings('/bin/a', { inputs: [{ node: 'write' }] }),
        b: toolSettings('/bin/b', { inputs: [{ files: ['*.md'] }] }),
        c: toolSettings('/bin/c', { output: { files: ['*.html'] } }),
      },
      [
        ['write', 'a'],
        ['a', 'b'],
        ['b', 'c'],
      ],
    );
    await runChain(graph, SAVED, fake);
    expect(listed).toEqual([OUT, OUT]);
  });

  it("says which folders it couldn't read, and runs on", async () => {
    const skipped = 'The files of /out/private are left out: No.';
    const { fake, ran, written } = machine({ '/bin/a': ok }, { 'p.md': '#' }, [skipped]);
    const graph = graphOf({ a: toolSettings('/bin/a', { inputs: [{ files: ['*.md'] }] }) }, [
      ['write', 'a'],
    ]);
    const chain = await runChain(graph, SAVED, fake);
    expect(ran.map(({ args }) => args)).toEqual([['/out/p.md']]);
    expect(chain.nodes.a).toMatchObject({ exitCode: 0 });
    expect(written.a).toBe(`${skipped}\ndone\n`);
  });

  it('names the saved file of each run that takes one, in a compile saved as a folder', async () => {
    const { fake, ran } = machine({ '/bin/a': ok });
    const graph = graphOf(
      {
        a: toolSettings('/bin/a', {
          inputs: [{ node: 'write' }],
          arguments: ['-o', '<$outputname>.html'],
        }),
      },
      [['write', 'a']],
    );
    await runChain(graph, IN_FOLDER, fake);
    expect(ran.map(({ args }) => args)).toEqual([
      ['-o', '/out/a.html', '/out/a.md'],
      ['-o', '/out/docs/b.html', '/out/docs/b.md'],
    ]);
  });

  it('runs a node whose runs take no one saved file once for each saved file', async () => {
    const { fake, ran } = machine({ '/bin/all': ok, '/bin/none': ok });
    const graph = graphOf(
      {
        all: toolSettings('/bin/all', {
          inputs: [{ node: 'write' }],
          runFor: 'all-files',
          arguments: ['-o', '<$outputname>.pdf'],
        }),
        none: toolSettings('/bin/none', { arguments: ['<$outputname>'] }),
      },
      [
        ['write', 'all'],
        ['all', 'none'],
      ],
    );
    await runChain(graph, IN_FOLDER, fake);
    expect(ran.map(({ program, args }) => [program, ...args])).toEqual([
      ['/bin/all', '-o', '/out/a.pdf', '/out/a.md', '/out/docs/b.md'],
      ['/bin/all', '-o', '/out/docs/b.pdf', '/out/a.md', '/out/docs/b.md'],
      ['/bin/none', '/out/a'],
      ['/bin/none', '/out/docs/b'],
    ]);
  });

  it('runs no node after a person stops the chain, and stops at the node the Stop ended', async () => {
    let stop = new AbortController();
    const { fake, ran, written, started } = machine({
      '/bin/a': endless,
      '/bin/b': ok,
      '/bin/c': ok,
    });
    const plain = graphOf({ a: toolSettings('/bin/a'), b: toolSettings('/bin/b') }, [
      ['write', 'a'],
      ['a', 'b'],
    ]);
    let starting = started();
    const running = runChain(plain, SAVED, fake, stop.signal);
    await starting;
    stop.abort();
    expect(await running).toMatchObject({
      nodes: {
        a: {
          exitCode: EXIT.failed,
          endedBy: 'stopped',
          failures: [{ args: [], exitCode: EXIT.failed }],
        },
      },
      stopped: ['a'],
    });
    expect(written.a).toBe(`partway\n${STOPPED}`);
    const branched = graphOf({ a: toolSettings('/bin/a'), c: toolSettings('/bin/c') }, [
      ['write', 'a'],
      ['a', 'c', 'failure'],
    ]);
    stop = new AbortController();
    starting = started();
    const again = runChain(branched, SAVED, fake, stop.signal);
    await starting;
    stop.abort();
    const chain = await again;
    expect(Object.keys(chain.nodes)).toEqual(['a']);
    expect(chain.stopped).toEqual(['a']);
    expect(ran.map(({ program }) => program)).toEqual(['/bin/a', '/bin/a']);
  });

  it('lists no node as stopped whose run had succeeded when the person stopped the chain', async () => {
    const stop = new AbortController();
    const { fake, ran } = machine({
      '/bin/a': () => {
        stop.abort();
        return { exitCode: EXIT.done };
      },
      '/bin/b': ok,
    });
    const graph = graphOf({ a: toolSettings('/bin/a'), b: toolSettings('/bin/b') }, [
      ['write', 'a'],
      ['a', 'b'],
    ]);
    const chain = await runChain(graph, SAVED, fake, stop.signal);
    expect(chain.stopped).toEqual([]);
    expect(ran.map(({ program }) => program)).toEqual(['/bin/a']);
  });

  it('runs no tool on a Stop that came before the chain started, and says so on the first node', async () => {
    const stop = new AbortController();
    stop.abort();
    const { fake, written } = machine({
      '/bin/a': (_args, signal) => ({ exitCode: EXIT.failed, endedBy: signal.reason }),
    });
    const chain = await runChain(
      graphOf({ a: toolSettings('/bin/a') }, [['write', 'a']]),
      SAVED,
      fake,
      stop.signal,
    );
    expect(chain.nodes.a).toMatchObject({ endedBy: 'stopped' });
    expect(chain.stopped).toEqual(['a']);
    expect(written.a).toBe(STOPPED);
  });

  it('runs the tool for no file after the one whose run the person stopped', async () => {
    const stop = new AbortController();
    const { fake, ran } = machine({
      '/bin/a': () => {
        stop.abort();
        return { exitCode: EXIT.failed, endedBy: 'stopped' };
      },
    });
    const graph = graphOf({ a: toolSettings('/bin/a', { inputs: [{ node: 'write' }] }) }, [
      ['write', 'a'],
    ]);
    const chain = await runChain(graph, IN_FOLDER, fake, stop.signal);
    expect(ran).toHaveLength(1);
    expect(chain.nodes.a?.failures).toHaveLength(1);
  });

  it('ends a node at its time limit, which covers every run of its tool, and runs on from its failure', async () => {
    vi.useFakeTimers();
    const MINUTES = 3;
    const { fake, ran, written } = machine({
      '/bin/a': (args, stop) =>
        args[0] === '/out/a.md'
          ? new Promise((resolve) =>
              setTimeout(() => resolve({ exitCode: 0, out: 'first\n' }), (MINUTES - 1) * MINUTE_MS),
            )
          : endless(args, stop),
      '/bin/b': ok,
    });
    const graph = graphOf(
      {
        a: toolSettings('/bin/a', { inputs: [{ node: 'write' }], timeLimit: MINUTES }),
        b: toolSettings('/bin/b'),
      },
      [
        ['write', 'a'],
        ['a', 'b', 'failure'],
      ],
    );
    const running = runChain(graph, IN_FOLDER, fake);
    await vi.advanceTimersByTimeAsync((MINUTES - 1) * MINUTE_MS);
    expect(ran).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    const chain = await running;
    expect(chain.nodes.a).toMatchObject({ exitCode: EXIT.failed, endedBy: 'timedOut' });
    expect(written.a).toBe(`first\npartway\n${TOOL_WORDS.timedOut({ minutes: MINUTES })}\n`);
    expect(ran.map(({ program }) => program)).toEqual(['/bin/a', '/bin/a', '/bin/b', '/bin/b']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("says why it couldn't write a node's output file, and runs on", async () => {
    const { fake } = machine({ '/bin/a': ok, '/bin/b': ok }, { 'p.md': '#' }, [], ['a']);
    const graph = graphOf({ a: toolSettings('/bin/a'), b: toolSettings('/bin/b') }, [
      ['write', 'a'],
      ['a', 'b'],
    ]);
    const chain = await runChain(graph, SAVED, fake);
    expect(chain.nodes.a).toMatchObject({ exitCode: 0, unwritten: 'a has no room.' });
    expect(chain.nodes.b).not.toHaveProperty('unwritten');
  });
});

describe('a Make Project node in the run after Write', () => {
  const COPY = '/made/Copy.scriv';
  const FILE = `${COPY}/a.scrivx`;

  it("makes the project from Write's files, says what it made, and gives the next node its files", async () => {
    const { fake, ran, written, made } = machine(
      { '/bin/after': () => ({ exitCode: 0 }) },
      undefined,
      [],
      [],
      madeProject(0),
    );
    const after = post('/bin/after', { inputs: [{ node: 'copy' }] });
    const graph = withPosts(
      { copy: makeProject({ project: COPY }), after },
      wiresOf('copy', 'after'),
    );
    const { nodes, stopped } = await runChain(graph, SAVED, fake);
    expect(made).toEqual({ [COPY]: ['/out/p.md'] });
    expect(written.copy).toBe('One.\nTwo.\n');
    expect(nodes.copy).toEqual({
      exitCode: 0,
      failures: [],
      artifact: stepOutput({ written: [FILE], removed: [], warnings: [] }),
    });
    expect(ran.map(({ program }) => program)).toEqual(['/bin/after']);
    expect(ran[0]!.args).toEqual([FILE]);
    expect(stopped).toEqual([]);
  });

  it("takes a post node's files", async () => {
    const { fake, made } = machine(
      { '/bin/fix': () => ({ exitCode: 0, makes: [['fixed.md', '#']] }) },
      undefined,
      [],
      [],
      madeProject(0),
    );
    const graph = withPosts(
      {
        fix: post('/bin/fix', { output: { files: ['fixed.md'] } }),
        copy: makeProject({ project: COPY, inputs: [{ node: 'fix' }] }),
      },
      wiresOf('fix', 'copy'),
    );
    await runChain(graph, SAVED, fake);
    expect(made).toEqual({ [COPY]: ['/out/fixed.md'] });
  });

  it('fails with the reason where something stops it, and stops the chain unless the node goes on', async () => {
    const after = post('/bin/after');
    const graph = (more: object) =>
      withPosts({ copy: makeProject({ project: COPY, ...more }), after }, wiresOf('copy', 'after'));
    const tools = { '/bin/after': () => ({ exitCode: 0 }) };
    const stops = machine(tools);
    const { nodes, stopped } = await runChain(graph({}), SAVED, stops.fake);
    expect(nodes.copy).toEqual({ exitCode: EXIT.failed, failures: [], artifact: undefined });
    expect(stops.written.copy).toBe(`${COPY} is there already.\n`);
    expect(stops.ran).toEqual([]);
    expect(stopped).toEqual(['copy']);
    const goesOn = machine(tools);
    await runChain(graph({ stopOnFailure: false }), SAVED, goesOn.fake);
    expect(goesOn.ran).toHaveLength(1);
  });

  it('makes no project after a Stop, and says so', async () => {
    const { fake, made } = machine({});
    const graph = withPosts({ copy: makeProject({ project: COPY }) });
    const { nodes, stopped } = await runChain(graph, SAVED, fake, AbortSignal.abort());
    expect(made).toEqual({});
    expect(nodes.copy).toMatchObject({ exitCode: EXIT.failed, endedBy: 'stopped' });
    expect(stopped).toEqual(['copy']);
  });

  it('is passed on without a run where the caller makes no projects', async () => {
    const { fake, ran, made } = machine({ '/bin/after': ok });
    const { makeProject: _, ...tools } = fake;
    const graph = withPosts(
      { copy: makeProject({ project: COPY }), after: post('/bin/after') },
      wiresOf('copy', 'after'),
    );
    const { nodes, stopped } = await runChain(graph, SAVED, tools);
    expect([Object.keys(nodes), stopped, made]).toEqual([['after'], [], {}]);
    expect(ran).toHaveLength(1);
  });
});

describe('the run of the pre-process nodes before the compile', () => {
  const NOT_SAVED = { savedAs: OUT, outputFolder: OUT, project: '/copy/p.scriv', toFolder: true };
  const going = new AbortController().signal;

  it("runs each node once, on the files of the node before it, with the project's path", async () => {
    const { fake, ran } = machine({
      '/bin/a': () => ({ exitCode: 0, makes: [['n.md', '']] }),
      '/bin/b': ok,
    });
    const graph = withPres({
      a: pre('/bin/a', { arguments: ['<$projectpath>'], output: { files: ['n.md'] } }),
      b: pre('/bin/b', { inputs: [{ node: 'a' }] }),
    });
    const { nodes, stopped } = await runPreNodes(graph, NOT_SAVED, fake, going);
    expect(ran.map(({ args }) => args)).toEqual([['/copy/p.scriv'], ['/out/n.md']]);
    expect([Object.keys(nodes), stopped]).toEqual([['a', 'b'], []]);
  });

  it('stops at a failure that no wire leads on from', async () => {
    const { fake } = machine({ '/bin/a': failing(2), '/bin/b': ok });
    const graph = withPres({ a: pre('/bin/a'), b: pre('/bin/b') });
    const { nodes, stopped } = await runPreNodes(graph, NOT_SAVED, fake, going);
    expect([Object.keys(nodes), stopped]).toEqual([['a'], ['a']]);
  });
});
