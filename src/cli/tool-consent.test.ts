import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import { commitFiles, initRepo } from '@magicians/test-utils/disk-repos';
import { listFormats, openProject, readModel } from 'scriv-tools';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { allowedToolsFile } from './kept-yes.ts';
import { answered, ran, refused } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { chain, ingestScript, makeProject, post, pre } from '../../test/graphs.ts';
import { noTools, tools } from '../../test/tool-process.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';
import {
  AFTER_COMPILE,
  AFTER_INGEST,
  BEFORE_COMPILE,
  BEFORE_INGEST,
  ROUND_TRIP,
} from '../graph/levels.ts';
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

/** The file of the made-up home folder that keeps each yes. */
const KEPT = allowedToolsFile();

beforeEach(() => fs.rmSync(KEPT, { force: true }));

afterEach(() => {
  noTools();
  vi.restoreAllMocks();
});

/** Puts a pre-process node with this tool in a graph. */
function withPre(graph: CompileGraph, tool: string, settings: Parameters<typeof pre>[1] = {}) {
  Object.assign(graph.nodes[BEFORE_COMPILE], {
    nodes: { fill: pre(tool, settings) },
    wires: chain('fill', BEFORE_COMPILE),
  });
}

/** Puts a post node with this tool, which takes each compiled file, in a graph. */
function withPost(graph: CompileGraph, tool: string) {
  const nodes = { tidy: post(tool, { inputs: [{ node: WRITE_NODE }] }) };
  Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: {} });
}

/** A project in a git repository, whose graph `change` changes. Each tool of the test ends well. */
async function project(change: (graph: CompileGraph, grimspec: string) => void) {
  const top = newFolder();
  await initRepo(top);
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const docs = path.join(top, 'docs');
  const graphFile = path.join(grimspec, COMPILE_GRAPH_FILE);
  const keep = async (changed: typeof change) => {
    const graph = await scrivenerGraph(await readModel(scriv));
    changed(graph, grimspec);
    fs.writeFileSync(graphFile, writeGraph(graph));
  };
  await keep(change);
  const line = ['project', 'compile', grimspec, '-o', docs];
  return { top, grimspec, scriv, docs, graphFile, keep, line };
}

/** A graph with a tool before the compile and one after it. */
function withBoth(graph: CompileGraph) {
  withPre(graph, '/bin/fill', { arguments: ['a b'], environment: { KEY: 'value' } });
  withPost(graph, '/bin/tidy');
}

const ends = () => ({});
const bothEnd = { '/bin/fill': ends, '/bin/tidy': ends };

/** A project that git holds with its compile, and with these tools. */
async function committed() {
  const made = await project(withBoth);
  tools.held = bothEnd;
  await ran(...made.line, '--allow-tools');
  noTools();
  tools.held = bothEnd;
  const files = fs
    .readdirSync(made.top, { recursive: true, encoding: 'utf8' })
    .filter((file) => !file.startsWith('.git'))
    .filter((file) => fs.statSync(path.join(made.top, file)).isFile());
  await commitFiles(
    made.top,
    Object.fromEntries(
      files.map((file) => [file, fs.readFileSync(path.join(made.top, file), 'utf8')]),
    ),
    'The project',
  );
  return { ...made, line: ['project', 'uncompile', made.grimspec, '-o', made.docs] };
}

/** A project with an Ingest stage, and a folder with a file to take in. */
async function ingesting(change: Parameters<typeof project>[0]) {
  const made = await project((graph, grimspec) => {
    const rules = { all: { match: 'path', pattern: '*.md', sectionType: 'T-HEADING' } } as const;
    Object.assign(graph, withIngestSettings(graph, { rules }));
    change(graph, grimspec);
  });
  writeFiles([[path.join(made.docs, 'new.md'), 'Words.\n']]);
  const scrivx = path.join(
    made.scriv,
    fs.readdirSync(made.scriv).find((file) => file.endsWith('.scrivx'))!,
  );
  const text = () => fs.readFileSync(scrivx, 'utf8');
  return { ...made, text, line: ['item', 'ingest', made.grimspec, 'id:PART', made.docs] };
}

describe('project compile, before the tools of a project run', () => {
  it('runs none with no terminal, writes nothing, and shows each with the way on', async () => {
    tools.held = bothEnd;
    const { docs, line } = await project(withBoth);
    const said = await refused(ran(...line, '--yes'));
    const folder = `    Folder: ${docs}`;
    expect(said).toContain(
      [
        'Nothing changed, because there is no terminal for the question about the tools of the project. To go ahead, run the command again in a terminal and answer its question, or give --allow-tools to let them run this once.',
        'The compile of Book.grimspec runs these tools on this computer, with your access to its files:',
        '  "fill", pre-process node',
        "    Runs: /bin/fill 'a b'",
        folder,
        '    Environment: KEY=value',
        '  "tidy", post node',
        "    Runs: /bin/tidy '<$inputfile>'",
        folder,
        'A yes holds on this computer until one of these tools changes.',
      ].join('\n'),
    );
    expect(tools.ran).toEqual([]);
    expect(fs.existsSync(docs)).toBe(false);
    expect(fs.existsSync(KEPT)).toBe(false);
  });

  it.each(['--no-input', '--json'])('asks nothing in a terminal with %s', async (option) => {
    tools.held = bothEnd;
    const { line } = await project(withBoth);
    const said = await refused(answered('yes', ...line, option));
    expect(said).toContain(`Nothing changed, because ${option} turns off the question`);
    expect(tools.ran).toEqual([]);
  });

  it('runs none on a no, and writes nothing', async () => {
    tools.held = bothEnd;
    const { docs, line } = await project(withBoth);
    const said = await refused(answered('no', ...line));
    expect(said).toContain('Let these tools run? [y/N] ');
    expect(said).toContain(
      'Nothing changed, because you did not let the tools of the project run. To go ahead, run the command again and answer yes, or give --allow-tools.',
    );
    expect(tools.ran).toEqual([]);
    expect(fs.existsSync(docs)).toBe(false);
  });

  it('keeps a yes on this computer as hashes, and asks again once a tool changes', async () => {
    tools.held = { ...bothEnd, '/bin/other': ends };
    const { grimspec, keep, line } = await project(withBoth);
    expect((await answered('yes', ...line)).exit).toBe(EXIT.done);
    expect(tools.ran).toEqual(['/bin/fill', '/bin/tidy']);
    const kept = fs.readFileSync(KEPT, 'utf8');
    expect(Object.keys(JSON.parse(kept).projects)).toEqual([grimspec]);
    expect(kept).not.toContain('/bin/fill');
    expect((await ran(...line)).exit).toBe(EXIT.done);
    await keep((graph) => {
      withBoth(graph);
      withPost(graph, '/bin/other');
    });
    const said = await refused(ran(...line));
    expect(said).toContain('The tools of Book.grimspec changed, or the folder that they run in.');
    expect(said).toContain('"tidy", post node\n    State: new or changed\n    Runs: /bin/other');
    expect(said).toContain('"fill", pre-process node\n    Runs: /bin/fill');
    expect(tools.ran).toHaveLength(4);
  });

  it('runs them once with --allow-tools, and keeps no yes', async () => {
    tools.held = bothEnd;
    const { line } = await project(withBoth);
    expect((await ran(...line, '--allow-tools')).exit).toBe(EXIT.done);
    expect(tools.ran).toEqual(['/bin/fill', '/bin/tidy']);
    expect(fs.existsSync(KEPT)).toBe(false);
    await refused(ran(...line));
  });

  it('asks about a script in the place of a step too', async () => {
    const { line } = await project((graph) => {
      const script = { tool: '/bin/step', arguments: [], environment: {}, shell: false };
      Object.assign(graph.nodes.settings.nodes['text-to-markdown'], { script });
    });
    expect(await refused(ran(...line))).toContain(
      '"text-to-markdown", script in the place of a step\n    Runs: /bin/step',
    );
    expect(tools.ran).toEqual([]);
  });

  it('names the compile format whose script a node runs', async () => {
    const { grimspec, scriv, line, keep } = await project(() => {});
    const [format] = await listFormats(await openProject(scriv, disk));
    const script = path.join(grimspec, 'scripts', format!.id);
    writeFiles([[script, 'echo']]);
    await keep((graph) => {
      const nodes = { own: post('/bin/sh', { arguments: [script] }) };
      Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: {} });
    });
    expect(await refused(ran(...line))).toContain(
      `    Script of a compile format: ${script}\n    Format: ${format!.name}\n`,
    );
    expect(tools.ran).toEqual([]);
  });

  it('asks for a compile to stdout, which runs the tools on a copy', async () => {
    tools.held = bothEnd;
    const { grimspec } = await project(withBoth);
    const said = await refused(ran('project', 'compile', grimspec, '--one-file'));
    expect(said).toContain('Folder: one for this run only, which the command removes');
    expect(tools.ran).toEqual([]);
    const told = await answered('yes', 'project', 'compile', grimspec, '--one-file');
    expect(told.exit).toBe(EXIT.done);
    expect(tools.ran).toEqual(['/bin/fill']);
  });

  it('does not run a tool that a tool before it changed after the yes', async () => {
    const { grimspec, line } = await project((graph, folder) => {
      withPre(graph, '/bin/fill');
      const nodes = { tidy: post('/bin/sh', { arguments: [path.join(folder, 'tidy.sh')] }) };
      Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: {} });
    });
    const script = path.join(grimspec, 'tidy.sh');
    fs.writeFileSync(script, 'as allowed');
    tools.held = { '/bin/fill': ends, '/bin/sh': ends };
    const { stderr } = await answered('yes', ...line);
    expect(stderr).toContain(`File in the project: ${script}`);
    tools.ran = [];
    tools.held['/bin/fill'] = () => {
      fs.writeFileSync(script, 'as changed');
      return {};
    };
    const said = await refused(ran(...line));
    expect(said).toContain('The compile stopped, because there is no terminal for the question');
    expect(tools.ran).toEqual(['/bin/fill']);
  });

  it('leaves each yes of another project as it is', async () => {
    tools.held = bothEnd;
    const other = { tools: {}, compiled: {} };
    writeFiles([[KEPT, JSON.stringify({ projects: { '/other.grimspec': other } })]]);
    const { grimspec, line } = await project(withBoth);
    await answered('yes', ...line);
    expect(JSON.parse(fs.readFileSync(KEPT, 'utf8')).projects).toEqual({
      '/other.grimspec': other,
      [grimspec]: expect.anything(),
    });
  });

  it('asks again where the file of the yeses does not read, and says so', async () => {
    tools.held = bothEnd;
    writeFiles([[KEPT, 'not JSON']]);
    const { line } = await project(withBoth);
    const { stderr, exit } = await answered('yes', ...line);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain('The command could not read the tools that you allowed');
    expect((await ran(...line)).exit).toBe(EXIT.done);
  });

  it('goes on where it can not keep the yes, and says that it asks again', async () => {
    tools.held = bothEnd;
    const { line } = await project(withBoth);
    const rename = disk.rename.bind(disk);
    vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
      if (to === KEPT) {
        throw new Error('The disk is full.');
      }
      await rename(from, to);
    });
    const { stderr, exit } = await answered('yes', ...line);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(
      'The command could not keep your yes to the tools, so it asks again next time: The disk is full.',
    );
  });
});

describe('project uncompile, before the tools of a project run', () => {
  it('asks about the tools of the last commit, and a yes to the compile covers them', async () => {
    const { grimspec, docs, line, keep } = await committed();
    expect(await refused(ran(...line))).toContain('Nothing changed, because there is no terminal');
    expect(tools.ran).toEqual([]);
    await answered('yes', 'project', 'compile', grimspec, '-o', docs);
    noTools();
    tools.held = bothEnd;
    await keep((graph) => withPost(graph, '/bin/uncommitted'));
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(tools.ran).toEqual(['/bin/fill', '/bin/tidy']);
  });

  it('runs none with --dry-run, and names those of the last commit', async () => {
    const { line, keep } = await committed();
    await keep((graph) => withPost(graph, '/bin/uncommitted'));
    const { stderr } = await ran(...line, '--dry-run');
    expect(stderr).toContain('With --dry-run, the command runs no tool of the project.');
    expect(stderr).toContain('Left out: /bin/tidy');
    expect(stderr).not.toContain('/bin/uncommitted');
    expect(stderr).toContain('A change that it shows can be their work, and not an edit.');
    expect(tools.ran).toEqual([]);
  });
});

describe('item ingest, before the tools of a project run', () => {
  it('asks about its steps first, and takes nothing in with no yes', async () => {
    tools.held = { '/bin/fetch': ends };
    const { line, text } = await ingesting((graph) => {
      const nodes = { fetch: ingestScript('/bin/fetch') };
      Object.assign(graph.nodes[BEFORE_INGEST], { nodes, wires: {} });
    });
    const before = text();
    const said = await refused(ran(...line));
    expect(said).toContain('The ingest of Book.grimspec runs these tools');
    expect(said).toContain('"fetch", step of Before ingest\n    Runs: /bin/fetch');
    expect(tools.ran).toEqual([]);
    expect(text()).toBe(before);
    await answered('yes', ...line);
    expect(tools.ran).toEqual(['/bin/fetch']);
  });

  it('runs no step that changed after the yes, and asks no more once the person says no', async () => {
    tools.held = { '/bin/fetch': ends, '/bin/sh': ends };
    const { grimspec, line } = await ingesting((graph, folder) => {
      const own = { arguments: [path.join(folder, 'tidy.sh')], stopOnFailure: false };
      const before = { fetch: ingestScript('/bin/fetch'), tidy: ingestScript('/bin/sh', own) };
      Object.assign(graph.nodes[BEFORE_INGEST], { nodes: before, wires: chain('fetch', 'tidy') });
      const stage = graph.nodes[AFTER_INGEST];
      stage.nodes = { again: ingestScript('/bin/sh', own), ...stage.nodes };
      stage.wires = chain('again', ROUND_TRIP);
    });
    const script = path.join(grimspec, 'tidy.sh');
    fs.writeFileSync(script, 'as allowed');
    await answered('yes', ...line);
    expect(tools.ran).toEqual(['/bin/fetch', '/bin/sh', '/bin/sh']);
    tools.ran = [];
    tools.held['/bin/fetch'] = () => {
      fs.writeFileSync(script, 'as changed');
      return {};
    };
    const { stderr } = await answered('no', ...line);
    expect(tools.ran).toEqual(['/bin/fetch']);
    expect(stderr.split('Let these tools run? [y/N] ')).toHaveLength(2);
    const why =
      'The command did not run /bin/sh, because it changed and has no yes. Run the command again and answer yes, or give --allow-tools.';
    expect(stderr).toContain(
      `The tool of "tidy", /bin/sh, failed, and the ingest went on. It printed:\n${why}`,
    );
    expect(stderr).toContain(
      `The tool of "again", /bin/sh, failed, and the ingest went on. It printed:\n${why}`,
    );
  });

  it('asks about the tools of its round trip before it saves the project', async () => {
    tools.held = bothEnd;
    const { line, text } = await ingesting(withBoth);
    const before = text();
    const said = await refused(ran(...line));
    expect(said).toContain('The compile of Book.grimspec runs these tools');
    expect(said).toContain('"tidy", post node');
    expect(tools.ran).toEqual([]);
    expect(text()).toBe(before);
    await answered('yes', ...line);
    expect(tools.ran).toContain('/bin/tidy');
    expect(text()).not.toBe(before);
  });
});

/** Puts a Make Project node that makes this project in a graph. */
function makesIn(
  graph: CompileGraph,
  made: string,
  changed: Parameters<typeof makeProject>[0] = {},
) {
  const node = makeProject({ project: made, inputs: [{ node: WRITE_NODE }], ...changed });
  Object.assign(graph.nodes[AFTER_COMPILE], { nodes: { made: node }, wires: {} });
}

/** A project whose graph makes this one, with what else the node has. */
const makes = (made: string, changed?: Parameters<typeof makeProject>[0]) =>
  project((graph) => makesIn(graph, made, changed));

/** A project that goes through a link, and a tool before it that can turn the link to `second`. */
async function turned() {
  const { top, line, keep } = await makes('/none/Made.scriv');
  const link = path.join(top, 'linked');
  const [first, second] = [newFolder(), newFolder()];
  fs.symlinkSync(first, link);
  const made = path.join(link, 'Made.scriv');
  await keep((graph) => {
    makesIn(graph, made);
    const stage = graph.nodes[AFTER_COMPILE];
    Object.assign(stage.nodes, { turn: post('/bin/turn') });
    stage.wires = chain('turn', 'made');
  });
  const turn = () => {
    fs.rmSync(link);
    fs.symlinkSync(second, link);
    return {};
  };
  return { line, made, second, turn };
}

describe('project compile, before a Make Project node writes outside the project', () => {
  it('makes none with no yes, and shows the path, the template and what it does', async () => {
    const made = path.join(newFolder(), 'Made.scriv');
    const template = path.join(path.dirname(made), 'T.scrivtemplate');
    const { docs, line } = await makes(made, { template, whenThere: 'make-again' });
    const said = await refused(ran(...line));
    expect(said).toContain('Nothing changed, because there is no terminal for the question');
    expect(said).toContain(
      [
        'The compile of Book.grimspec makes or changes these projects, outside its own folder and repository:',
        '  "made", Make Project node',
        `    Makes: ${made}`,
        `    Template: ${template}`,
        '    Where the project is there: puts a new project in its place',
        'A yes holds on this computer until one of these nodes changes.',
      ].join('\n'),
    );
    expect(fs.existsSync(made)).toBe(false);
    expect(fs.existsSync(docs)).toBe(false);
  });

  it('makes none on a no, and makes it on a yes, which holds until the node changes', async () => {
    const made = path.join(newFolder(), 'Mine.scriv');
    const { line, keep } = await makes(made);
    const no = await answered('n', ...line);
    expect(no.exit).toBe(EXIT.failed);
    expect(no.stderr).toContain('Let these projects be made? [y/N] ');
    expect(fs.existsSync(made)).toBe(false);
    expect((await answered('y', ...line)).exit).toBe(EXIT.done);
    expect(fs.existsSync(made)).toBe(true);
    expect((await ran(...line)).exit).toBe(EXIT.done);
    await keep((graph) => makesIn(graph, made, { whenThere: 'stop' }));
    const again = await refused(ran(...line));
    expect(again).toContain('The projects that Book.grimspec makes outside its folder changed.');
    expect(again).toContain('    State: new or changed\n');
  });

  it('follows a link in the repository to where it leads', async () => {
    const { top, line, keep } = await makes('/none/Made.scriv');
    const there = newFolder();
    fs.symlinkSync(there, path.join(top, 'linked'));
    const made = path.join(top, 'linked', 'Made.scriv');
    await keep((graph) => makesIn(graph, made));
    const real = path.join(fs.realpathSync(there), 'Made.scriv');
    expect(await refused(ran(...line))).toContain(`    Makes: ${made}\n    Leads to: ${real}\n`);
    expect(fs.readdirSync(there)).toEqual([]);
  });

  it('goes by the path that the write takes, where .. comes after a link', async () => {
    const { top, line, keep } = await makes('/none/Made.scriv');
    fs.mkdirSync(path.join(top, 'a', 'b', 'c'), { recursive: true });
    fs.symlinkSync('a/b/c', path.join(top, 'l'));
    const out = path.join(newFolder(), 'Made.scriv');
    // A real disk follows the link before each `..` after it, which the disk in memory does not.
    const realpath = disk.realpath.bind(disk);
    onTestFinished(() => void Object.assign(disk, { realpath }));
    const link = `${top}/l/`;
    Object.assign(disk, {
      realpath: (at: string) => realpath(path.normalize(at.replace(link, `${top}/a/b/c/`))),
    });
    // Through the link, the path stays in the repository. As the write takes it, it leaves.
    const named = `${top}/l/../../${path.relative(path.dirname(top), out)}`;
    await keep((graph) => makesIn(graph, named));
    const real = path.join(fs.realpathSync(path.dirname(out)), 'Made.scriv');
    expect(await refused(ran(...line))).toContain(`    Makes: ${named}\n    Leads to: ${real}\n`);
    expect(fs.existsSync(out)).toBe(false);
    expect((await ran(...line, '--allow-tools')).exit).toBe(EXIT.done);
    expect(fs.existsSync(out)).toBe(true);
    expect(fs.readdirSync(path.join(top, 'a'))).toEqual(['b']);
  });

  it('makes none where a tool turned its link after the yes, and the person says no', async () => {
    const { line, made, second, turn } = await turned();
    tools.held = { '/bin/turn': ends };
    expect((await answered('y', ...line)).exit).toBe(EXIT.done);
    tools.held = { '/bin/turn': turn };
    const { exit, stderr } = await answered('n', ...line);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(
      `The command did not make ${made}, because it changed and has no yes. Run the command again and answer yes, or give --allow-tools.`,
    );
    expect(fs.readdirSync(second)).toEqual([]);
  });

  it('asks for a .grimspec that holds no project by its own path, and then writes nothing there', async () => {
    const made = path.join(newFolder(), 'Made.grimspec');
    fs.mkdirSync(made);
    const { line } = await makes(made);
    expect(await refused(ran(...line))).toContain(`    Makes: ${made}\n`);
    const { exit, stderr } = await answered('y', ...line);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(`${made} holds no Scrivener project`);
    expect(fs.readdirSync(made)).toEqual([]);
  });

  it('keeps a yes that it gets right before the node writes', async () => {
    const { line, second, turn } = await turned();
    tools.held = { '/bin/turn': turn };
    const { exit, stderr } = await answered('y', ...line);
    expect(exit).toBe(EXIT.done);
    expect(stderr.split('[y/N] ')).toHaveLength(3);
    expect(fs.existsSync(path.join(second, 'Made.scriv'))).toBe(true);
    expect((await ran(...line)).exit).toBe(EXIT.done);
  });

  it('writes nothing through a link in the .grimspec that leads out of it', async () => {
    const { top, line, keep } = await makes('/none/Made.scriv');
    const grimspec = path.join(top, 'Made.grimspec');
    const scriv = writeProject(path.join(grimspec, 'Made.scriv'));
    const secret = path.join(newFolder(), 'secret.json');
    fs.writeFileSync(secret, '{}');
    const link = path.join(grimspec, 'grimspec.compile.json');
    fs.symlinkSync(secret, link);
    await keep((graph) => makesIn(graph, grimspec));
    const before = fs.readdirSync(scriv, { recursive: true });
    expect(await refused(ran(...line))).toContain(
      `${link} is a link that leads out of ${grimspec}, to ${fs.realpathSync(secret)}, so the node writes nothing.`,
    );
    expect(fs.readFileSync(secret, 'utf8')).toBe('{}');
    expect(fs.readdirSync(scriv, { recursive: true })).toEqual(before);
  });

  it('writes nothing in a .scriv with a linked folder that leads out of it', async () => {
    const { top, line, keep } = await makes('/none/Made.scriv');
    const scriv = writeProject(path.join(top, 'Made.scriv'));
    const away = newFolder();
    const snapshots = path.join(scriv, 'Snapshots');
    fs.symlinkSync(away, snapshots);
    await keep((graph) => makesIn(graph, scriv));
    expect(await refused(ran(...line))).toContain(
      `${snapshots} is a link that leads out of ${scriv}, to ${fs.realpathSync(away)}, so the node writes nothing.`,
    );
    expect(fs.readdirSync(away)).toEqual([]);
  });

  it('asks nothing for a project in the repository, or with --allow-tools, and makes none in a trial', async () => {
    const outside = path.join(newFolder(), 'Made.scriv');
    const { top, line, keep } = await makes(outside);
    const trial = await ran(...line, '--dry-run');
    expect(trial.exit).toBe(EXIT.done);
    expect(trial.stderr).not.toContain('Make Project node');
    expect(fs.existsSync(outside)).toBe(false);
    expect((await ran(...line, '--allow-tools')).exit).toBe(EXIT.done);
    expect(fs.existsSync(outside)).toBe(true);
    const inside = path.join(top, 'Made.scriv');
    await keep((graph) => makesIn(graph, inside));
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(fs.existsSync(inside)).toBe(true);
  });
});
