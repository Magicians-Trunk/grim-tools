import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import {
  listFormats,
  openProject,
  readModel,
  saveProject,
  setFormatChoices,
  stepOutput,
} from 'scriv-tools';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { ran, refused, stdout } from '../../test/cli-streams.ts';
import { newFolder, writeProject } from '../../test/disk-project.ts';
import { AFTER_COMPILE } from '../graph/levels.ts';
import { chain, makeProject, nodeOf, post, pre } from '../../test/graphs.ts';
import { childProcess, noTools, PID, tools } from '../../test/tool-process.ts';
import type { Tool, ToolProcess } from '../../test/tool-process.ts';
import { scriptNode } from '../graph/change-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { scrivenerGraph, WRITE_NODE } from '../graph/scrivener-graph.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';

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

// The commands load as this file loads, and not in the time of the first test.
await import('./compile.ts');
await import('./graph.ts');

afterEach(() => {
  noTools();
  vi.restoreAllMocks();
});

/** A tool that puts "2" for "world" in each file that it takes. */
const formats: Tool = (files) => {
  for (const file of files) {
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('world', '2'));
  }
  return {};
};

/** The path of each file under a folder, but for git's own. */
const filesUnder = (top: string) =>
  fs
    .readdirSync(top, { recursive: true, encoding: 'utf8' })
    .filter((file) => !file.startsWith('.git/') && fs.statSync(path.join(top, file)).isFile());

/**
 * A project in a git repository, committed with its compile, whose graph `change` changes. The
 * page's file is then as `format` leaves it, and the `.grimspec` keeps each file of `kept`, and each
 * link of `links`, by where it leads.
 */
async function committed(
  change: (graph: CompileGraph) => CompileGraph,
  format: (text: string) => string = (text) => text,
  kept: Record<string, string> = {},
  links: Record<string, string> = {},
) {
  const top = newFolder();
  await initRepo(top);
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const docs = path.join(top, 'docs');
  await ran('project', 'compile', scriv, '-o', docs);
  const file = path.join(docs, 'intro.md');
  fs.writeFileSync(file, format(fs.readFileSync(file, 'utf8')));
  // The record has the text of a compile with no graph, and a fresh clone has none.
  fs.rmSync(path.join(grimspec, WRITTEN_FILES));
  const graph = change(await scrivenerGraph(await readModel(scriv)));
  fs.writeFileSync(path.join(grimspec, COMPILE_GRAPH_FILE), writeGraph(graph));
  for (const [name, text] of Object.entries(kept)) {
    fs.mkdirSync(path.dirname(path.join(grimspec, name)), { recursive: true });
    fs.writeFileSync(path.join(grimspec, name), text);
  }
  for (const [name, to] of Object.entries(links)) {
    fs.mkdirSync(path.dirname(path.join(grimspec, name)), { recursive: true });
    // The compile above made a .gitignore, for its record.
    fs.rmSync(path.join(grimspec, name), { force: true });
    fs.symlinkSync(to, path.join(grimspec, name));
  }
  await stage(
    top,
    // Git ignores the record of the written files.
    ...filesUnder(top).filter((each) => !each.endsWith(WRITTEN_FILES)),
    ...Object.keys(links).map((name) => path.relative(top, path.join(grimspec, name))),
  );
  await commitFiles(top, {}, 'The project');
  const edit = (piece: string, put: string) => {
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain(piece);
    fs.writeFileSync(file, text.replace(piece, put));
  };
  return {
    grimspec,
    scriv,
    file,
    edit,
    line: ['project', 'uncompile', grimspec, '-o', docs, '--allow-tools'],
  };
}

/** The graph with a node after Write that runs a format's script. */
function withScript(graph: CompileGraph): CompileGraph {
  const settings = { arguments: ['<$grimspecfolder>/scripts/4EF6'] };
  const nodes = { a: post('/bin/sh', { ...settings, inputs: [{ node: WRITE_NODE }] }) };
  Object.assign(graph.nodes['after-compile'], { nodes, wires: {} });
  return graph;
}

/** The graph with a formatter after Write. */
function withFormatter(graph: CompileGraph): CompileGraph {
  const nodes = { a: post('/bin/format', { inputs: [{ node: WRITE_NODE }] }) };
  Object.assign(graph.nodes['after-compile'], { nodes, wires: {} });
  return graph;
}

/** The project's page as it compiles now, with no graph. */
const pageOf = (scriv: string) =>
  stdout('project', 'compile', scriv, '--one-file', '--allow-tools');

const NO_CHANGE = { stdout: '', stderr: '', exit: EXIT.done };
const formatted = (text: string) => text.replace('world', '2');

/** Sends a SIGHUP to a command as soon as it listens for one. */
function hangsUp(name: string | symbol, listener: (signal: string) => void): void {
  if (name === 'SIGHUP') {
    queueMicrotask(() => listener('SIGHUP'));
  }
}

/** A folder outside the project, for a link to lead to. */
function outside(): string {
  const folder = newFolder();
  fs.writeFileSync(path.join(folder, '4EF6'), 'outside');
  return folder;
}

describe('project uncompile with tools in the compile graph', () => {
  it('names the last commit where the graph there has a fault, though the file has none now', async () => {
    const { grimspec, line } = await committed((graph) => {
      const quoted = { arguments: ['"<$inputfile>"'], shell: true };
      Object.assign(graph.nodes[AFTER_COMPILE], {
        nodes: { a: post('/bin/a', quoted) },
        wires: {},
      });
      return graph;
    });
    const file = path.join(grimspec, COMPILE_GRAPH_FILE);
    expect((await ran('graph', 'bypass', grimspec, 'a')).exit).toBe(EXIT.done);
    const said = await refused(ran(...line, '--dry-run'));
    expect(said).toContain(`The compile graph in the last commit, ${file}, has these faults:`);
    expect(said).toContain('Correct the graph, and commit it.');
  });

  it('finds no change that a post node made, and leaves no file of the run', async () => {
    tools.held = { '/bin/format': formats };
    const { grimspec, line } = await committed(withFormatter, formatted);
    const before = filesUnder(grimspec);
    expect(await ran(...line)).toEqual(NO_CHANGE);
    expect(tools.ran).toEqual(['/bin/format']);
    expect(fs.existsSync(path.join(grimspec, 'uncompile'))).toBe(false);
    expect(filesUnder(grimspec).toSorted()).toEqual(before.toSorted());
  });

  it("shows a formatter's change as a change where it runs outside the graph", async () => {
    const { line } = await committed((graph) => graph, formatted);
    expect((await ran(...line, '--dry-run')).exit).toBe(EXIT.difference);
  });

  it("takes the fix of a person's words over a tool's by its ID, once", async () => {
    tools.held = { '/bin/format': formats };
    const { edit, line } = await committed(withFormatter, formatted);
    edit('"2"', '"two"');
    const { report } = JSON.parse(await stdout(...line, '--no-input', '--json'));
    const [{ fixes }] = report.choices;
    expect(fixes).toMatchObject([{ kind: 'file-words' }]);
    expect(await ran(...line, '--quiet', '--fix', fixes[0].id)).toMatchObject({
      stderr: '',
      exit: EXIT.done,
    });
    expect(await ran(...line)).toEqual(NO_CHANGE);
  });

  it("brings back a person's words from a block that a post node changed", async () => {
    tools.held = { '/bin/format': formats };
    const { grimspec, edit, line } = await committed(withFormatter, formatted);
    edit('Hello', 'Goodbye');
    expect((await ran(...line)).exit).toBe(EXIT.done);
    fs.rmSync(path.join(grimspec, COMPILE_GRAPH_FILE));
    expect(await pageOf(grimspec)).toContain('Goodbye "world"');
  });

  it("runs a format's script as the last commit holds it, and leaves the kept file alone", async () => {
    const texts: string[] = [];
    tools.held = {
      '/bin/sh': ([script, ...files], input, process) => {
        texts.push(fs.readFileSync(script!, 'utf8'));
        fs.writeFileSync(script!, 'changed');
        return formats(files, input, process);
      },
    };
    const { grimspec, line } = await committed(withScript, formatted, {
      'scripts/4EF6': 'committed',
    });
    const script = path.join(grimspec, 'scripts', '4EF6');
    fs.writeFileSync(script, 'edited');
    expect(await ran(...line)).toEqual(NO_CHANGE);
    expect(texts).toEqual(['committed']);
    expect(fs.readFileSync(script, 'utf8')).toBe('edited');
    fs.writeFileSync(script, 'as it is now');
    const docs = path.dirname(line[4]!);
    await ran('project', 'compile', grimspec, '-o', path.join(docs, 'site'), '--allow-tools');
    expect(texts).toEqual(['committed', 'as it is now']);
    expect(fs.readFileSync(script, 'utf8')).toBe('changed');
  });

  /** What a command says of a link among the scripts. */
  const LINKED = 'is a link';

  it("runs no format's script that the last commit holds as a link, or in a linked folder", async () => {
    tools.held = { '/bin/sh': () => ({}) };
    for (const link of ['scripts/4EF6', 'scripts']) {
      const { line, grimspec } = await committed(withScript, formatted, {}, { [link]: outside() });
      fs.rmSync(path.join(grimspec, 'scripts'), { recursive: true });
      const { stderr, exit } = await ran(...line);
      expect(exit).toBe(EXIT.failed);
      expect(stderr).toContain(`${path.join(grimspec, link)} ${LINKED} at commit `);
    }
    expect(tools.ran).toEqual([]);
  });

  it("runs no format's script behind a link of the project as it is", async () => {
    tools.held = { '/bin/sh': () => ({}) };
    const { line, grimspec } = await committed(withScript, formatted, {}, { scripts: outside() });
    const docs = path.dirname(line[4]!);
    const site = path.join(docs, 'site');
    const { stderr, exit } = await ran('project', 'compile', grimspec, '--allow-tools', '-o', site);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(`${path.join(grimspec, 'scripts')} ${LINKED}.`);
    expect(tools.ran).toEqual([]);
  });

  it.each(['uncompile', '.gitignore'])(
    'writes nothing outside the .grimspec where its %s is a link',
    async (name) => {
      tools.held = { '/bin/format': formats };
      const folder = outside();
      const to = name === 'uncompile' ? folder : path.join(folder, '4EF6');
      const { line, grimspec } = await committed(withFormatter, formatted, {}, { [name]: to });
      const { stderr, exit } = await ran(...line);
      expect(exit).toBe(EXIT.failed);
      expect(stderr).toContain(`${path.join(grimspec, name)} is a link that leads out of`);
      expect(fs.readdirSync(folder)).toEqual(['4EF6']);
      expect(fs.readFileSync(path.join(folder, '4EF6'), 'utf8')).toBe('outside');
      expect(tools.ran).toEqual([]);
    },
  );

  it('runs the tools of a graph that takes no script, whatever links the scripts are', async () => {
    tools.held = { '/bin/format': formats };
    const { line } = await committed(withFormatter, formatted, {}, { 'scripts/4EF6': outside() });
    expect(await ran(...line)).toEqual(NO_CHANGE);
    expect(tools.ran).toEqual(['/bin/format']);
  });

  it('changes nothing where a tool fails, with what it printed, and exits 1', async () => {
    tools.held = { '/bin/format': () => ({ err: 'It broke.\n', exit: 2 }) };
    const { grimspec, edit, line } = await committed(withFormatter);
    const before = await pageOf(path.join(grimspec, 'Book.scriv'));
    edit('Hello', 'Goodbye');
    const { stderr, exit } = await ran(...line);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('the tool of "a", /bin/format, failed. It printed:\nIt broke.');
    expect(fs.existsSync(path.join(grimspec, 'uncompile'))).toBe(false);
    fs.rmSync(path.join(grimspec, COMPILE_GRAPH_FILE));
    expect(await pageOf(grimspec)).toBe(before);
  });

  it('stops before any tool runs where a node names the real output, and exits 1', async () => {
    const { file, line } = await committed(withFormatter);
    const docs = path.dirname(file);
    const graphFile = path.join(line[2]!, COMPILE_GRAPH_FILE);
    const text = fs.readFileSync(graphFile, 'utf8');
    fs.writeFileSync(graphFile, text.replace('"arguments": []', `"arguments": ["${docs}"]`));
    const top = path.dirname(line[2]!);
    await stage(top, path.relative(top, graphFile));
    await commitFiles(top, {}, 'The graph');
    const { stderr, exit } = await ran(...line);
    expect(stderr).toContain(`"a" leads to ${docs}.`);
    expect(exit).toBe(EXIT.failed);
    expect(tools.ran).toEqual([]);
  });

  it('compares with the project as a pre-process node leaves its copy, and changes only the text that the person changed', async () => {
    tools.held = {
      '/bin/fill': ([copy]: string[]) => {
        const page = path.join(copy!, 'Files', 'Data', 'INTRO', 'content.rtf');
        fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('world', '2'));
        return {};
      },
    };
    const { grimspec, edit, line } = await committed((graph) => {
      Object.assign(graph.nodes['before-compile'], {
        nodes: { fill: pre('/bin/fill', { arguments: ['<$projectpath>'] }) },
        wires: chain('fill', 'before-compile'),
      });
      return graph;
    }, formatted);
    expect(await ran(...line)).toMatchObject({ stdout: '', exit: EXIT.done });
    edit('Hello', 'Goodbye');
    expect((await ran(...line)).exit).toBe(EXIT.done);
    fs.rmSync(path.join(grimspec, COMPILE_GRAPH_FILE));
    expect(await pageOf(grimspec)).toContain('Goodbye "world"');
  });

  it("brings back a change through a script in a step's place, which runs once", async () => {
    tools.held = {
      '/bin/tidy': (_args: string[], input: string) => {
        const { version, state } = JSON.parse(input);
        return { out: JSON.stringify({ version, state }) };
      },
    };
    const script = { tool: '/bin/tidy', arguments: [], environment: {}, shell: false };
    const { grimspec, edit, line } = await committed((graph) =>
      scriptNode(graph, 'metadata', script),
    );
    edit('Hello', 'Goodbye');
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(tools.ran).toEqual(['/bin/tidy']);
    fs.rmSync(path.join(grimspec, COMPILE_GRAPH_FILE));
    expect(await pageOf(grimspec)).toContain('Goodbye "world"');
  });

  it("brings back a word of a file that a script in Write's place wrote, and names the script for its own", async () => {
    tools.held = {
      '/bin/write': ([folder]: string[]) => {
        const file = path.join(folder!, 'intro.md');
        fs.writeFileSync(file, text);
        return { out: JSON.stringify(stepOutput({ written: [file] })) };
      },
    };
    const script = {
      tool: '/bin/write',
      arguments: ['<$outputfolder>'],
      environment: {},
      shell: false,
    };
    const { grimspec, file, edit, line } = await committed(
      (graph) => scriptNode(graph, WRITE_NODE, script),
      formatted,
    );
    const text = fs.readFileSync(file, 'utf8');
    expect(await ran(...line)).toEqual(NO_CHANGE);
    edit('"2"', '"two"');
    const told = await ran(...line, '--no-input');
    expect(told.exit).toBe(EXIT.failed);
    expect(told.stdout).toContain(
      'The script in place of Write, /bin/write, or a tool after it, wrote',
    );
    fs.writeFileSync(file, text);
    edit('Hello', 'Goodbye');
    expect((await ran(...line)).exit).toBe(EXIT.done);
    fs.rmSync(path.join(grimspec, COMPILE_GRAPH_FILE));
    expect(await pageOf(grimspec)).toContain('Goodbye "world"');
  });

  it('ends the tool under way on Ctrl+C, changes nothing, and listens no more', async () => {
    const listening = process.listenerCount('SIGINT');
    const { grimspec, edit, line } = await committed(withFormatter);
    edit('Hello', 'Goodbye');
    let ends: (() => void) | undefined;
    const kill = vi.spyOn(process, 'kill').mockImplementationOnce(() => {
      ends!();
      return true;
    });
    kill.mockReturnValue(true);
    tools.held = {
      '/bin/format': (_args: string[], _input: string, tool: ToolProcess) => {
        ends = () => tool.closeWith('', '', 0);
        process.listeners('SIGINT').at(-1)!('SIGINT');
      },
    };
    const { stderr, exit } = await ran(...line);
    expect(kill.mock.calls).toEqual([
      [-PID, 'SIGTERM'],
      [-PID, 'SIGKILL'],
    ]);
    expect(stderr).toContain('Nothing changed, because a stop ended the run of the tools.');
    expect(exit).toBe(EXIT.failed);
    expect(process.listenerCount('SIGINT')).toBe(listening);
    expect(fs.existsSync(path.join(grimspec, 'uncompile'))).toBe(false);
  });

  it('ends the tool at once on a second Ctrl+C', async () => {
    const { edit, line } = await committed(withFormatter);
    edit('Hello', 'Goodbye');
    const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
    tools.held = {
      '/bin/format': (_args: string[], _input: string, tool: ToolProcess) => {
        const interrupt = process.listeners('SIGINT').at(-1)!;
        interrupt('SIGINT');
        interrupt('SIGINT');
        tool.emit('exit', null, 'SIGKILL');
      },
    };
    expect((await ran(...line)).exit).toBe(EXIT.failed);
    expect(kill.mock.calls).toEqual([
      [-PID, 'SIGTERM'],
      [-PID, 'SIGKILL'],
    ]);
  });

  it('listens to no signal while no tool runs, and ends on one that came before', async () => {
    const listening = process.listenerCount('SIGINT');
    const { scriv, edit, line } = await committed((graph) => graph);
    edit('Hello', 'Goodbye');
    process.on('newListener', hangsUp);
    const { stderr, exit } = await ran(...line);
    process.off('newListener', hangsUp);
    expect(stderr).toContain('Nothing changed, because a stop ended the command.');
    expect(exit).toBe(EXIT.failed);
    expect(process.listenerCount('SIGINT')).toBe(listening);
    expect(await pageOf(scriv)).not.toContain('Goodbye');
  });

  it('changes nothing on a Ctrl+C while it removes the copies', async () => {
    tools.held = { '/bin/format': formats };
    const { scriv, edit, line } = await committed(withFormatter, formatted);
    edit('Hello', 'Goodbye');
    const rm = vi.spyOn(disk, 'rm').mockImplementationOnce(async () => {
      process.listeners('SIGINT').at(-1)!('SIGINT');
    });
    const { stderr, exit } = await ran(...line);
    rm.mockRestore();
    expect(stderr).toContain('Nothing changed, because a stop ended the command.');
    expect(exit).toBe(EXIT.failed);
    expect(await pageOf(scriv)).not.toContain('Goodbye');
  });
});

/** A script in a step's place, which runs this tool. */
const standIn = (tool: string) => ({ tool, arguments: [], environment: {}, shell: false });

/** The graph with a pre-process node that runs this tool. */
function withPre(graph: CompileGraph, tool = '/bin/fill', args = ['<$projectpath>']): CompileGraph {
  graph.nodes['before-compile'].nodes = { fill: pre(tool, { arguments: args }) };
  graph.nodes['before-compile'].wires = chain('fill', 'before-compile');
  return graph;
}

/** The text of each file of a project, by its path. */
const snapshot = (top: string) =>
  Object.fromEntries(
    filesUnder(top).map((file) => [file, fs.readFileSync(path.join(top, file), 'latin1')]),
  );

/** A tool that puts "moon" for "world" in each text of the project that it is given. */
const fills: Tool = ([scriv]) => {
  for (const file of filesUnder(scriv!).filter((each) => each.endsWith('.rtf'))) {
    const full = path.join(scriv!, file);
    fs.writeFileSync(full, fs.readFileSync(full, 'latin1').replace('world', 'moon'), 'latin1');
  }
  return {};
};

/** What each compile of the fixture says of its items that no file takes. */
const NO_FILE =
  'The compile writes "First line" to no file, because its TargetFile field is empty. Give that field a path, or clear the document\'s Include in Compile box.\n';

/** A project whose graph `change` changes, with a new folder to compile it to. */
async function toCompile(change: (graph: CompileGraph) => CompileGraph) {
  const { grimspec, scriv } = await committed(change);
  const docs = path.join(path.dirname(grimspec), 'site');
  const line = ['project', 'compile', grimspec, '-o', docs, '--allow-tools'];
  return { grimspec, scriv, docs, page: path.join(docs, 'intro.md'), line };
}

describe('project compile with tools in the compile graph', () => {
  it('runs the pre-process nodes on the project, and the post nodes on the files', async () => {
    const { scriv, page, line } = await toCompile((graph) => withPre(withFormatter(graph)));
    tools.held = {
      '/bin/fill': fills,
      '/bin/format': ([file]) => {
        fs.appendFileSync(file!, 'formatted');
        return {};
      },
    };
    expect(await ran(...line)).toMatchObject({ stdout: `${page}\n`, exit: EXIT.done });
    expect(tools.ran).toEqual(['/bin/fill', '/bin/format']);
    expect(fs.readFileSync(page, 'utf8')).toMatch(/moon[^]*formatted$/);
    expect(await pageOf(scriv)).toContain('moon');
  });

  it.each(['--dry-run', '--check'])(
    'runs none of them with %s, changes nothing, and names each one',
    async (how) => {
      const { grimspec, docs, line } = await toCompile((graph) =>
        scriptNode(withPre(withFormatter(graph)), 'text-to-markdown', standIn('/bin/step')),
      );
      const before = snapshot(grimspec);
      const { stderr, exit } = await ran(...line, how);
      expect(exit).toBe(how === '--check' ? EXIT.difference : EXIT.done);
      expect(stderr).toContain(
        [
          `With ${how}, the command runs no tool of the project. It left out:`,
          '  "fill", pre-process node',
          "    Left out: /bin/fill '<$projectpath>'",
          '  "text-to-markdown", script in the place of a step',
          '    Left out: /bin/step',
          '  "a", post node',
          "    Left out: /bin/format '<$inputfile>'",
          how === '--check' ? 'So the check does not know' : 'So the list of files does not say',
        ].join('\n'),
      );
      expect(tools.ran).toEqual([]);
      expect(snapshot(grimspec)).toEqual(before);
      expect(fs.existsSync(docs)).toBe(false);
    },
  );

  it('finds a difference with --check in a file that a post node formatted, which can be its work', async () => {
    const { grimspec, file } = await committed(withFormatter, formatted);
    const line = ['project', 'compile', grimspec, '-o', path.dirname(file), '--check'];
    const { stderr, exit } = await ran(...line);
    expect(exit).toBe(EXIT.difference);
    expect(stderr).toContain('A difference can be their work');
    expect(tools.ran).toEqual([]);
  });

  it('prints the text to stdout before the post nodes, and changes no project', async () => {
    const { grimspec } = await toCompile((graph) => withPre(withFormatter(graph)));
    tools.held = { '/bin/fill': fills };
    const before = snapshot(grimspec);
    const { stdout: text, stderr } = await ran(
      'project',
      'compile',
      grimspec,
      '--one-file',
      '--allow-tools',
    );
    expect(text).toContain('moon');
    expect(stderr).toBe('The command runs the nodes of After Compile only with --output.\n');
    expect(tools.ran).toEqual(['/bin/fill']);
    expect(snapshot(grimspec)).toEqual(before);
  });

  it('makes no copy for a compile to stdout with post nodes alone', async () => {
    const { grimspec } = await toCompile(withFormatter);
    const mkdir = vi.spyOn(disk, 'mkdir');
    const { stderr } = await ran('project', 'compile', grimspec, '--one-file', '--allow-tools');
    expect(stderr).toContain('only with --output');
    expect(mkdir).not.toHaveBeenCalled();
  });

  it('takes a file that a post node removes for none of the files', async () => {
    const { line } = await toCompile(withFormatter);
    tools.held = {
      '/bin/format': ([file]) => {
        fs.rmSync(file!);
        return {};
      },
    };
    expect(JSON.parse(await stdout(...line, '--json')).written).toEqual([]);
  });

  it('ends before Write where a pre-process node fails, and says what may have changed', async () => {
    const { page, line } = await toCompile((graph) => withPre(graph));
    tools.held = { '/bin/fill': () => ({ err: 'It broke.', exit: 3 }) };
    expect(await refused(ran(...line))).toContain(
      'The compile stopped, because the tool of "fill", /bin/fill, failed. The project and the output folder may hold what the tools changed. It printed:\nIt broke.',
    );
    expect(fs.existsSync(page)).toBe(false);
  });

  it.each([
    ['is not there', undefined],
    ['is broken', 'oh no'],
  ])("says so where a post node's artifact file %s", async (_, text) => {
    const { docs, line } = await toCompile((graph) => {
      const nodes = { a: post('/bin/list', { output: { artifact: 'made.json' } }) };
      Object.assign(graph.nodes['after-compile'], { nodes, wires: {} });
      return graph;
    });
    const made = path.join(docs, 'made.json');
    tools.held = {
      '/bin/list': () => {
        if (text !== undefined) {
          fs.writeFileSync(made, text);
        }
        return {};
      },
    };
    const { stderr, exit } = await ran(...line);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(`"a": The node has no output artifact, as ${made} gives none.`);
  });

  it.each<[string, Parameters<typeof post>[1]]>([
    ['an argument', { arguments: ['SCRIV/Files'] }],
    ['the environment', { environment: { BOOK: 'SCRIV' } }],
    ['the folder', { folder: 'SCRIV' }],
  ])('refuses an open project where %s of a post node leads to it', async (_, changed) => {
    const { grimspec, scriv, line } = await toCompile((graph) => {
      Object.assign(graph.nodes['after-compile'], {
        nodes: {
          a: post('/bin/x', JSON.parse(JSON.stringify(changed).replace('SCRIV', '/SCRIV'))),
        },
        wires: {},
      });
      return graph;
    });
    const graphFile = path.join(grimspec, COMPILE_GRAPH_FILE);
    fs.writeFileSync(graphFile, fs.readFileSync(graphFile, 'utf8').replace('/SCRIV', scriv));
    fs.writeFileSync(path.join(scriv, 'Files', 'user.lock'), '');
    tools.held = { '/bin/x': () => ({}) };
    expect(await refused(ran(...line))).toContain(`Scrivener has ${scriv} open`);
    expect(tools.ran).toEqual([]);
  });

  it('keeps the files that it wrote where a post node fails', async () => {
    const { page, line } = await toCompile(withFormatter);
    tools.held = { '/bin/format': () => ({ err: 'It broke.', exit: 3 }) };
    expect(await refused(ran(...line))).toContain('the tool of "a", /bin/format, failed.');
    expect(fs.existsSync(page)).toBe(true);
  });

  it("runs the script in a step's place once, on the project itself", async () => {
    const { scriv, page, line } = await toCompile((graph) =>
      scriptNode(graph, 'transformations', standIn('/bin/shout')),
    );
    tools.held = {
      '/bin/shout': (_args, input, child) => {
        const { project, version, state } = JSON.parse(input);
        expect(project).toBe(scriv);
        fills([project], input, child);
        return { out: JSON.stringify({ version, state }) };
      },
    };
    expect((await ran(...line)).stderr).toBe(NO_FILE);
    expect(tools.ran).toEqual(['/bin/shout']);
    expect(fs.readFileSync(page, 'utf8')).toContain('moon');
  });

  it("says a placeholder that it leaves as written once, with a script in a step's place", async () => {
    const { scriv, line } = await toCompile((graph) =>
      scriptNode(graph, 'transformations', standIn('/bin/same')),
    );
    const page = path.join(scriv, 'Files', 'Data', 'INTRO', 'content.rtf');
    fs.writeFileSync(page, fs.readFileSync(page, 'latin1').replace('world', '<$nothing>'));
    tools.held = {
      '/bin/same': (_args, input) => {
        const { version, state } = JSON.parse(input);
        return { out: JSON.stringify({ version, state }) };
      },
    };
    const { stderr } = await ran(...line);
    expect(tools.ran).toEqual(['/bin/same']);
    expect(stderr.split('<$nothing>')).toHaveLength(2);
  });

  it("warns of a front matter folder in the Draft once, with a script in a step's place", async () => {
    const { scriv, line } = await toCompile((graph) =>
      scriptNode(graph, 'transformations', standIn('/bin/same')),
    );
    const project = await openProject(scriv, disk);
    const [format] = await listFormats(project);
    setFormatChoices(project, format!, { frontMatter: 'PART' });
    await saveProject(project);
    tools.held = {
      '/bin/same': (_args, input) => {
        const { version, state } = JSON.parse(input);
        return { out: JSON.stringify({ version, state }) };
      },
    };
    const { stderr } = await ran(...line);
    expect(tools.ran).toEqual(['/bin/same']);
    expect(stderr.split('is inside the Draft folder.')).toHaveLength(2);
  });

  it.each([
    ['nothing', ''],
    ['no JSON', 'oh no'],
    ['another version', '{"version":99}'],
  ])('exits 1 and writes no file for a script that prints %s', async (_what, out) => {
    for (const step of ['project', 'transformations', WRITE_NODE]) {
      const { page, line } = await toCompile((graph) =>
        scriptNode(graph, step, standIn('/bin/shout')),
      );
      tools.held = { '/bin/shout': () => ({ out }) };
      expect((await ran(...line)).exit).toBe(EXIT.failed);
      expect(fs.existsSync(page)).toBe(false);
    }
  });

  it("lists the files of a script in Write's place, and takes none to stdout", async () => {
    const { grimspec, docs, line } = await toCompile((graph) =>
      scriptNode(graph, WRITE_NODE, standIn('/bin/write')),
    );
    const own = path.join(docs, 'own.md');
    tools.held = {
      '/bin/write': () => {
        fs.writeFileSync(own, 'mine');
        return { out: JSON.stringify(stepOutput({ written: [own] })) };
      },
    };
    expect(JSON.parse(await stdout(...line, '--json')).written).toEqual([own]);
    expect(filesUnder(docs)).toEqual(['own.md']);
    expect(
      await refused(ran('project', 'compile', grimspec, '--one-file', '--allow-tools'), EXIT.usage),
    ).toContain("A script in Write's place writes the files, so this compile needs --output.");
  });

  it('refuses a project that Scrivener has open, where a tool is given it', async () => {
    const { scriv, line } = await toCompile((graph) => withPre(graph));
    fs.writeFileSync(path.join(scriv, 'Files', 'user.lock'), '');
    expect(await refused(ran(...line))).toContain(`Scrivener has ${scriv} open`);
    expect(tools.ran).toEqual([]);
    const { scriv: other, line: formats2 } = await toCompile(withFormatter);
    fs.writeFileSync(path.join(other, 'Files', 'user.lock'), '');
    tools.held = { '/bin/format': formats };
    expect((await ran(...formats2)).exit).toBe(EXIT.done);
  });

  it('runs no tool for a graph that bypasses Write', async () => {
    const { line } = await toCompile((graph) => {
      withPre(graph);
      Object.assign(nodeOf(graph, WRITE_NODE), { bypassed: true });
      return graph;
    });
    expect((await ran(...line)).exit).toBe(EXIT.failed);
    expect(tools.ran).toEqual([]);
  });

  it('makes the project of a Make Project node, but not with --dry-run', async () => {
    const made = path.join(newFolder(), 'Made.scriv');
    const { line } = await toCompile((graph) => {
      const nodes = { made: makeProject({ project: made, inputs: [{ node: WRITE_NODE }] }) };
      Object.assign(graph.nodes['after-compile'], { nodes, wires: {} });
      return graph;
    });
    expect((await ran(...line, '--dry-run')).exit).toBe(EXIT.done);
    expect(fs.existsSync(made)).toBe(false);
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(fs.existsSync(path.join(made, 'Made.scrivx'))).toBe(true);
    fs.writeFileSync(path.join(made, 'Files', 'user.lock'), '');
    expect(await refused(ran(...line))).toContain('the Make Project node "made" failed.');
  });

  it('looks for the linked images outside the project of a Make Project node in one process', async () => {
    const made = path.join(newFolder(), 'Made.scriv');
    const { docs, line } = await toCompile((graph) => {
      const nodes = {
        pages: post('/bin/pages'),
        made: makeProject({ project: made, inputs: [{ node: WRITE_NODE }] }),
      };
      Object.assign(graph.nodes['after-compile'], { nodes, wires: chain('pages', 'made') });
      return graph;
    });
    let words = 'First words.';
    tools.held = {
      '/bin/pages': () => {
        for (const file of filesUnder(docs)) {
          fs.writeFileSync(path.join(docs, file), `MISSING_IMAGE:/far/gone.png\n\n${words}\n`);
        }
        return {};
      },
    };
    expect((await ran(...line)).exit).toBe(EXIT.done);
    const data = path.join(made, 'Files', 'Data');
    for (const file of filesUnder(data).filter((each) => each.endsWith('.rtf'))) {
      const page = path.join(data, file);
      const link = String.raw`\{$SCRImageLink[w:1;h:1]=/far/gone.png\}`;
      const rtf = fs.readFileSync(page, 'utf8');
      fs.writeFileSync(page, rtf.replace('MISSING_IMAGE:/far/gone.png', link));
    }
    words = 'Changed words.';
    const started = vi.spyOn(childProcess, 'execFile');
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(started.mock.calls.filter(([program]) => program === process.execPath)).toHaveLength(1);
  });

  it('stops a Make Project node on a place that reads in two ways, until --reading answers it', async () => {
    const made = path.join(newFolder(), 'Made.scriv');
    const { scriv, docs, line } = await toCompile((graph) => {
      const nodes = {
        lists: post('/bin/lists', { inputs: [{ node: WRITE_NODE }] }),
        made: makeProject({ project: made, inputs: [{ node: WRITE_NODE }] }),
      };
      const wires = chain('lists', 'made');
      Object.assign(graph.nodes['after-compile'], { nodes, wires });
      return graph;
    });
    const folder = path.join(scriv, 'Settings', 'Compile Formats');
    const format = path.join(folder, fs.readdirSync(folder)[0]!);
    fs.writeFileSync(format, fs.readFileSync(format, 'utf8').replace('[| ]', '[* ]'));
    tools.held = {
      '/bin/lists': () => {
        for (const file of filesUnder(docs)) {
          fs.writeFileSync(path.join(docs, file), '* one\n* two\n');
        }
        return {};
      },
    };
    const stopped = await refused(ran(...line));
    const [, id] = /--reading (\w+)=list or/.exec(stopped)!;
    expect(stopped).toContain(`The node changes nothing in ${made}`);
    expect(fs.existsSync(made)).toBe(false);
    const answered = await ran(...line, '--reading', `${id}=style`, '--reading', 'none=item');
    expect(answered.exit).toBe(EXIT.done);
    expect(answered.stderr).toContain(
      'No Make Project node took a file in with the place none, so its --reading did nothing.',
    );
    expect(answered.stderr).not.toContain(`the place ${id}`);
    expect(fs.existsSync(path.join(made, 'Made.scrivx'))).toBe(true);
    expect(await refused(ran(...line, '--reading', 'none'), EXIT.usage)).toContain(
      '"none" is no reading of a place.',
    );
  });

  it('ends the tool under way on Ctrl+C, and writes no file', async () => {
    const { page, line } = await toCompile((graph) => withPre(graph));
    vi.spyOn(process, 'kill').mockReturnValue(true);
    tools.held = {
      '/bin/fill': (_args, _input, child) => {
        process.listeners('SIGINT').at(-1)!('SIGINT');
        child.closeWith('', '', 1);
      },
    };
    expect(await refused(ran(...line))).toContain(
      'The compile stopped, because a stop ended the run of the tools.',
    );
    expect(fs.existsSync(page)).toBe(false);
  });

  it('prints no text to stdout after a stop that comes before the print', async () => {
    const { grimspec } = await toCompile((graph) => withPre(graph));
    tools.held = { '/bin/fill': fills };
    vi.spyOn(disk, 'rm').mockImplementationOnce(async () => {
      process.listeners('SIGINT').at(-1)!('SIGINT');
    });
    const told = await ran('project', 'compile', grimspec, '--one-file', '--allow-tools');
    expect(told.stdout).toBe('');
    expect(told.stderr).toContain('Nothing changed, because a stop ended the command.');
    expect(told.exit).toBe(EXIT.failed);
  });

  it('compiles a graph with no node and no script as a project with no graph', async () => {
    const { grimspec, scriv, docs, line } = await toCompile((graph) => graph);
    const plain = path.join(path.dirname(docs), 'plain');
    // The record of what each compile wrote changes, and nothing else does.
    const kept = () => ({ ...snapshot(grimspec), [WRITTEN_FILES]: undefined });
    const before = kept();
    const told = await ran(...line);
    const alone = writeProject(path.join(newFolder(), path.basename(scriv)));
    const said = await ran('project', 'compile', alone, '-o', plain);
    const { stdout: files } = said;
    expect(told).toEqual({
      stdout: files.replaceAll(plain, docs),
      stderr: NO_FILE,
      exit: said.exit,
    });
    expect(snapshot(docs)).toEqual(snapshot(plain));
    expect(kept()).toEqual(before);
    expect(tools.ran).toEqual([]);
  });
});
