import * as fs from 'node:fs';
import { hostname } from 'node:os';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import { readModel, stepOutput } from 'scriv-tools';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ran } from '../../test/cli-streams.ts';
import type { Ran } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { chain, post, pre } from '../../test/graphs.ts';
import { onCopies } from '../../test/on-copies.ts';
import { noTools, tools } from '../../test/tool-process.ts';
import type { Tool, ToolProcess } from '../../test/tool-process.ts';
import { scriptNode } from '../graph/change-graph.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { scrivenerGraph, WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { committedReader } from './committed-file.ts';
import { argumentsAsRead } from '../graph/post-arguments.ts';
import { COPY_LIMIT, COPY_LIMIT_MB } from './output-files.ts';
import { unnamedLines } from './unnamed-files.ts';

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

/** Reads a file of the disk in memory as git last committed it. */
const committedFile = committedReader(disk);

const FORMAT = '/bin/format';
const CONFIG = '.prettierrc';

/** A config that has the formatter put "2" for "world". */
const TWO = JSON.stringify({ world: '2' });

/** The text of a config, with those that it extends, each from its own folder. */
function configAt(file: string): Record<string, string> {
  const { extends: base, ...own } = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    ...(base === undefined ? {} : configAt(path.resolve(path.dirname(file), base))),
    ...own,
  };
}

/** The path of the config that a formatter is given, by its option or its environment. */
function givenConfig(args: readonly string[], { env }: ToolProcess): string {
  const option = args.find((arg) => arg.startsWith('--config='));
  return option?.slice('--config='.length) ?? env.CONFIG ?? args[args.indexOf('--config') + 1]!;
}

/** Each config that the formatter read, by its full path. */
let read: string[] = [];

/**
 * A formatter that reads its config, as prettier does, puts each value for its word in each Markdown
 * file that it is given, and then writes over its config. With no config there, it fails.
 */
const formats: Tool = (args, _input, tool) => {
  const config = path.resolve(tool.cwd, givenConfig(args, tool));
  if (!fs.existsSync(config)) {
    return { err: `No config at ${config}\n`, exit: 2 };
  }
  read.push(config);
  let words: Record<string, string>;
  try {
    words = configAt(config);
  } catch {
    return { err: 'The config can not be read.\n', exit: 2 };
  }
  for (const arg of args.filter((each) => /^[^-].*\.md$/.test(each))) {
    const file = path.resolve(tool.cwd, arg);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(
      file,
      Object.entries(words).reduce((now, [word, put]) => now.replace(word, put), text),
    );
  }
  fs.writeFileSync(config, 'changed');
  return {};
};

beforeEach(() => {
  read = [];
  tools.held = { [FORMAT]: formats };
});

afterEach(() => {
  noTools();
  vi.restoreAllMocks();
});

/** The path of each file under a folder, but for git's own. */
const filesUnder = (top: string) =>
  fs
    .readdirSync(top, { recursive: true, encoding: 'utf8' })
    .filter((file) => !file.startsWith('.git/') && fs.lstatSync(path.join(top, file)).isFile());

/** The content of each file under a folder. */
const snapshot = (top: string) =>
  Object.fromEntries(
    filesUnder(top).map((file) => [file, fs.readFileSync(path.join(top, file), 'latin1')]),
  );

type Settings = Partial<NodeSettings<'post'>>;

/** Where a test's project is. */
interface Place {
  /** The top of the repository. */
  top: string;
  /** The folder that the project compiles to. */
  docs: string;
}

/** A project in a repository, as a test sets it up. */
interface Given {
  /** The settings of the formatter after Write. */
  settings?: (place: Place) => Settings;
  /** Changes the graph besides. */
  change?: (graph: CompileGraph, place: Place) => CompileGraph;
  /** The files of the repository, by their paths in it. */
  files?: Record<string, string | Uint8Array>;
  /** The links of the repository, by where each leads. */
  links?: Record<string, string>;
  /** The folder that the project compiles to, in the repository. Its top, where it is none. */
  to?: string;
  /** The name of the `.grimspec`. */
  name?: string;
}

/** A project that compiles into a folder of its repository, all committed. */
async function repository({
  settings = () => ({ arguments: ['--config', CONFIG] }),
  change = (graph) => graph,
  files = { [CONFIG]: TWO },
  links = {},
  to = '',
  name: folder = 'Book.grimspec',
}: Given = {}) {
  const top = newFolder();
  const docs = path.join(top, to);
  await initRepo(top);
  const grimspec = path.join(top, folder);
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  writeFiles(Object.entries(files).map(([name, text]) => [path.join(top, name), text]));
  for (const [name, leads] of Object.entries(links)) {
    fs.symlinkSync(leads, path.join(top, name));
  }
  const graph = await scrivenerGraph(await readModel(scriv));
  const nodes = {
    a: post(FORMAT, { inputs: [{ node: WRITE_NODE }], ...settings({ top, docs }) }),
  };
  Object.assign(graph.nodes['after-compile'], { nodes, wires: {} });
  fs.writeFileSync(
    path.join(grimspec, COMPILE_GRAPH_FILE),
    writeGraph(change(graph, { top, docs })),
  );
  await stage(top, ...filesUnder(top));
  await commitFiles(top, {}, 'The project');
  const line = ['project', 'compile', grimspec, '-o', docs, '--allow-tools'];
  const page = path.join(docs, 'intro.md');
  return {
    top,
    docs,
    grimspec,
    scriv,
    page,
    line,
    uncompile: ['project', 'uncompile', grimspec, '-o', docs, '--allow-tools'],
    /** Compiles on copies, and compares nothing. */
    onCopies: () => onCopies({ scriv, grimspec, docs }, false),
    /** Compiles on copies, and compares the files with those on the disk. */
    checked: () => onCopies({ scriv, grimspec, docs }, true),
  };
}

/** A config that extends another. */
const configOn = (base: string) => JSON.stringify({ extends: base });

/** Compiles the project itself, puts back each file that its tools changed, and commits the page. */
async function compiled(
  { top, page, line }: Awaited<ReturnType<typeof repository>>,
  word = '2',
): Promise<void> {
  const before = snapshot(top);
  expect(await ran(...line)).toMatchObject({ exit: EXIT.done });
  expect(fs.readFileSync(page, 'utf8')).toContain(word);
  const after = snapshot(top);
  writeFiles(
    Object.entries(before)
      .filter(([file, text]) => after[file] !== text)
      .map(([file, text]) => [path.join(top, file), Buffer.from(text, 'latin1')]),
  );
  await stage(top, path.relative(top, page));
  await commitFiles(top, {}, 'The page');
}

/** The tool of a pre-process node. */
const FIRST = '/bin/first';

/** Puts a pre-process node with these arguments in a graph. */
const withFirst = (args: string[]) => (graph: CompileGraph) => {
  graph.nodes['before-compile'].nodes = { first: pre(FIRST, { arguments: args }) };
  graph.nodes['before-compile'].wires = chain('first', 'before-compile');
  return graph;
};

/** Does a run that must change no file, and gives what it said. */
async function unchanged(
  given: Awaited<ReturnType<typeof repository>>,
  run: () => Promise<Ran> = given.checked,
) {
  const before = snapshot(given.top);
  const told = await run();
  expect(snapshot(given.top)).toEqual(before);
  return told;
}

/** What one run of the tool got: its arguments, its folder, and its environment. */
interface Call {
  args: string[];
  cwd: string;
  env: ToolProcess['env'];
}

/** Puts a tool in place of the formatter that keeps each call, and does what a test says. */
function keepCalls(work: (call: Call) => ReturnType<Tool> = () => ({}), tool = FORMAT): Call[] {
  const calls: Call[] = [];
  tools.held[tool] = (args, _input, { cwd, env }) => {
    const call = { args, cwd, env };
    calls.push(call);
    return work(call);
  };
  return calls;
}

/** What a tool does that changes a file. */
const writesOver =
  (file: string, how: (at: string) => void = (at) => fs.writeFileSync(at, 'changed')) =>
  () => {
    how(file);
    return {};
  };

/** Leaves the folder of a run with a mark, as a kill does. */
function left(grimspec: string, name: string, mark: object): string {
  const folder = path.join(grimspec, 'uncompile', name);
  writeFiles([[path.join(folder, 'grimspec-run.json'), JSON.stringify(mark)]]);
  return folder;
}

/** Has calls of the disk go to another path, or fail, as a test says. */
function answer(
  calls: readonly ('stat' | 'lstat' | 'realpath' | 'readFile')[],
  goesTo: (at: string) => string,
): void {
  for (const call of calls) {
    const own = Reflect.get(disk, call);
    vi.spyOn(disk, call).mockImplementation(async (at: string, ...rest: unknown[]) =>
      Reflect.apply(own, disk, [goesTo(at), ...rest]),
    );
  }
}

const run = /\/uncompile\/[^/]+\/output/;

describe('a node that names a file of the output folder', () => {
  it('uncompiles and compiles on copies a project that compiles into the root of its repository', async () => {
    const given = await repository({
      settings: ({ top }) => ({ folder: top, arguments: ['--config', './.prettierrc'] }),
    });
    const { top, page, uncompile } = given;
    await compiled(given);
    for (const each of [given.checked, () => ran(...uncompile)]) {
      read = [];
      const { stderr, exit } = await unchanged(given, each);
      expect(stderr).toContain(`"a" runs on copies of these files: ${path.join(top, CONFIG)}.`);
      expect(exit).toBe(EXIT.done);
      expect(read).toEqual([expect.stringMatching(/\/uncompile\/[^/]+\/output\/\.prettierrc$/)]);
    }
    fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('Hello', 'Goodbye'));
    expect((await ran(...uncompile)).exit).toBe(EXIT.done);
    await stage(top, 'intro.md');
    expect((await given.checked()).exit).toBe(EXIT.done);
  });

  const SPACED = 'My Book.grimspec';

  it.each<[string, Given]>([
    ['a relative path', {}],
    [
      'a full path',
      { settings: ({ top }) => ({ arguments: ['--config', path.join(top, CONFIG)] }) },
    ],
    [
      'a full path, where the run has a space in its own path',
      {
        name: SPACED,
        settings: ({ top }) => ({ arguments: [`--config=${path.join(top, CONFIG)}`] }),
      },
    ],
    ['the value of an option', { settings: () => ({ arguments: ['--config=.prettierrc'] }) }],
    [
      'a placeholder',
      { settings: () => ({ arguments: ['--config', '<$outputfolder>/.prettierrc'] }) },
    ],
    ['an environment value', { settings: () => ({ environment: { CONFIG: '.prettierrc' } }) }],
    [
      'a full path in an environment value, where the run has a space in its own path',
      {
        name: SPACED,
        settings: ({ top }) => ({ environment: { CONFIG: path.join(top, CONFIG) } }),
      },
    ],
    [
      'a relative path from a folder in the output',
      {
        files: { [CONFIG]: TWO, 'sub/a.txt': '' },
        settings: ({ top }) => ({
          folder: path.join(top, 'sub'),
          arguments: ['--config', '../.prettierrc'],
        }),
      },
    ],
  ])('gives the tool the same config as a real compile, by %s', async (_, how) => {
    const given = await repository(how);
    await compiled(given);
    const { stderr, exit } = await unchanged(given);
    expect(stderr).toContain(path.join(given.top, CONFIG));
    expect(exit).toBe(EXIT.done);
  });

  it('keeps each relative name and plain word as the node writes it', async () => {
    const args = [
      '--title',
      'README',
      '--write images please',
      './.prettierrc',
      'see README',
      '',
      '.',
    ];
    const given = await repository({
      files: { README: 'a', [CONFIG]: TWO, 'images/a.png': 'a' },
      settings: () => ({ arguments: args, environment: { NAME: 'README', TEXT: 'a README.' } }),
    });
    const calls = keepCalls();
    expect((await unchanged(given, given.onCopies)).exit).toBe(EXIT.done);
    expect(calls.map((call) => call.args.slice(0, args.length))).toEqual([args]);
    expect(calls[0]!.env).toMatchObject({ NAME: 'README', TEXT: 'a README.' });
  });

  it('keeps a plain word where the node runs in a folder around the output that has such a file', async () => {
    const args = ['--title', 'README', '--config=.prettierrc'];
    const given = await repository({
      to: 'docs',
      files: { README: 'a', [CONFIG]: TWO },
      settings: ({ top }) => ({ folder: top, arguments: args, environment: { NAME: 'README' } }),
    });
    const calls = keepCalls();
    expect((await unchanged(given, given.onCopies)).exit).toBe(EXIT.done);
    expect(calls.map((call) => call.args.slice(0, args.length))).toEqual([args]);
    expect(calls[0]).toMatchObject({ cwd: given.top, env: { NAME: 'README' } });
  });

  it('leads each full path of a longer argument to its copy', async () => {
    const given = await repository({
      files: { [CONFIG]: TWO, 'my conf/b.json': 'b' },
      settings: ({ top }) => ({
        arguments: [
          `--rules={"a": "${path.join(top, CONFIG)}", "b": "${top}/my conf/b.json"}`,
          `see '${top}/my conf/b.json'`,
        ],
      }),
    });
    const held: string[] = [];
    keepCalls(({ args: [rules, see] }) => {
      expect(see).toMatch(run);
      const { a, b } = JSON.parse(rules!.slice('--rules='.length));
      held.push(...[a, b].map((file) => fs.readFileSync(file, 'utf8')));
      return {};
    });
    expect((await unchanged(given, given.onCopies)).exit).toBe(EXIT.done);
    expect(held).toEqual([TWO, 'b']);
  });

  it.each<[string, Given]>([
    ['the output folder', { settings: ({ docs }) => ({ arguments: ['--write', docs] }) }],
    ['a folder in it', { settings: ({ docs }) => ({ arguments: [path.join(docs, 'sub')] }) }],
    [
      'a new file in it',
      { settings: ({ docs }) => ({ arguments: ['-o', path.join(docs, 'new.pdf')] }) },
    ],
    ['the output folder to run in, and no file', { settings: ({ docs }) => ({ folder: docs }) }],
    [
      'a file of it, from a folder around it',
      { settings: ({ top }) => ({ folder: top, arguments: ['docs/sub/a.txt'] }) },
    ],
    [
      'the project, by its full path',
      {
        settings: ({ top }) => ({
          arguments: [path.join(top, 'Book.grimspec/Book.scriv/Fixture.scrivx')],
        }),
      },
    ],
  ])('still stops on a node that names %s', async (_, how) => {
    const given = await repository({ to: 'docs', files: { 'docs/sub/a.txt': '' }, ...how });
    const { exit, stderr } = await unchanged(given);
    expect(stderr).toContain(`"a" leads to ${given.top}`);
    expect(exit).toBe(EXIT.failed);
    expect(tools.ran).toEqual([]);
  });

  it('gives a file to write a place, and nothing of what the real one holds', async () => {
    const given = await repository({
      files: { 'out/book.pdf': 'x'.repeat(COPY_LIMIT + 1), 'log.txt': 'old' },
      settings: ({ top }) => ({
        arguments: ['-o', path.join(top, 'out/book.pdf'), '--out=log.txt'],
      }),
    });
    const there: boolean[] = [];
    keepCalls(({ args: [, book], cwd }) => {
      there.push(fs.existsSync(book!), fs.existsSync(path.join(cwd, 'log.txt')));
      fs.writeFileSync(book!, 'new');
      return {};
    });
    const { exit, stderr } = await unchanged(given, given.onCopies);
    expect({ exit, there }).toEqual({ exit: EXIT.done, there: [false, false] });
    expect(stderr).not.toContain('runs on copies');
  });

  it('gives a tool the inputs that the node names, and a page as the compile writes it', async () => {
    const given = await repository({
      files: { 'intro.md': 'old [a](./other.md)', 'style.css': 'c' },
      settings: () => ({ inputs: [{ files: ['intro.md', 'style.css', '*.none'] }] }),
    });
    const held: string[] = [];
    keepCalls(({ args: [file] }) => {
      held.push(fs.readFileSync(file!, 'utf8'));
      return {};
    });
    const { stderr } = await unchanged(given, given.onCopies);
    expect(stderr).toContain(
      `"a" runs on copies of these files: ${path.join(given.top, 'style.css')}.`,
    );
    expect(held).toEqual([expect.stringContaining('Hello'), 'c']);
  });

  it('shares a copy with a node before the compile, as that node left it', async () => {
    const given = await repository({ change: withFirst([CONFIG]) });
    keepCalls(({ args: [config], cwd }) => {
      fs.writeFileSync(path.resolve(cwd, config!), JSON.stringify({ world: '4' }));
      return {};
    }, FIRST);
    await compiled(given, '4');
    expect((await unchanged(given)).exit).toBe(EXIT.done);
  });

  it('writes a page over the copy that a node before the compile got', async () => {
    const given = await repository({
      settings: () => ({ arguments: ['--page', 'intro.md'] }),
      change: withFirst(['intro.md']),
    });
    const held: string[] = [];
    const reads = ({ cwd }: Call) => {
      held.push(fs.readFileSync(path.join(cwd, 'intro.md'), 'utf8'));
      return {};
    };
    fs.writeFileSync(given.page, 'old');
    keepCalls(reads, FIRST);
    keepCalls(reads);
    await unchanged(given, given.onCopies);
    expect(held).toEqual(['old', expect.stringContaining('Hello')]);
  });

  it("gives a script in a step's place the copy", async () => {
    const given = await repository({
      settings: () => ({}),
      change: (graph) =>
        scriptNode(graph, WRITE_NODE, {
          tool: '/bin/write',
          arguments: [CONFIG],
          environment: {},
          shell: false,
        }),
    });
    keepCalls();
    const held: string[] = [];
    tools.held['/bin/write'] = ([config], _input, { cwd }) => {
      held.push(fs.readFileSync(path.join(cwd, config!), 'utf8'));
      fs.writeFileSync(path.join(cwd, 'intro.md'), 'Hello world\n');
      return { out: JSON.stringify(stepOutput({ written: [path.join(cwd, 'intro.md')] })) };
    };
    expect((await unchanged(given, given.onCopies)).exit).toBe(EXIT.done);
    expect(held).toEqual([TWO]);
  });

  it('keeps the mode of the file', async () => {
    const given = await repository({
      files: { [CONFIG]: TWO, 'fix.sh': 'a' },
      settings: () => ({ arguments: [CONFIG, './fix.sh'] }),
    });
    fs.chmodSync(path.join(given.top, CONFIG), 0o600);
    fs.chmodSync(path.join(given.top, 'fix.sh'), 0o700);
    const modes: number[] = [];
    keepCalls(({ args, cwd }) => {
      modes.push(...args.slice(0, 2).map((file) => fs.statSync(path.join(cwd, file)).mode & 0o777));
      return {};
    });
    await unchanged(given, given.onCopies);
    expect(modes).toEqual([0o600, 0o700]);
  });

  it.each([
    ['that no tool wrote is no file of the compile', false, 'a new file'],
    ['that a tool wrote again is one', true, ''],
  ])('takes in nothing new for an uncompile: a Markdown copy %s', async (_, writes, said) => {
    const given = await repository({
      files: { 'NOTES.md': '# Notes' },
      settings: () => ({ arguments: ['--notes', 'NOTES.md'] }),
    });
    keepCalls(({ cwd }) => {
      if (writes) {
        fs.rmSync(path.join(cwd, 'NOTES.md'));
        fs.writeFileSync(path.join(cwd, 'NOTES.md'), '# Notes');
      }
      return {};
    });
    await compiled(given, 'world');
    const { stdout } = await ran(...given.uncompile);
    expect(stdout.includes('NOTES.md: a new file')).toBe(said !== '');
  });
});

describe('the files that a copied file names', () => {
  const NAMING: Settings = { arguments: ['--config', CONFIG] };

  it('come with it from its own folder, by names that start with a dot and a slash', async () => {
    const given = await repository({
      files: {
        [CONFIG]: configOn('./conf/a.json'),
        'conf/a.json': configOn('../b.json'),
        'b.json': JSON.stringify({ world: '2', see: './.prettierrc' }),
      },
    });
    await compiled(given);
    const { exit, stderr } = await unchanged(given);
    expect(exit).toBe(EXIT.done);
    const files = [CONFIG, 'conf/a.json', 'b.json'].map((file) => path.join(given.top, file));
    expect(stderr).toContain(`"a" runs on copies of these files: ${files.join(', ')}.`);
  });

  it.each<[string, Record<string, string | Uint8Array>, string]>([
    ['a bare name', { [CONFIG]: '{"a": ".env", "b": "conf/b.json"}' }, CONFIG],
    [
      'a comment',
      {
        [CONFIG]: '# see ./.env\n// ./.env\na: 1 # ./.env\n/* ./.env\n ./.env */\n<!-- ./.env -->',
      },
      CONFIG,
    ],
    ['a list of the files to leave out', { '.fmtignore': './.env\n.env' }, '.fmtignore'],
    [
      'a file that is no text',
      { 'ref.docx': Uint8Array.from([80, 75, 0, ...Buffer.from(' ./.env ')]) },
      'ref.docx',
    ],
  ])('do not come by %s', async (_, files, named) => {
    const given = await repository({
      files: { '.env': 'KEY=secret', 'conf/b.json': '', ...files },
      settings: () => ({ arguments: [named] }),
    });
    const calls = keepCalls(({ cwd }) => {
      expect(fs.readdirSync(cwd).toSorted()).toEqual([named, 'intro.md'].toSorted());
      return {};
    });
    const { exit, stderr } = await unchanged(given, given.onCopies);
    expect(exit).toBe(EXIT.done);
    expect(calls).toHaveLength(1);
    expect(stderr).toContain(`"a" runs on copies of these files: ${path.join(given.top, named)}.`);
    expect(stderr).not.toContain("can't read the text");
  });

  it('are named by the error of a tool that fails, where they lead to no file', async () => {
    const given = await repository({
      files: { [CONFIG]: "{'a': './base', 'b': './conf'}", 'base.json': '', 'conf/a.json': '' },
      settings: () => NAMING,
    });
    keepCalls(() => ({ err: 'No base.\n', exit: 1 }));
    const { exit, stderr } = await unchanged(given);
    const config = path.join(given.top, CONFIG);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(
      `Nothing changed, because the tool of "a", ${FORMAT}, failed. It ran on copies of these files: ${config}. A real compile runs it on the files themselves. ${config} names ./base, which is no file that the command copies. ${config} names ./conf, which is no file that the command copies. It printed:\nNo base.`,
    );
  });

  it('are named where they are outside the output folder', async () => {
    const given = await repository({
      to: 'docs',
      files: { 'docs/a.json': '{"a": "../base.json"}', 'base.json': '' },
      settings: () => ({ arguments: ['a.json'] }),
    });
    keepCalls();
    const { stderr } = await unchanged(given, given.onCopies);
    expect(stderr).toContain(
      `${path.join(given.docs, 'a.json')} names ../base.json, which is ${path.join(given.top, 'base.json')} in a real compile. The tool does not find it here.`,
    );
  });

  it.each([
    ['UTF-16', Uint8Array.from([255, 254, 46, 0, 47, 0])],
    ['Latin-1', Uint8Array.from([...Buffer.from('./caf'), 233])],
  ])('stay out where the file is in %s, and the command says so', async (_, bytes) => {
    const given = await repository({ files: { [CONFIG]: bytes }, settings: () => NAMING });
    keepCalls();
    const { stderr } = await unchanged(given, given.onCopies);
    const config = path.join(given.top, CONFIG);
    expect(stderr).toContain(
      `The command can't read the text of ${config}, which is not UTF-8. So it copies no file that ${config} names.`,
    );
  });
});

describe('what a run does not copy', () => {
  const big = 'x'.repeat(COPY_LIMIT + 1);

  it('stops on files over the limit where the node needs them', async () => {
    const given = await repository({
      files: { 'big.bib': big },
      settings: ({ top }) => ({ arguments: ['--bibliography', path.join(top, 'big.bib')] }),
    });
    const { exit, stderr } = await unchanged(given);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(
      `"a" needs a copy of ${path.join(given.top, 'big.bib')}, which holds 10.1 MB. The copies of one node hold at most ${COPY_LIMIT_MB} MB.`,
    );
    expect(tools.ran).toEqual([]);
  });

  it('runs a node without a file over the limit that it names by a relative path', async () => {
    const half = 'x'.repeat(COPY_LIMIT / 2 + 1);
    const given = await repository({
      files: { 'a.txt': half, 'b.txt': half, 'c.txt': big, 'd.txt': './e.txt', 'e.txt': 'e' },
      settings: () => ({ arguments: ['a.txt', 'b.txt', 'c.txt', 'd.txt'] }),
    });
    keepCalls();
    const { exit, stderr } = await unchanged(given, given.onCopies);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(
      `"a" runs on copies of these files: ${['a.txt', 'd.txt', 'e.txt'].map((file) => path.join(given.top, file)).join(', ')}.`,
    );
    expect(stderr).toContain(
      `"a" gets no copy of ${path.join(given.top, 'b.txt')}, which holds 5.1 MB.`,
    );
    expect(stderr).toContain(
      `"a" gets no copy of ${path.join(given.top, 'c.txt')}, which holds 10.1 MB.`,
    );
  });

  it('counts no file that an earlier node writes again', async () => {
    const given = await repository({
      files: { 'big.json': big },
      change: withFirst(['--make', '<$outputfolder>/made']),
      settings: ({ top }) => ({ arguments: [path.join(top, 'big.json')] }),
    });
    keepCalls(({ cwd }) => {
      fs.writeFileSync(path.join(cwd, 'big.json'), 'small');
      return {};
    }, FIRST);
    const held: string[] = [];
    keepCalls(({ args: [file] }) => {
      held.push(fs.readFileSync(file!, 'utf8'));
      return {};
    });
    const { exit, stderr } = await unchanged(given, given.onCopies);
    expect(exit).toBe(EXIT.done);
    expect(held).toEqual(['small']);
    expect(stderr).not.toContain('MB');
  });

  it.each<[string, Given]>([
    [
      'a node',
      { files: {}, settings: ({ top }) => ({ arguments: [path.join(top, 'base.json')] }) },
    ],
    [
      'a copied file',
      {
        files: { [CONFIG]: configOn('./base.json') },
        settings: ({ top }) => ({ arguments: ['--config', path.join(top, CONFIG)] }),
      },
    ],
    [
      'a node that runs in the output folder',
      { settings: ({ top }) => ({ folder: top, arguments: ['./base.json', CONFIG] }) },
    ],
  ])('stops on a link that leads out, where %s needs it', async (_, how) => {
    const away = newFolder();
    fs.writeFileSync(path.join(away, 'shared.json'), TWO);
    const given = await repository({
      ...how,
      links: { 'base.json': path.join(away, 'shared.json') },
    });
    const { exit, stderr } = await unchanged(given);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(
      `"a" needs a copy of a file, but ${path.join(given.top, 'base.json')} is a link out of the output folder, to ${path.join(away, 'shared.json')}. Put the file itself in the place of the link.`,
    );
    expect(tools.ran).toEqual([]);
  });

  it('names such a link where the node runs without the file', async () => {
    const given = await repository({
      files: { 'page.md': '![](./images/a.png)' },
      links: { README: path.join(newFolder(), 'README'), images: newFolder() },
      settings: () => ({ arguments: ['--title', 'README', 'page.md'] }),
    });
    keepCalls();
    const { exit, stderr } = await unchanged(given, given.onCopies);
    expect(exit).toBe(EXIT.done);
    for (const link of ['README', 'images']) {
      expect(stderr).toContain(
        `"a" gets no copy of a file, because ${path.join(given.top, link)} is a link out of the output folder`,
      );
    }
  });

  it('copies a file behind a link that stays in the output folder, to where the node names it', async () => {
    const given = await repository({
      files: { 'conf/a.json': TWO },
      links: { [CONFIG]: 'conf/a.json', other: 'conf' },
      settings: ({ top }) => ({ arguments: ['--config', CONFIG, path.join(top, 'other/a.json')] }),
    });
    const { exit, stderr } = await unchanged(given, given.onCopies);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(
      `${path.join(given.top, CONFIG)} (a link to ${path.join(given.top, 'conf/a.json')})`,
    );
    expect(read).toHaveLength(1);
  });

  it('names a folder, and a file that it can not read', async () => {
    const given = await repository({
      files: { 'images/a.png': 'a', 'a.txt': 'a' },
      settings: () => ({ arguments: ['--images=./images', 'a.txt'] }),
    });
    const file = path.join(given.top, 'a.txt');
    answer(['readFile'], (at) => {
      if (at === file) {
        throw new Error('EACCES');
      }
      return at;
    });
    keepCalls();
    const { exit, stderr } = await given.onCopies();
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(`"a" gets no copy of the folder ${path.join(given.top, 'images')}.`);
    expect(stderr).toContain(`"a" gets no copy of ${file}, which the command can't read.`);
  });

  it('names a relative path that leads out of the output folder, or to the project', async () => {
    const given = await repository({
      files: { 'docs/a.txt': '', [CONFIG]: TWO, LICENSE: '' },
      to: 'docs',
      settings: () => ({ arguments: ['--config', '../.prettierrc', '--not', '../none.txt'] }),
    });
    keepCalls();
    expect((await unchanged(given, given.onCopies)).stderr).toContain(
      `"a" names ../.prettierrc, which is ${path.join(given.top, CONFIG)} in a real compile. The tool does not find it here. A full path leads to it.`,
    );
    const scrivx = './Book.grimspec/Book.scriv/Fixture.scrivx';
    const own = await repository({ settings: () => ({ arguments: [scrivx] }) });
    expect((await unchanged(own, own.onCopies)).stderr).toContain(`"a" names ${scrivx}, which is`);
  });
});

describe('a file that a tool looks for by itself', () => {
  const FOUND = {
    '.editorconfig': 'KEY=secret',
    '.gitignore': 'x',
    'a.config.js': '',
    'biome.json': '',
    'dprint.json': '',
    'package.json': '{}',
  };
  const said = (top: string) =>
    `The tools get no copy of these files of ${top}: ${Object.keys(FOUND).join(', ')}. A tool can look for them by itself. To copy one, name it in the node.`;

  it('is named once, with nothing that it holds', async () => {
    const files = {
      ...FOUND,
      '.gitattributes': '',
      '.DS_Store': '',
      '.vale/a': '',
      'plain.json': '',
    };
    const given = await repository({ files: { ...files, [CONFIG]: TWO } });
    const { stderr } = await unchanged(given, given.onCopies);
    expect(stderr.split(said(given.top))).toHaveLength(2);
    expect(stderr).not.toContain('secret');
  });

  it('is named where a tool fails, before the compile and after it', async () => {
    const after = await repository({ files: FOUND, settings: () => ({}) });
    const before = await repository({ files: FOUND, change: withFirst([]) });
    for (const [given, tool] of [
      [after, FORMAT],
      [before, FIRST],
    ] as const) {
      tools.held = { [tool]: () => ({ exit: 1 }) };
      const { exit, stderr } = await unchanged(given);
      expect(exit).toBe(EXIT.failed);
      expect(stderr).toContain(said(given.top));
      expect(stderr).toContain('failed. It printed:');
    }
  });

  it('is no file that a node names in another letter case, on a disk that ignores it', async () => {
    const given = await repository({
      files: { '.toolrc.json': TWO },
      settings: () => ({ arguments: ['--config', './.TOOLRC.json'] }),
    });
    const real = path.join(given.top, '.toolrc.json');
    answer(['stat', 'lstat', 'realpath', 'readFile'], (at) =>
      at.includes('/uncompile/') ? at : at.replace('.TOOLRC', '.toolrc'),
    );
    const { exit, stderr } = await given.onCopies();
    expect(exit).toBe(EXIT.done);
    expect(stderr).not.toContain('a link to');
    expect(stderr).not.toContain('get no copy');
    expect(fs.readFileSync(real, 'utf8')).toBe(TWO);
  });

  it('is named for each folder that holds a compiled file, and for none that is not there', async () => {
    expect(await unnamedLines(disk, path.join(newFolder(), 'new'), [], [])).toEqual([]);
    const top = newFolder();
    writeFiles([
      [path.join(top, 'a/b/.editorconfig'), ''],
      [path.join(top, 'c/.editorconfig'), ''],
    ]);
    const lines = await unnamedLines(disk, top, [path.join(top, 'a/b/page.md')], []);
    expect(lines).toEqual([expect.stringContaining(`of ${path.join(top, 'a/b')}:`)]);
  });
});

describe('a file outside the output folder', () => {
  it('runs in its real place, with what is beside it, and with no word of a copy', async () => {
    const given = await repository({
      to: 'docs',
      files: {
        'build/fix.mjs': "import './lib.mjs'; require('left-pad')",
        'build/lib.mjs': '',
        'build/node_modules/left-pad/index.js': '',
      },
      links: { 'fix.mjs': 'build/fix.mjs' },
      settings: ({ top }) => ({
        arguments: [path.join(top, 'build/fix.mjs'), path.join(top, 'fix.mjs')],
      }),
    });
    const calls = keepCalls(({ args: [script, link] }) => {
      for (const at of [script!, fs.realpathSync(link!)]) {
        fs.readFileSync(path.resolve(path.dirname(at), './lib.mjs'));
        fs.readFileSync(path.join(path.dirname(at), 'node_modules/left-pad/index.js'));
      }
      return {};
    });
    const { exit, stderr } = await unchanged(given, given.onCopies);
    expect(exit).toBe(EXIT.done);
    expect(calls[0]!.args.slice(0, 2)).toEqual([
      path.join(given.top, 'build/fix.mjs'),
      path.join(given.top, 'fix.mjs'),
    ]);
    expect(stderr).not.toContain('cop');
  });

  it('is warned of where it is a file of the project that a copied file names', async () => {
    const given = await repository({
      to: 'docs',
      files: { 'docs/a.txt': '' },
      settings: () => ({ arguments: ['a.txt'] }),
      change: (graph, { top, docs }) => {
        const scrivx = path.join(top, 'Book.grimspec/Book.scriv/Fixture.scrivx');
        fs.writeFileSync(path.join(docs, 'a.txt'), `open '${scrivx}' /etc/none.json`);
        return graph;
      },
    });
    keepCalls();
    expect((await unchanged(given, given.onCopies)).stderr).toContain(
      'Fixture.scrivx by its full path, so the tool of "a" can change the real file.',
    );
  });

  it('can hold more than a run copies', async () => {
    const given = await repository({
      to: 'docs',
      files: { 'tool.jar': 'x'.repeat(COPY_LIMIT + 1) },
      settings: ({ top }) => ({ arguments: ['-jar', path.join(top, 'tool.jar')] }),
    });
    keepCalls();
    expect((await unchanged(given, given.onCopies)).exit).toBe(EXIT.done);
  });

  it.each<[string, (file: string, top: string) => Settings]>([
    ['an argument', (file) => ({ arguments: ['--config', file] })],
    [
      'a relative path from its folder',
      (_, top) => ({ folder: top, arguments: ['<$inputfile>', 'my conf/a.json'] }),
    ],
    ['an environment value', (file) => ({ environment: { CONFIG: file } })],
    [
      'an escape in a command line',
      (file) => ({ shell: true, arguments: [file.replaceAll(' ', '\\ ')] }),
    ],
    ['quotes in a command line', (file) => ({ shell: true, arguments: [`--config="${file}"`] })],
    ['the command line of a shell', (file) => ({ arguments: ['-c', `fmt --config '${file}'`] })],
  ])(
    'is named where a tool changes it, by %s, and fails the command as a check',
    async (_, settings) => {
      const given = await repository({
        to: 'docs',
        files: { 'my conf/a.json': TWO },
        settings: ({ top }) => settings(path.join(top, 'my conf/a.json'), top),
      });
      const file = path.join(given.top, 'my conf/a.json');
      keepCalls(writesOver(file), settings(file, given.top).shell ? '/bin/sh' : FORMAT);
      const { exit, stderr } = await given.onCopies();
      expect(exit).toBe(EXIT.difference);
      expect(stderr).toContain(
        `${file} changed while the tools ran. It is the real file, which "a" can reach. The command does not put it back.`,
      );
      expect(stderr).not.toContain('Nothing changed');
      expect(fs.readFileSync(file, 'utf8')).toBe('changed');
    },
  );

  it('is named where a tool takes it away, and the edits of an uncompile still come in', async () => {
    const given = await repository({
      to: 'docs',
      settings: ({ top }) => ({ arguments: ['--config', path.join(top, CONFIG)] }),
      change: (graph, { top }) => withFirst([path.join(top, CONFIG)])(graph),
    });
    tools.held = { [FORMAT]: () => ({}), [FIRST]: () => ({}) };
    await compiled(given, 'world');
    fs.writeFileSync(given.page, fs.readFileSync(given.page, 'utf8').replace('Hello', 'Goodbye'));
    keepCalls(writesOver(path.join(given.top, CONFIG), fs.rmSync));
    const { exit, stderr } = await ran(...given.uncompile);
    expect(exit).toBe(EXIT.difference);
    expect(stderr).toContain('which "first", "a" can reach');
    const { stdout } = await ran('project', 'compile', given.scriv, '--one-file', '--allow-tools');
    expect(stdout).toContain('Goodbye');
  });

  it('is named where the tool then fails, or a person stops it, with no word that nothing changed', async () => {
    const given = await repository({
      to: 'docs',
      settings: ({ top }) => ({ arguments: ['--config', path.join(top, CONFIG)] }),
    });
    const file = path.join(given.top, CONFIG);
    keepCalls(() => ({ ...writesOver(file)(), err: 'It broke.', exit: 1 }));
    const failed = await given.checked();
    expect(failed.exit).toBe(EXIT.failed);
    expect(failed.stderr).toContain(
      `The command stopped, because the tool of "a", ${FORMAT}, failed. The tools changed a real file, which the command names above. It printed:\nIt broke.`,
    );
    expect(failed.stderr).not.toContain('Nothing changed');
    fs.writeFileSync(file, TWO);
    keepCalls(() => {
      writesOver(file)();
      process.listeners('SIGINT').at(-1)!('SIGINT');
      return {};
    });
    const stopped = await given.checked();
    expect(stopped.stderr).toContain(
      'The tools changed a real file, which the command names above.',
    );
    expect(stopped.stderr).not.toContain('Nothing changed');
  });

  it('is named where a person stops the command while the copies go', async () => {
    const given = await repository({
      to: 'docs',
      settings: ({ top }) => ({ arguments: ['--config', path.join(top, CONFIG)] }),
    });
    keepCalls(writesOver(path.join(given.top, CONFIG)));
    vi.spyOn(disk, 'rm').mockImplementationOnce(async () => {
      process.listeners('SIGINT').at(-1)!('SIGINT');
    });
    const { exit, stderr } = await given.onCopies();
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('The command stopped, because a stop ended the command.');
    expect(stderr).not.toContain('Nothing changed');
  });

  it('is named where the output of a script then can not be read', async () => {
    const given = await repository({
      to: 'docs',
      settings: () => ({}),
      change: (graph, { top }) =>
        scriptNode(graph, WRITE_NODE, {
          tool: '/bin/write',
          arguments: [path.join(top, CONFIG)],
          environment: {},
          shell: false,
        }),
    });
    const file = path.join(given.top, CONFIG);
    keepCalls(() => ({ ...writesOver(file)(), out: 'no output' }), '/bin/write');
    const { exit, stderr } = await given.checked();
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(`${file} changed while the tools ran.`);
  });

  it('is warned of where a copied file names a real file by its full path, and checked', async () => {
    const given = await repository({
      files: { 'b.json': 'b' },
      change: (graph, { top }) => {
        fs.writeFileSync(
          path.join(top, CONFIG),
          JSON.stringify({
            a: path.join(top, 'b.json'),
            b: `${top}/none.json`,
            c: '/etc/none.json',
            d: path.join(top, 'Book.grimspec'),
          }),
        );
        return graph;
      },
    });
    const file = path.join(given.top, 'b.json');
    keepCalls(writesOver(file));
    const { exit, stderr } = await given.onCopies();
    expect(exit).toBe(EXIT.difference);
    expect(stderr).toContain(
      `${path.join(given.top, CONFIG)} names ${file} by its full path, so the tool of "a" can change the real file.`,
    );
    expect(stderr).toContain(`${file} changed while the tools ran.`);
    expect(stderr).not.toContain('none.json');
  });

  const REACH =
    'A folder or a name pattern can lead the tools of these nodes to real files, which the command does not check: "a".';

  it.each<[string, boolean, (top: string) => Settings]>([
    ['a folder', true, (top) => ({ arguments: ['--dir', path.join(top, 'conf')] })],
    ['a folder to run in', true, (top) => ({ folder: top })],
    ['a pattern', true, (top) => ({ arguments: [`${top}/conf/*.json`] })],
    [
      'a pattern in a command line',
      true,
      (top) => ({ shell: true, arguments: [`${top}/conf/*.json`] }),
    ],
    [
      'a variable in the command line of a shell',
      true,
      (top) => ({ arguments: ['-c', `cat "${top}/conf/$NAME"`] }),
    ],
    ['a script of sed', false, () => ({ arguments: ['-e', '/none/[ab]*/d'] })],
    ['a pattern in quotes', false, (top) => ({ shell: true, arguments: [`'${top}/conf/*.json'`] })],
  ])('can stay unseen behind %s, and one line says so: %s', async (_, isSaid, settings) => {
    const given = await repository({
      to: 'docs',
      files: { 'conf/a.json': '' },
      settings: ({ top }) => settings(top),
    });
    tools.held = { [FORMAT]: () => ({}), '/bin/sh': () => ({}) };
    const { exit, stderr } = await unchanged(given, given.onCopies);
    expect(exit).toBe(EXIT.done);
    expect(stderr.split(REACH)).toHaveLength(isSaid ? 2 : 1);
  });
});

describe('the words of a command line', () => {
  it.each<[string, (top: string) => Settings]>([
    ['a plain full path', (top) => ({ shell: true, arguments: [`--config=${top}/a.json`] })],
    ['a path in quotes', (top) => ({ shell: true, arguments: [`--config "${top}/a.json"`] })],
    [
      'a path with a placeholder',
      () => ({ shell: true, arguments: ['--config <$outputfolder>/a.json'] }),
    ],
    [
      'a path in the command line of a shell',
      (top) => ({ arguments: ['-c', `fmt --config '${top}/a.json'`] }),
    ],
  ])('lead to the copy, by %s', async (_, settings) => {
    const given = await repository({
      name: 'My Book.grimspec',
      files: { 'a.json': TWO },
      settings: ({ top }) => settings(top),
    });
    const { shell } = settings(given.top);
    const calls = keepCalls(undefined, shell ? '/bin/sh' : FORMAT);
    expect((await unchanged(given, given.onCopies)).exit).toBe(EXIT.done);
    // What the shell makes of the line, with no quotes.
    const line = argumentsAsRead(calls[0]!.args)[1]!.replaceAll("'", '');
    expect(line).toMatch(/--config[ =]\/.*\/My Book\.grimspec\/uncompile\/[^/]+\/output\/a\.json/);
    expect(line).toMatch(run);
  });

  it('give a file after a redirect a place in the run', async () => {
    const given = await repository({
      files: { 'log.txt': 'old' },
      settings: ({ top }) => ({ shell: true, arguments: [`> '${top}/log.txt'`] }),
    });
    const calls = keepCalls(undefined, '/bin/sh');
    expect((await unchanged(given, given.onCopies)).exit).toBe(EXIT.done);
    expect(argumentsAsRead(calls[0]!.args)[1]).toMatch(
      /> '.*\/uncompile\/[^/]+\/output'\/'log\.txt'/,
    );
  });
});

describe('the config of an uncompile', () => {
  it('comes from the last commit, and the command says where the disk differs', async () => {
    const given = await repository();
    const { top, uncompile } = given;
    await compiled(given);
    for (const text of [JSON.stringify({ world: '3' }), 'x'.repeat(COPY_LIMIT + 1)]) {
      fs.writeFileSync(path.join(top, CONFIG), text);
      const { exit, stderr } = await unchanged(given, () => ran(...uncompile));
      expect(stderr).toContain(
        `${path.join(top, CONFIG)} (from the last commit, which differs from the disk)`,
      );
      expect(exit).toBe(EXIT.done);
    }
    fs.rmSync(path.join(top, CONFIG));
    const gone = await unchanged(given, () => ran(...uncompile));
    expect(gone.stderr).toContain(
      `${path.join(top, CONFIG)} (from the last commit, since the disk has none)`,
    );
    expect(gone.exit).toBe(EXIT.done);
  });

  it('comes from the disk where git does not track it', async () => {
    const given = await repository({ files: {} });
    fs.writeFileSync(path.join(given.top, CONFIG), TWO);
    const { stderr } = await unchanged(given, () => ran(...given.uncompile));
    expect(stderr).toContain(`"a" runs on copies of these files: ${path.join(given.top, CONFIG)}.`);
  });

  it('is none where the commit has a folder of that name, or a file on the way to it', async () => {
    const { top } = await repository({ files: { 'conf/a.json': '', 'a.txt': 'a' } });
    for (const file of ['conf', 'a.txt/b.json', 'none.json']) {
      expect(await committedFile(path.join(top, file))).toBeUndefined();
    }
    const empty = newFolder();
    await initRepo(empty);
    expect(await committedFile(path.join(empty, 'a.json'))).toBeUndefined();
    const alone = newFolder();
    fs.writeFileSync(path.join(alone, '.git'), 'gitdir: no-such-git-folder\n');
    expect(await committedFile(path.join(alone, 'a.json'))).toBeUndefined();
  });

  it('fails where git can not read the commit', async () => {
    const { top } = await repository();
    fs.writeFileSync(path.join(top, '.git/HEAD'), 'ref: HEAD');
    await expect(committedFile(path.join(top, CONFIG))).rejects.toThrow('HEAD');
  });
});

describe('a compile while Scrivener has the project open', () => {
  it.each([
    ['--project=', 'My Book.grimspec'],
    ['', 'Book.grimspec'],
  ])('runs no node that names the project after "%s", in %s', async (option, name) => {
    const given = await repository({
      name,
      settings: ({ top }) => ({ arguments: [`${option}${path.join(top, name, 'Book.scriv')}`] }),
    });
    fs.writeFileSync(path.join(given.scriv, 'Files/user.lock'), '');
    const { exit, stderr } = await ran(...given.line);
    expect(stderr).toContain('Close the project in Scrivener first.');
    expect(exit).toBe(EXIT.failed);
    expect(tools.ran).toEqual([]);
  });
});

describe('the folder of a run', () => {
  it('has a mark of the command line, and goes at the next run once its process ended', async () => {
    const given = await repository();
    const marks: unknown[] = [];
    keepCalls(({ cwd }) => {
      marks.push(JSON.parse(fs.readFileSync(path.join(cwd, '../grimspec-run.json'), 'utf8')));
      return {};
    });
    await given.onCopies();
    const mark = { app: 'grim-tools', pid: process.pid, host: hostname() };
    expect(marks).toEqual([mark]);
    const [gone, denied] = [901, 902];
    vi.spyOn(process, 'kill').mockImplementation((pid) => {
      if (pid === process.pid) {
        return true;
      }
      throw Object.assign(new Error('kill'), { code: pid === gone ? 'ESRCH' : 'EPERM' });
    });
    const ended = left(given.grimspec, 'ended', { ...mark, pid: gone });
    const stays = [
      left(given.grimspec, 'alive', mark),
      left(given.grimspec, 'denied', { ...mark, pid: denied }),
      left(given.grimspec, 'other-host', { ...mark, pid: gone, host: 'example' }),
      left(given.grimspec, 'other-app', { ...mark, pid: gone, app: 'GrimSpec' }),
    ];
    expect((await given.onCopies()).exit).toBe(EXIT.done);
    expect(fs.existsSync(ended)).toBe(false);
    expect(stays.map((folder) => fs.existsSync(folder))).toEqual([true, true, true, true]);
  });

  it('stops no command where the folder of an ended run can not go', async () => {
    const given = await repository();
    keepCalls();
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('kill'), { code: 'ESRCH' });
    });
    left(given.grimspec, 'ended', { app: 'grim-tools', pid: 901, host: hostname() });
    vi.spyOn(disk, 'rm').mockRejectedValueOnce(new Error('EBUSY'));
    expect((await given.onCopies()).exit).toBe(EXIT.done);
    expect(kill).toHaveBeenCalledWith(901, 0);
  });
});

it('says each line once for an ingest that compiles the project more than once', async () => {
  const given = await repository({
    settings: () => ({}),
    change: (graph) =>
      withIngestSettings(withFirst([CONFIG])(graph), {
        rules: { all: { match: 'path', pattern: '*.md', sectionType: 'T-HEADING' } },
      }),
    to: 'docs',
    files: { [`docs/${CONFIG}`]: TWO },
  });
  const calls = keepCalls(undefined, FIRST);
  keepCalls();
  await compiled(given, 'world');
  fs.writeFileSync(given.page, fs.readFileSync(given.page, 'utf8').replace('Hello', 'Goodbye'));
  calls.length = 0;
  const { stderr } = await ran(
    'item',
    'ingest',
    given.grimspec,
    'id:PART',
    given.docs,
    '--allow-tools',
  );
  expect(new Set(calls.map(({ cwd }) => cwd)).size).toBeGreaterThan(1);
  expect(stderr.split('"first" runs on copies')).toHaveLength(2);
});
