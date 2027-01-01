import * as fs from 'node:fs';
import * as path from 'node:path';
import { ran, refused, stdout, wrong } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { bypassNode } from '../graph/change-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import type { MovingNode } from '../graph/moving-node.ts';
import { AFTER_COMPILE, BEFORE_COMPILE, everyNode } from '../graph/levels.ts';
import { HIGHEST_EXIT_CODE } from '../graph/compile-graph.ts';
import { POST_RUNS } from '../graph/post-settings.ts';
import { MOST_NODES, readGraph, writeGraph } from '../graph/graph-json.ts';
import {
  ingestSettingsIn,
  keptIngestSettings,
  withIngestSettings,
} from '../graph/ingest-settings.ts';
import { ruleNodeId } from '../graph/node-ids.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { scrivenerGraph, WRITE_NODE } from '../graph/scrivener-graph.ts';
import {
  openProject,
  readModel,
  removeCustomField,
  saveProject,
  TARGET_FILE_FIELD,
} from 'scriv-tools';
import { disk } from '@magicians/filesystem/disk';
import { z } from 'zod';
import { addPostInput, addPreInput } from './graph-add-args.ts';
import { scriptNodeSettings } from './graph-post-options.ts';
import { scriptInput, scriptOf } from './graph-script-options.ts';
import { TOOL_ARGUMENTS } from 'scriv-tools/cli';
import { FOUR_CHOICES } from './opened.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** The project of the current test, whose folder also holds the graph's file. */
let dir: string;

beforeEach(() => {
  dir = writeProject(path.join(newFolder(), 'Docs.scriv'));
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The graph's file beside the project. */
const graphFile = () => path.join(path.dirname(dir), 'graph.json');

/** The graph that the graph's file holds. */
const graphOnDisk = () => readGraph(fs.readFileSync(graphFile(), 'utf8'));

/** Scrivener's graph for the project, as its file keeps it. */
const scrivenersGraph = async () =>
  readGraph(writeGraph(await scrivenerGraph(await readModel(dir))));

/** Writes a graph to a file beside the project, and gives the file's path. */
function graphIn(name: string, graph: CompileGraph | string): string {
  const file = path.join(path.dirname(dir), name);
  fs.writeFileSync(file, typeof graph === 'string' ? graph : writeGraph(graph));
  return file;
}

/** The post nodes of a graph, and the wires between them. */
const afterCompile = (graph: CompileGraph) => graph.nodes[AFTER_COMPILE];

/** The pre-process nodes of a graph, and the wires between them. */
const beforeCompile = (graph: CompileGraph) => graph.nodes[BEFORE_COMPILE];

/** The steps of a graph that change the text one after another. */
const filledIn = (graph: CompileGraph) => graph.nodes.settings.nodes['fill-in-and-replace'];

/** A post node, as `graph add-post` makes one with no options. */
const postNode = (tool: string, more: object = {}): MovingNode => ({
  type: 'post',
  bypassed: false,
  settings: {
    tool,
    inputs: [],
    arguments: [],
    environment: {},
    runFor: 'each-file',
    shell: false,
    stopOnFailure: true,
    ...more,
  },
});

/** A pre-process node, as `graph add-pre` makes one with no options. */
const preNode = (tool: string, more: object = {}): MovingNode => ({
  type: 'pre',
  bypassed: false,
  settings: {
    tool,
    inputs: [],
    arguments: [],
    environment: {},
    runFor: 'each-file',
    shell: false,
    stopOnFailure: true,
    ...more,
  },
});

/** The command line of a graph command on the project and the graph's file. */
const graphLine = (command: string, ...rest: string[]) => [
  'graph',
  command,
  dir,
  ...rest,
  '--graph',
  graphFile(),
];

/** The usage line of the project, as each graph command's errors show it. */
const PROJECT_USAGE =
  '  PROJECT  The project: its .grimspec or .scriv folder, or the .scrivx file in the .scriv.';

/** The usage line of `TOOL`, as the errors of `graph add-post` show it. */
const POST_TOOL_USAGE =
  '  TOOL  The tool that the post node runs. The node keeps its full path. Give its arguments after --. In them, <$inputfile> is a file that the post node takes, and goes at the end when they leave it out. With no files to take, an argument that holds it drops out. <$outputname> is the path and name the compile saves to, without its extension. <$outputfolder> is the output folder. <$projectpath> is the full path of the .scriv, or of its copy where the command works on one. <$grimspecfolder> is the full path of the .grimspec, or of a folder with a copy of its scripts folder where the command works on copies.';

/** The usage line of `--on`, as the errors of the command that adds a `node` show it. */
const onUsage = (node: string) =>
  `  --on  Put the ${node} on a branch from the ${node} that --after names. It runs when that tool ends this way: success, failure, or an exit code from 0 to ${HIGHEST_EXIT_CODE}.`;

/** The usage line of `NODE`, the ID of `what`, as the errors of a graph command show it. */
const nodeUsage = (what: string) => `  NODE  The ID of ${what}.`;

/** The whole refusal of `graph <command>`: the message, the usage lines, then the help to run. */
const refusal = (command: string, message: string, ...usage: string[]) =>
  `${message}\n\n${usage.map((line) => `${line}\n`).join('')}\n` +
  `Run grim-tools graph ${command} --help to see its arguments and options.\n`;

describe('graph show', () => {
  it("prints Scrivener's graph for a project with no graph file", async () => {
    const { stdout: out, stderr } = await ran('graph', 'show', dir);
    expect(out).toBe(writeGraph(await scrivenerGraph(await readModel(dir))));
    expect(stderr).toBe('');
    expect(await stdout('graph', 'show', dir, '--graph', graphFile())).toBe(out);
  });

  it('reads the project once', async () => {
    const readdir = vi.spyOn(disk, 'readdir');
    await ran('graph', 'show', dir);
    expect(readdir.mock.calls.filter(([folder]) => folder === dir)).toHaveLength(1);
  });

  it('prints the graph in the file, and warns of each fault in it', async () => {
    const graph = await scrivenersGraph();
    graph.display = 'nowhere';
    graphIn('graph.json', graph);
    const { stdout: out, stderr } = await ran('graph', 'show', dir, '--graph', graphFile());
    expect(out).toBe(writeGraph(graph));
    expect(stderr).toBe('The display flag names "nowhere", which is no node.\n');
  });

  it('brings a kept graph up to the project, and warns of a skipped style that is gone', async () => {
    const graph = await scrivenersGraph();
    const { nodes } = graph.nodes.styles.nodes['your-styles'];
    nodes['style:Old'] = { ...nodes['style:Marked']!, bypassed: true };
    delete nodes['style:Marked'];
    const file = graphIn('graph.json', graph);
    const kept = fs.readFileSync(file, 'utf8');
    const { stdout: out, stderr } = await ran('graph', 'show', dir, '--graph', file);
    expect(Object.keys(readGraph(out).nodes.styles.nodes['your-styles'].nodes)).toEqual(
      expect.arrayContaining(['style:Old', 'style:Marked']),
    );
    expect(stderr).toContain('The compile graph skips "style:Old", but the format has no style');
    expect(fs.readFileSync(file, 'utf8')).toBe(kept);
    await stdout(...graphLine('bypass', 'style:Marked'));
    expect(graphOnDisk().nodes.styles.nodes['your-styles'].nodes['style:Marked']!.bypassed).toBe(
      true,
    );
  });

  it('stops on a graph file that is not JSON', async () => {
    graphIn('graph.json', 'not JSON');
    expect(await wrong(['graph', 'show', dir, '--graph', graphFile()])).toContain(
      'does not hold valid JSON. Give a JSON file.',
    );
  });

  it('stops on a graph file that is not a compile graph', async () => {
    graphIn('graph.json', '{"ownOrder": "no"}');
    const stderr = await refused(ran('graph', 'show', dir, '--graph', graphFile()));
    expect(stderr).toContain('does not match its schema');
  });

  it('stops on a graph that lacks a stage, and the command that it names prints the stage', async () => {
    const graph = await scrivenersGraph();
    const { 'before-ingest': lacked, ...nodes } = graph.nodes;
    graphIn('graph.json', JSON.stringify({ ...graph, nodes }));
    const stderr = await refused(ran('graph', 'show', dir, '--graph', graphFile()));
    expect(stderr).toContain(`The graph in ${graphFile()} lacks these stages: "before-ingest".`);
    const fresh = await stdout('graph', 'show', dir, '--graph', `${graphFile()}.new`);
    expect(JSON.parse(fresh).nodes['before-ingest']).toEqual(lacked);
  });
});

describe('graph set', () => {
  it('writes the changed graph to the graph file, and prints the file', async () => {
    const graph = await scrivenersGraph();
    afterCompile(graph).nodes.lint = postNode('/usr/local/bin/lint');
    const changed = graphIn('changed.json', graph);
    const { stdout: out } = await ran(...graphLine('set', changed));
    expect(out).toBe(`${graphFile()}\n`);
    expect(graphOnDisk()).toEqual(graph);
  });

  it.each([
    [
      'the .scrivx of the project',
      () =>
        path.join(
          dir,
          fs.readdirSync(dir).find((name) => name.endsWith('.scrivx'))!,
        ),
      [],
    ],
    ['another JSON file', () => graphIn('package.json', '{"name":"notes"}'), []],
    ['a text file', () => graphIn('notes.md', '# Notes'), ['--dry-run']],
  ])('replaces no file that is no compile graph: %s', async (_, at, more) => {
    const file = at();
    const held = fs.readFileSync(file);
    const changed = graphIn('changed.json', await scrivenersGraph());
    const line = ['graph', 'set', dir, changed, '--graph', file, ...more];
    expect(await wrong(line, EXIT.alreadyThere)).toContain(
      `${file} is there already and is no compile graph, so the command wrote nothing.`,
    );
    expect(fs.readFileSync(file)).toEqual(held);
    expect((await ran(...graphLine('set', changed))).exit).toBe(EXIT.done);
    expect((await ran(...graphLine('set', changed))).exit).toBe(EXIT.done);
  });

  it('puts a broken graph right, and replaces no other file, with --graph and with a .grimspec', async () => {
    const changed = graphIn('changed.json', await scrivenersGraph());
    const grimspec = path.join(path.dirname(dir), 'Book.grimspec');
    writeProject(path.join(grimspec, 'Book.scriv'));
    const kept = path.join(grimspec, COMPILE_GRAPH_FILE);
    const broken = `${fs.readFileSync(changed, 'utf8').slice(0, -3)}\n<<<<<<< HEAD\n`;
    for (const [file, line] of [
      [graphFile(), graphLine('set', changed)],
      [kept, ['graph', 'set', grimspec, changed]],
    ] as const) {
      fs.writeFileSync(file, 'My notes.');
      expect(await wrong([...line], EXIT.alreadyThere)).toContain('is no compile graph');
      expect(fs.readFileSync(file, 'utf8')).toBe('My notes.');
      fs.writeFileSync(file, broken);
      expect((await ran(...line)).exit).toBe(EXIT.done);
      expect(readGraph(fs.readFileSync(file, 'utf8')).display).toBe(WRITE_NODE);
    }
  });

  it("takes a format's script node out of the graph that show prints, and leaves its file", async () => {
    const graph = await scrivenersGraph();
    const script = { arguments: ['<$grimspecfolder>/scripts/4EF6'] };
    afterCompile(graph).nodes = { a: postNode('/bin/lint'), sh: postNode('/bin/sh', script) };
    await ran(...graphLine('set', graphIn('changed.json', graph)));
    const kept = path.join(path.dirname(graphFile()), 'scripts', '4EF6');
    fs.mkdirSync(path.dirname(kept), { recursive: true });
    fs.writeFileSync(kept, 'echo');
    const shown = JSON.parse(await stdout(...graphLine('show')));
    delete afterCompile(shown).nodes['sh'];
    await ran(...graphLine('set', graphIn('without.json', shown)));
    expect(Object.keys(afterCompile(graphOnDisk()).nodes)).toEqual(['a']);
    expect(fs.readFileSync(kept, 'utf8')).toBe('echo');
  });

  it('writes nothing with --dry-run, and tells it as JSON with --json', async () => {
    const changed = graphIn('changed.json', await scrivenersGraph());
    const out = await stdout(...graphLine('set', changed, '--dry-run', '--json'));
    expect(JSON.parse(out)).toEqual({
      dryRun: true,
      written: [graphFile()],
      removed: [],
      warnings: [],
    });
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it.each(['rule:', 'rule:12'])(
    'stops on the rule box "%s", whose rule ID scriv-tools refuses, and writes nothing',
    async (id) => {
      const graph = JSON.parse(writeGraph(await scrivenersGraph()));
      const rule = { match: 'path', pattern: 'api/*.md', sectionType: 'T-HEADING' };
      graph.nodes.ingest.nodes.rules.nodes = {
        [id]: { type: 'by-path', bypassed: false, settings: rule },
      };
      const changed = graphIn('changed.json', JSON.stringify(graph));
      const stderr = await refused(ran(...graphLine('set', changed)));
      expect(stderr).toContain('does not match its schema');
      expect(fs.existsSync(graphFile())).toBe(false);
    },
  );

  it('stops on a graph with a fault, and writes nothing', async () => {
    const graph = await scrivenersGraph();
    const { nodes, wires } = afterCompile(graph);
    nodes.lint = postNode('/usr/local/bin/lint');
    nodes.fix = postNode('/usr/local/bin/fix');
    nodes.fetch = preNode('/usr/local/bin/fetch');
    wires.b = { from: 'lint', to: 'fix', on: 'failure' };
    wires.c = { from: 'fix', to: 'lint', on: 3 };
    wires.d = { from: 'fetch', to: 'fix', on: 'success' };
    wires.f = { from: 'lint', to: 'gone' };
    graph.wires.e = { from: 'project', to: 'settings' };
    const changed = graphIn('changed.json', graph);
    const stderr = await refused(ran(...graphLine('set', changed)));
    expect(stderr).toContain('so the command wrote nothing');
    expect(stderr).toContain('The wires loop back to');
    expect(stderr).toContain('The wire "d" has a branch');
    expect(stderr).toContain('"fetch" is in "after-compile", which holds no such node.');
    expect(stderr).toContain('The wires of the stages are not those of the compile.');
    expect(stderr).toContain('The wire "f" goes to "gone"');
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it('names the order flag and a repeated ID when they are wrong', async () => {
    const graph = await scrivenersGraph();
    graph.ownOrder = true;
    afterCompile(graph).nodes.contents = postNode('/usr/local/bin/lint');
    const changed = graphIn('changed.json', graph);
    const stderr = await refused(ran(...graphLine('set', changed)));
    expect(stderr).toContain('The ID "contents" names more than one node.');
    expect(stderr).toContain("The steps run in Scrivener's order, so ownOrder must be false.");
  });

  it('asks for ownOrder when the steps are not in Scrivener order', async () => {
    const graph = await scrivenersGraph();
    filledIn(graph).wires = { back: { from: 'transformations', to: 'placeholders' } };
    graph.wires.wrong = { from: 'nowhere', to: 'project' };
    const changed = graphIn('changed.json', graph);
    const stderr = await refused(ran(...graphLine('set', changed)));
    expect(stderr).toContain(
      "The steps do not run in Scrivener's order, so ownOrder must be true.",
    );
    expect(stderr).toContain('The wire "wrong" comes from "nowhere"');
  });

  it("stops on a graph that gives the settings of the project's own steps", async () => {
    const changed = graphIn(
      'changed.json',
      JSON.stringify(await scrivenerGraph(await readModel(dir))),
    );
    const stderr = await refused(ran(...graphLine('set', changed)));
    expect(stderr).toContain('which the project keeps: ');
    expect(stderr).toContain('"contents"');
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it('reads the changed file through the file system that the project came from', async () => {
    const changed = graphIn('changed.json', await scrivenersGraph());
    const denied = Object.assign(new Error(`EACCES: permission denied, open '${changed}'`), {
      code: 'EACCES',
      syscall: 'open',
      path: changed,
    });
    const readFile = disk.readFile.bind(disk);
    vi.spyOn(disk, 'readFile').mockImplementation((file, options) =>
      file === changed ? Promise.reject(denied) : readFile(file, options),
    );
    const stderr = await refused(ran(...graphLine('set', changed)), EXIT.denied);
    expect(stderr).toContain(`You do not have permission to use ${changed}.`);
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it('keeps the graph file as it was when the write of the new one fails', async () => {
    const before = fs.readFileSync(graphIn('graph.json', await scrivenersGraph()), 'utf8');
    const graph = await scrivenersGraph();
    afterCompile(graph).nodes.lint = postNode('/usr/local/bin/lint');
    const changed = graphIn('changed.json', graph);
    const full = Object.assign(new Error('ENOSPC: no space left on device, rename'), {
      code: 'ENOSPC',
      syscall: 'rename',
    });
    vi.spyOn(disk, 'rename').mockRejectedValue(full);
    expect(await refused(ran(...graphLine('set', changed)))).toContain('no space left');
    expect(fs.readFileSync(graphFile(), 'utf8')).toBe(before);
    expect(fs.readdirSync(path.dirname(graphFile()))).not.toContainEqual(
      expect.stringContaining('.scriv-tools-writing'),
    );
  });

  it('stops on a changed file that is not JSON', async () => {
    const changed = graphIn('changed.json', '{');
    expect(await wrong(graphLine('set', changed))).toContain(
      `${changed} does not hold valid JSON. Give a JSON file.`,
    );
  });
});

describe('graph bypass', () => {
  it("turns a step off in Scrivener's graph, and on again with --undo", async () => {
    await stdout(...graphLine('bypass', 'transformations'));
    expect(filledIn(graphOnDisk()).nodes.transformations!.bypassed).toBe(true);
    await stdout(...graphLine('bypass', 'transformations', '--undo'));
    expect(graphOnDisk()).toEqual(await scrivenersGraph());
  });

  it('turns a rule of the Ingest stage off, which the ingest then leaves out', async () => {
    const rule = { match: 'path' as const, pattern: 'api/*.md', sectionType: 'T-HEADING' };
    const scrivener = await scrivenerGraph(await readModel(dir));
    graphIn('graph.json', withIngestSettings(scrivener, { rules: { api: rule } }));
    await stdout(...graphLine('bypass', ruleNodeId('api')));
    const graph = graphOnDisk();
    expect(graph.nodes.ingest.nodes.rules.nodes[ruleNodeId('api')]!.bypassed).toBe(true);
    expect(ingestSettingsIn(graph)).toEqual({ rules: {} });
    expect(keptIngestSettings(graph)).toEqual({ rules: { api: rule } });
  });

  it('refuses to turn off a box of the Ingest stage that the ingest needs', async () => {
    const stderr = await refused(ran(...graphLine('bypass', 'markdown-folder')));
    expect(stderr).toContain('"markdown-folder" is skipped, but its step always runs.');
  });

  it('stops on an ID that names no node', async () => {
    const stderr = await wrong(graphLine('bypass', 'nothing'), EXIT.notFound);
    expect(stderr).toContain('The compile graph has no node with the ID "nothing".');
  });

  it('stops on a graph file that is not a compile graph, and writes nothing', async () => {
    graphIn('graph.json', '{"ownOrder": "no"}');
    const stderr = await refused(ran(...graphLine('bypass', 'transformations')));
    expect(stderr).toContain('does not match its schema');
    expect(fs.readFileSync(graphFile(), 'utf8')).toBe('{"ownOrder": "no"}');
  });
});

describe('graph script', () => {
  it("puts a script in a step's place, with its arguments, folder and environment", async () => {
    const tool = path.join(path.sep, 'usr', 'local', 'bin', 'fill');
    const folder = path.join(path.sep, 'work');
    const line = graphLine('script', 'project', tool, '--folder', folder, '--env', 'MODE=draft');
    await stdout(...line, '--shell', 'yes', '--', '--all');
    expect(graphOnDisk().nodes.project).toEqual({
      type: 'project',
      bypassed: false,
      script: { tool, arguments: ['--all'], folder, environment: { MODE: 'draft' }, shell: true },
    });
    await stdout(...graphLine('script', 'project', '--undo'));
    expect(graphOnDisk()).toEqual(await scrivenersGraph());
  });

  it('takes no script from the words after --, and refuses them with --undo', async () => {
    expect(await wrong([...graphLine('script', 'project', '--undo'), '--', 'x'])).toBe(
      refusal(
        'script',
        '--undo takes no arguments after --, since it takes the script out. Leave out x.',
        '  --undo  Take the script out, so the step runs as it is.',
      ),
    );
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it('stops without a script or --undo, or with both, and on a node that is no step', async () => {
    expect(await wrong(graphLine('script', 'project'))).toContain(
      'Give the script that stands in for the step, or --undo.',
    );
    expect(await wrong(graphLine('script', 'project', '/bin/fill', '--undo'))).toBe(
      refusal(
        'script',
        'TOOL is wrong: it does not go with --undo.',
        "  TOOL  The script that stands in for the step. The node keeps its full path. Give its arguments after --. The script reads the step's input as JSON on stdin, and prints the step's output as JSON on stdout. Leave it out with --undo.",
      ),
    );
    expect(await wrong(graphLine('script', 'layouts', '/bin/fill'))).toContain(
      '"layouts" is a layouts node, so no script can stand in for it.',
    );
    expect(fs.existsSync(graphFile())).toBe(false);
  });
});

describe('graph move', () => {
  it("moves a step out of Scrivener's order, and marks the order as the project's own", async () => {
    await stdout(...graphLine('move', 'format-replacements', '--before', 'project-replacements'));
    const graph = graphOnDisk();
    expect(graph.ownOrder).toBe(true);
    const wires = Object.values(filledIn(graph).wires).map(({ from, to }) => `${from} -> ${to}`);
    expect(wires).toContain('placeholders -> format-replacements');
    expect(wires).toContain('format-replacements -> project-replacements');
    expect(wires).toContain('project-replacements -> late-placeholders');
  });

  it('moves a step of After Compile with the steps after it', async () => {
    await addPost('/bin/lint');
    await addPost('/bin/fix', '--after', 'lint', '--on', 'failure');
    await addPost('/bin/site', '--after', 'lint');
    await addPost('/bin/mail', '--after', 'fix');
    await stdout(...graphLine('move', 'fix', '--after', 'site'));
    expect(Object.keys(afterCompile(graphOnDisk()).wires).toSorted()).toEqual([
      'fix->mail',
      'lint->site',
      'site->fix',
    ]);
  });

  it("moves a person's own step to the other stage, by the stage's ID", async () => {
    await addPost('/bin/fill');
    await stdout(...graphLine('move', 'fill', '--before', BEFORE_COMPILE));
    expect(beforeCompile(graphOnDisk())).toMatchObject({
      nodes: { fill: preNode('/bin/fill') },
      wires: { 'fill->before-compile': { from: 'fill', to: BEFORE_COMPILE } },
    });
    await stdout(...graphLine('move', 'fill', '--after', AFTER_COMPILE));
    expect(afterCompile(graphOnDisk()).nodes).toEqual({ fill: postNode('/bin/fill') });
  });

  it('moves a step back after another, into the order it had', async () => {
    await stdout(...graphLine('move', 'format-replacements', '--before', 'project-replacements'));
    await stdout(...graphLine('move', 'format-replacements', '--after', 'project-replacements'));
    expect(graphOnDisk()).toEqual(await scrivenersGraph());
  });

  it('stops without one of --after and --before', async () => {
    expect(await wrong(graphLine('move', 'transformations'))).toContain(
      'Give --after, --before or --new-chain.',
    );
    const both = graphLine('move', 'transformations', '--after', 'styles', '--before', 'options');
    expect(await wrong(both)).toBe(
      refusal(
        'move',
        '--before is wrong: give --after or --before, not both.',
        '  --before  The ID of the node to put it before, in the same stage or group. The ID of a stage that holds your own steps stands for the end of it: before-compile, after-compile, before-ingest or after-ingest.',
      ),
    );
  });

  it('stops on a step that keeps its place, a place in another stage, or next to the node itself', async () => {
    expect(await wrong(graphLine('move', 'styles', '--after', 'layouts'))).toContain(
      '"styles" keeps its place.',
    );
    expect(await wrong(graphLine('move', 'transformations', '--after', 'write'))).toContain(
      '"transformations" does not move to "join-and-write".',
    );
    expect(
      await wrong(graphLine('move', 'transformations', '--after', 'transformations')),
    ).toContain('"transformations" cannot move next to itself.');
  });
});

/** Adds a post node with `graph add-post`, and gives its stdout. */
const addPost = (...rest: string[]) => stdout(...graphLine('add-post', ...rest));

describe('graph add-post', () => {
  it('adds a post node to After Compile, with its tool, arguments, folder and environment', async () => {
    const line = graphLine('add-post', 'bin/prettier', '--folder', 'site');
    const out = await stdout(
      ...line,
      '--env',
      'MODE=ci',
      '--env=PATH=/bin:/usr/bin',
      '--stop-on-failure',
      'no',
      '--run-for',
      'all-files',
      '--shell',
      'yes',
      '--',
      '--write',
      '<output>',
    );
    expect(out).toBe('prettier\n');
    const graph = graphOnDisk();
    expect(afterCompile(graph).nodes.prettier).toEqual(
      postNode(path.resolve('bin/prettier'), {
        arguments: ['--write', '<output>'],
        folder: path.resolve('site'),
        environment: { MODE: 'ci', PATH: '/bin:/usr/bin' },
        runFor: 'all-files',
        shell: true,
        stopOnFailure: false,
      }),
    );
    expect(afterCompile(graph).wires).toEqual({});
  });

  it('refuses --shell and --stop-on-failure other than yes or no, as a schema words it, and exits 2', async () => {
    const line = graphLine('add-post', 'bin/prettier');
    expect(await wrong([...line, '--shell', 'maybe'])).toBe(
      '--shell takes yes or no, not maybe.\n\n' +
        '  --shell  Run the tool through /bin/sh -c: yes or no. The default is no. With yes, the tool and its arguments make one command line, so pipes and redirects work, and each placeholder fills in as one quoted word. The command stops on a placeholder in quotes of your own. On Windows, a node with yes does not run.\n\n' +
        'Run grim-tools graph add-post --help to see its arguments and options.\n',
    );
    expect(await wrong([...line, '--stop-on-failure', 'on'])).toBe(
      '--stop-on-failure takes yes or no, not on. The nearest value is no.\n\n' +
        '  --stop-on-failure  Stop the chain on a failure: yes or no. The default is yes. After a failure, only the post nodes on a branch for it run.\n\n' +
        'Run grim-tools graph add-post --help to see its arguments and options.\n',
    );
  });

  it('chains a second post node after the first, and branches a third off it', async () => {
    await stdout(...graphLine('add-post', '/bin/lint'));
    await stdout(...graphLine('add-post', '/bin/lint'));
    const branched = await stdout(
      ...graphLine('add-post', '/bin/report', '--after', 'lint', '--on', '7'),
    );
    expect(branched).toBe('report\n');
    const graph = graphOnDisk();
    expect(afterCompile(graph).wires).toEqual({
      'lint->lint-2': { from: 'lint', to: 'lint-2' },
      'lint->report': { from: 'lint', to: 'report', on: 7 },
    });
    const failed = graphLine('add-post', '/', '--after', 'lint-2', '--on', 'failure');
    expect(await stdout(...failed)).toBe('post\n');
  });

  it('asks for --after when After Compile ends at more than one node', async () => {
    const graph = await scrivenersGraph();
    afterCompile(graph).nodes = { a: postNode('/bin/a'), b: postNode('/bin/b') };
    graphIn('graph.json', graph);
    expect(await wrong(graphLine('add-post', '/bin/c'))).toContain(
      'After Compile ends at more than one node: "a", "b". Give the node to follow with --after, or start a chain with --new-chain.',
    );
  });

  it('stops on a post node after a step of the compile', async () => {
    const line = graphLine('add-post', '/bin/c', '--after', 'transformations');
    expect(await refused(ran(...line))).toContain(
      '"c" is in "fill-in-and-replace", which holds no such node.',
    );
  });

  it('refuses a wrong --on or --run-for, and --on with no --after, with exit 2', async () => {
    const wrongOn = refusal(
      'add-post',
      `--on is wrong: it takes success, failure, or an exit code from 0 to ${HIGHEST_EXIT_CODE}.`,
      onUsage('post node'),
    );
    for (const on of ['x', '256', '007']) {
      expect(await wrong(graphLine('add-post', '/bin/c', '--after', 'write', '--on', on))).toBe(
        wrongOn,
      );
    }
    expect(await wrong(graphLine('add-post', '/bin/c', '--on', 'success'))).toBe(
      refusal(
        'add-post',
        '--on is wrong: it needs --after, with the post node to branch from.',
        onUsage('post node'),
      ),
    );
    expect(await wrong(graphLine('add-post', '/bin/c', '--run-for', 'some'))).toBe(
      refusal(
        'add-post',
        `--run-for takes ${POST_RUNS.join(' or ')}, not some.`,
        '  --run-for  For a compile that writes several files: run the tool once for each file, or once with every file as an argument of its own. The default is each-file.',
      ),
    );
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it('stops on a wrong --env or --after', async () => {
    expect(await wrong(graphLine('add-post', '/bin/c', '--env', 'NOVALUE'))).toContain(
      '--env takes NAME=VALUE, not NOVALUE.',
    );
    expect(await wrong(graphLine('add-post', '/bin/c', '--env='))).toContain(
      '--env takes NAME=VALUE, not .',
    );
    expect(await wrong([...graphLine('add-post', '/bin/c'), '--env'])).toContain(
      '--env needs a value.',
    );
    expect(
      await wrong(graphLine('add-post', '/bin/c', '--after', 'nothing'), EXIT.notFound),
    ).toContain('no node with the ID "nothing"');
  });

  it('refuses words before -- past TOOL, and keeps the words after -- as the tool arguments', async () => {
    expect(await wrong(graphLine('add-post', '/bin/c', 'extra', '--', '--write'))).toBe(
      refusal(
        'add-post',
        'grim-tools graph add-post takes only PROJECT and TOOL, so it does not take extra. Leave out that word.',
        PROJECT_USAGE,
        POST_TOOL_USAGE,
      ),
    );
    expect(fs.existsSync(graphFile())).toBe(false);
    await stdout(...graphLine('add-post', '/bin/c'), '--', 'extra', '--write');
    expect(afterCompile(graphOnDisk()).nodes.c).toEqual(
      postNode('/bin/c', { arguments: ['extra', '--write'] }),
    );
  });

  it('takes no TOOL from the words after --, so a line with none stops as one that needs it', async () => {
    expect(await wrong([...graphLine('add-post'), '--', '/bin/c'])).toBe(
      refusal('add-post', 'grim-tools graph add-post needs TOOL.', POST_TOOL_USAGE),
    );
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it('refuses an empty TOOL or --folder, which names no path, with exit 2', async () => {
    expect(await wrong(graphLine('add-post', ''))).toBe(
      refusal('add-post', 'TOOL is wrong: it takes a path, not empty text.', POST_TOOL_USAGE),
    );
    expect(await wrong(graphLine('add-post', '/bin/c', '--folder', ''))).toBe(
      refusal(
        'add-post',
        '--folder is wrong: it takes a path, not empty text.',
        '  --folder  The folder that the tool runs in. The node keeps its full path.',
      ),
    );
  });

  it('chains scripts with no inputs, as a plain run of scripts after the compile', async () => {
    await stdout(...graphLine('add-post', '/bin/one.sh'));
    await stdout(...graphLine('add-post', '/bin/two.sh'));
    const { nodes, wires } = afterCompile(graphOnDisk());
    expect(nodes['two.sh']).toEqual(postNode('/bin/two.sh'));
    expect(wires['one.sh->two.sh']).toEqual({ from: 'one.sh', to: 'two.sh' });
  });

  it('builds Write, doprocessing, dopost, then a fork to the website and a Pandoc PDF', async () => {
    await addPost(
      '/bin/doprocessing.sh',
      '--input',
      'write',
      '--output-artifact',
      'processing.json',
    );
    await addPost('/bin/dopost.sh', '--input', 'doprocessing.sh', '--output', 'post/*.md');
    await addPost(
      '/bin/site.sh',
      '--after',
      'dopost.sh',
      '--on',
      'success',
      '--input',
      'dopost.sh',
    );
    await addPost(
      '/bin/pandoc',
      '--after',
      'dopost.sh',
      '--on',
      'success',
      '--input',
      'dopost.sh',
      '--pattern',
      'post/*.md',
      '--input-file',
      'cover.md',
      '--input-script=bin/sources.sh',
      '--output',
      '<$outputname>.pdf',
      '--run-for',
      'all-files',
    );
    const { nodes, wires } = afterCompile(graphOnDisk());
    expect(nodes['doprocessing.sh']).toEqual(
      postNode('/bin/doprocessing.sh', {
        inputs: [{ node: WRITE_NODE }],
        output: { artifact: 'processing.json' },
      }),
    );
    expect(nodes['dopost.sh']).toEqual(
      postNode('/bin/dopost.sh', {
        inputs: [{ node: 'doprocessing.sh' }],
        output: { files: ['post/*.md'] },
      }),
    );
    expect(nodes.pandoc).toEqual(
      postNode('/bin/pandoc', {
        inputs: [
          { node: 'dopost.sh', pattern: 'post/*.md' },
          { files: ['cover.md'] },
          { script: path.resolve('bin/sources.sh') },
        ],
        output: { files: ['<$outputname>.pdf'] },
        runFor: 'all-files',
      }),
    );
    const fork = Object.values(wires).filter(({ from }) => from === 'dopost.sh');
    expect(fork).toEqual(
      expect.arrayContaining([
        { from: 'dopost.sh', to: 'site.sh', on: 'success' },
        { from: 'dopost.sh', to: 'pandoc', on: 'success' },
      ]),
    );
    expect(fork).toHaveLength(2);
  });

  it('stops on an input that runs later or makes no artifact, and writes nothing', async () => {
    await stdout(...graphLine('add-post', '/bin/lint'));
    const stderr = await refused(ran(...graphLine('add-post', '/bin/c', '--input', 'lint')));
    expect(stderr).toContain(
      'The post node "c" takes the output of "lint", which makes no output artifact.',
    );
    const later = await refused(ran(...graphLine('add-post', '/bin/d', '--input', 'gone')));
    expect(later).toContain(
      'takes the output of "gone", which is no Write, post node or Make Project node',
    );
    const none = await refused(ran(...graphLine('add-post', '/bin/e'), '--input='));
    expect(none).toContain(
      'takes the output of "", which is no Write, post node or Make Project node',
    );
    expect(Object.keys(afterCompile(graphOnDisk()).nodes)).not.toContain('c');
  });

  it("takes any pattern on Write's output in a project with no TargetFile field", async () => {
    const project = await openProject(dir);
    removeCustomField(project, TARGET_FILE_FIELD);
    await saveProject(project);
    const graph = await scrivenersGraph();
    afterCompile(graph).nodes.c = postNode('/bin/c', {
      inputs: [{ node: WRITE_NODE, pattern: '*.md' }],
    });
    graphIn('graph.json', graph);
    expect((await ran('graph', 'show', dir, '--graph', graphFile())).stderr).toBe('');
  });

  it("warns of a pattern that matches none of Write's files when it prints the graph", async () => {
    const graph = await scrivenersGraph();
    afterCompile(graph).nodes.c = postNode('/bin/c', {
      inputs: [{ node: WRITE_NODE, pattern: 'api/*.md' }],
    });
    graphIn('graph.json', graph);
    const { stderr } = await ran('graph', 'show', dir, '--graph', graphFile());
    expect(stderr).toBe(
      'The post node "c" takes the files of "write" that match "api/*.md", which matches none of the files it makes.\n',
    );
  });

  it('stops on a misplaced --pattern, or both kinds of output', async () => {
    for (const line of [
      ['--pattern', '*.md'],
      ['--input-file', 'a.md', '--pattern', '*.md'],
      ['--input', 'write', '--pattern', ''],
      ['--input', 'write', '--pattern', 'a', '--pattern', 'b'],
    ]) {
      expect(await wrong(graphLine('add-post', '/bin/c', ...line))).toContain(
        '--pattern takes a name pattern, such as docs/*.md, and comes once after an --input.',
      );
    }
    expect(
      await wrong(graphLine('add-post', '/bin/c', '--output-artifact', 'a.json', '--output', 'b')),
    ).toBe(
      refusal(
        'add-post',
        '--output is wrong: give --output-artifact or --output, not both.',
        '  --output  A file that the tool makes, set by hand in place of an output artifact: a path or a name pattern under the output folder. <$outputname> in it is the path and name the compile saves to, without its extension. Give it once for each file.',
      ),
    );
  });
});

describe('graph add-pre', () => {
  it('adds a pre-process node to Before Compile, with its tool, arguments and output', async () => {
    const line = graphLine('add-pre', '/bin/fill.sh', '--output', 'notes.md');
    expect(await stdout(...line, '--', '<$outputfolder>')).toBe('fill.sh\n');
    const graph = graphOnDisk();
    expect(beforeCompile(graph).nodes['fill.sh']).toEqual(
      preNode('/bin/fill.sh', { arguments: ['<$outputfolder>'], output: { files: ['notes.md'] } }),
    );
    expect(beforeCompile(graph).wires).toEqual({
      'fill.sh->before-compile': { from: 'fill.sh', to: BEFORE_COMPILE },
    });
    expect(graph.ownOrder).toBe(false);
  });

  it('chains each new one before the compile, or puts it before or after another', async () => {
    await stdout(...graphLine('add-pre', '/bin/fetch.sh', '--output-artifact', 'fetched.json'));
    await stdout(...graphLine('add-pre', '/bin/fill.sh'));
    await stdout(...graphLine('add-pre', '/bin/first.sh', '--before', 'fetch.sh'));
    const tidy = graphLine('add-pre', '/bin/tidy.sh', '--after', 'fetch.sh');
    await stdout(...tidy, '--input', 'fetch.sh', '--pattern', '*.md');
    const { nodes, wires } = beforeCompile(graphOnDisk());
    const chained = Object.keys(wires).filter((id) => id.includes('.sh'));
    expect(chained.toSorted()).toEqual([
      'fetch.sh->tidy.sh',
      'fill.sh->before-compile',
      'first.sh->fetch.sh',
      'tidy.sh->fill.sh',
    ]);
    expect(nodes['tidy.sh']).toEqual(
      preNode('/bin/tidy.sh', { inputs: [{ node: 'fetch.sh', pattern: '*.md' }] }),
    );
  });

  it('branches a pre-process node off another, on success, failure or an exit code', async () => {
    await stdout(...graphLine('add-pre', '/bin/fetch.sh'));
    const report = graphLine('add-pre', '/bin/report.sh', '--after', 'fetch.sh', '--on', 'failure');
    expect(await stdout(...report)).toBe('report.sh\n');
    await stdout(...graphLine('add-pre', '/bin/retry.sh', '--after', 'fetch.sh', '--on', '75'));
    const { wires } = beforeCompile(graphOnDisk());
    expect(Object.values(wires).filter(({ from }) => from === 'fetch.sh')).toEqual([
      { from: 'fetch.sh', to: BEFORE_COMPILE },
      { from: 'fetch.sh', to: 'report.sh', on: 'failure' },
      { from: 'fetch.sh', to: 'retry.sh', on: 75 },
    ]);
  });

  it('stops on --on without --after, and on a branch from a step of the compile', async () => {
    const noAfter = refusal(
      'add-pre',
      '--on is wrong: it needs --after, with the pre-process node to branch from.',
      onUsage('pre-process node'),
    );
    expect(await wrong(graphLine('add-pre', '/bin/a', '--on', 'success'))).toBe(noAfter);
    const before = graphLine('add-pre', '/bin/a', '--before', 'project', '--on', 'failure');
    expect(await wrong(before)).toBe(noAfter);
    expect(await wrong(graphLine('add-pre', '/bin/a', '--after', 'project', '--on', 'x'))).toBe(
      refusal(
        'add-pre',
        `--on is wrong: it takes success, failure, or an exit code from 0 to ${HIGHEST_EXIT_CODE}.`,
        onUsage('pre-process node'),
      ),
    );
    const off = await refused(
      ran(...graphLine('add-pre', '/bin/a', '--after', 'project', '--on', '1')),
    );
    expect(off).toContain(
      'only a wire between two nodes of After Compile, or from one pre-process node',
    );
    expect(off).toContain('"a" is in "the graph", which holds no such node.');
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it('stops on a wrong place, and on a place or an input that breaks the chain', async () => {
    const both = graphLine('add-pre', '/bin/a', '--before', 'source', '--after', 'source');
    expect(await wrong(both)).toBe(
      refusal(
        'add-pre',
        '--after is wrong: give --before or --after, not both.',
        '  --after  The ID of a pre-process node that the node goes after.',
      ),
    );
    const nowhere = graphLine('add-pre', '/bin/a', '--before', 'nothing');
    expect(await wrong(nowhere, EXIT.notFound)).toContain('no node with the ID "nothing"');
    const late = await refused(ran(...graphLine('add-pre', '/bin/a', '--after', 'placeholders')));
    expect(late).toContain('"a" is in "fill-in-and-replace", which holds no such node.');
    const takes = await refused(ran(...graphLine('add-pre', '/bin/a', '--input', WRITE_NODE)));
    expect(takes).toContain(
      'The pre-process node "a" takes the output of "write", which is no pre-process node that runs before it.',
    );
    expect(fs.existsSync(graphFile())).toBe(false);
  });
});

describe('graph command lines', () => {
  it('refuse more words than each command takes, before the project opens, with exit 2', async () => {
    const lines: [string[], string][] = [
      [
        ['show', 'one', 'two'],
        refusal(
          'show',
          'grim-tools graph show takes only PROJECT, so it does not take one and two. Leave out those words.',
          PROJECT_USAGE,
        ),
      ],
      [
        ['set', 'changed.json', 'more.json'],
        refusal(
          'set',
          'grim-tools graph set takes only PROJECT and CHANGED, so it does not take more.json. Leave out that word.',
          PROJECT_USAGE,
          '  CHANGED  A JSON file with the whole changed graph, in the form that graph show prints. It holds no settings of the steps that the project keeps.',
        ),
      ],
      [
        ['bypass', 'transformations', 'styles'],
        refusal(
          'bypass',
          'grim-tools graph bypass takes only PROJECT and NODE, so it does not take styles. Leave out that word.',
          PROJECT_USAGE,
          nodeUsage('the node'),
        ),
      ],
      [
        ['script', 'project', '/bin/fill', 'more', '--', '--all'],
        refusal(
          'script',
          'grim-tools graph script takes only PROJECT, NODE, and TOOL, so it does not take more. Leave out that word.',
          PROJECT_USAGE,
          nodeUsage('the step'),
          "  TOOL  The script that stands in for the step. The node keeps its full path. Give its arguments after --. The script reads the step's input as JSON on stdin, and prints the step's output as JSON on stdout. Leave it out with --undo.",
        ),
      ],
      [
        ['move', 'transformations', 'styles', '--after', 'styles'],
        refusal(
          'move',
          'grim-tools graph move takes only PROJECT and NODE, so it does not take styles. Leave out that word.',
          PROJECT_USAGE,
          nodeUsage('the node to move'),
        ),
      ],
      [
        ['add-pre', '/bin/a', 'x', 'y', '--', 'z'],
        refusal(
          'add-pre',
          'grim-tools graph add-pre takes only PROJECT and TOOL, so it does not take x and y. Leave out those words.',
          PROJECT_USAGE,
          '  TOOL  The tool that the pre-process node runs before the compile. The tool can change the project. The node keeps its full path. Give its arguments after --. In them, <$inputfile> is a file that the pre-process node takes, and goes at the end when they leave it out. With no files to take, an argument that holds it drops out. <$outputname> is the path and name the compile saves to, without its extension. <$outputfolder> is the output folder. <$projectpath> is the full path of the .scriv, or of its copy where the command works on one. <$grimspecfolder> is the full path of the .grimspec, or of a folder with a copy of its scripts folder where the command works on copies.',
        ),
      ],
    ];
    for (const [[command, ...rest], message] of lines) {
      const line = ['graph', command!, path.join(dir, 'Missing.scriv'), ...rest];
      expect(await wrong(line)).toBe(message);
    }
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it('refuse an empty --graph, which names no file, with exit 2', async () => {
    expect(await wrong(['graph', 'show', dir, '--graph', ''])).toBe(
      refusal(
        'show',
        '--graph is wrong: it takes a path, not empty text.',
        `  --graph  The compile graph's file. Without it, a command on a project with a .grimspec uses the ${COMPILE_GRAPH_FILE} at the top of the .grimspec. When there is no such file, the command prints Scrivener's graph for the project.`,
      ),
    );
  });
});

/** A .grimspec beside the test's project, with a copy of the project at its top. */
function grimSpecOfProject() {
  const grimspec = path.join(path.dirname(dir), 'Docs.grimspec');
  const scriv = path.join(grimspec, path.basename(dir));
  writeProject(scriv);
  return { grimspec, scriv, file: path.join(grimspec, COMPILE_GRAPH_FILE) };
}

describe('graph commands on a .grimspec', () => {
  it('keep the graph in the grimspec.compile-graph.json at the top of the .grimspec', async () => {
    const { grimspec, scriv, file } = grimSpecOfProject();
    const scrivener = writeGraph(await scrivenerGraph(await readModel(scriv)));
    expect(await stdout('graph', 'show', grimspec)).toBe(scrivener);
    const { stdout: out } = await ran('graph', 'bypass', grimspec, 'transformations');
    expect(out).toBe(`${file}\n`);
    const kept = fs.readFileSync(file, 'utf8');
    expect(writeGraph(readGraph(kept))).toBe(kept);
    expect(filledIn(readGraph(kept)).nodes.transformations!.bypassed).toBe(true);
    expect(await stdout('graph', 'show', grimspec)).toBe(kept);
  });

  it('stop a change to a .scriv on its own that gives no --graph, and write nothing', async () => {
    expect(await wrong(['graph', 'bypass', dir, 'transformations'])).toContain(
      `Give --graph with the graph's file, or --grimspec with the .grimspec beside the .scriv, which keeps it in grimspec.compile-graph.json. A .scriv with no .grimspec keeps no compile graph. ${FOUR_CHOICES}`,
    );
    expect(fs.existsSync(graphFile())).toBe(false);
  });

  it('keep the graph of a .scriv in the .grimspec beside it, which --grimspec names', async () => {
    const grimspec = path.join(path.dirname(dir), 'Beside.grimspec');
    const list = JSON.stringify({ scriv: [{ relative: `../${path.basename(dir)}` }] });
    writeFiles([[path.join(grimspec, 'grimspec.scriv.json'), list]]);
    const line = ['graph', 'bypass', dir, 'transformations', '--grimspec', grimspec];
    const file = path.join(grimspec, COMPILE_GRAPH_FILE);
    expect(await stdout(...line)).toBe(`${file}\n`);
    expect(await stdout('graph', 'show', grimspec)).toBe(fs.readFileSync(file, 'utf8'));
  });
});

/** The command line of a compile of a project to one file, on stdout. */
const compileLine = (project: string) => ['project', 'compile', project, '--one-file'];

const exportLine = (project: string) => [
  'item',
  'export',
  project,
  'id:INTRO',
  '-o',
  path.join(path.dirname(project), 'intro'),
];

describe('project compile of a .grimspec', () => {
  it("compiles as its .scriv does, while its graph runs Scrivener's order with each step on", async () => {
    const { grimspec, scriv } = grimSpecOfProject();
    const alone = await stdout(...compileLine(scriv));
    expect(alone).toContain('Hello "world"');
    expect(await stdout(...compileLine(grimspec))).toBe(alone);
    await stdout('graph', 'add-post', grimspec, '/usr/local/bin/lint');
    await stdout('graph', 'bypass', grimspec, 'transformations');
    await stdout('graph', 'bypass', grimspec, 'transformations', '--undo');
    expect(await stdout(...compileLine(grimspec))).toBe(alone);
  });

  it("compiles in the graph's own order, and skips a bypassed step", async () => {
    const { grimspec } = grimSpecOfProject();
    await stdout('graph', 'bypass', grimspec, 'transformations');
    await stdout(
      'graph',
      'move',
      grimspec,
      'format-replacements',
      '--before',
      'project-replacements',
    );
    const { stdout: out, stderr } = await ran(...compileLine(grimspec));
    expect(stderr).toBe('');
    expect(out).toContain('Hello “world” — fine… – it’s');
  });

  it('refuses to bypass Write, and stops on a graph file that bypasses it', async () => {
    const { grimspec, file } = grimSpecOfProject();
    expect(await refused(ran('graph', 'bypass', grimspec, 'write'))).toContain(
      '"write" is skipped, but its step always runs. Turn it on.',
    );
    const graph = await scrivenersGraph();
    graph.nodes.settings.nodes['join-and-write'].nodes.write.bypassed = true;
    fs.writeFileSync(file, writeGraph(graph));
    const stderr = await refused(ran(...compileLine(grimspec)));
    expect(stderr).toContain(`The compile graph in ${file} has these faults:`);
    expect(stderr).toContain('"write" is skipped');
  });

  it('stops an export, which runs no tool, at a script in place of a step', async () => {
    const { grimspec } = grimSpecOfProject();
    await stdout('graph', 'script', grimspec, 'transformations', '/usr/local/bin/tidy');
    expect(await refused(ran(...exportLine(grimspec)))).toContain(
      'The compile graph puts a script in place of the step "transformations". This compile has no output from the script, which only project compile and project uncompile run.',
    );
  });

  it('stops an export at a pre-process node, which project compile passes once it is off', async () => {
    const { grimspec, scriv } = grimSpecOfProject();
    const alone = await stdout(...compileLine(scriv));
    expect(alone).toContain('Hello "world"');
    await stdout('graph', 'add-pre', grimspec, '/usr/local/bin/fill');
    expect(await refused(ran(...exportLine(grimspec)))).toContain(
      'The compile graph runs these pre-process nodes in Before Compile: "fill". This compile has no run of them, which only project compile and project uncompile run.',
    );
    await stdout('graph', 'bypass', grimspec, 'fill');
    expect(await stdout(...compileLine(grimspec))).toBe(alone);
  });

  it('stops on a graph file with faults', async () => {
    const { grimspec, file } = grimSpecOfProject();
    const graph = await scrivenersGraph();
    graph.display = 'nowhere';
    fs.writeFileSync(file, writeGraph(graph));
    const stderr = await refused(ran(...compileLine(grimspec)));
    expect(stderr).toContain(`The compile graph in ${file} has these faults:`);
    expect(stderr).toContain('The display flag names "nowhere", which is no node.');
  });
});

/** The values of an option that repeats, each at its place on the command line. */
const at = (...given: [string, number][]) => given.map(([value, place]) => ({ value, at: place }));

describe('the input of graph script, graph add-post and graph add-pre', () => {
  it("graph script takes the tool's arguments and environment from its input", () => {
    const input = z.object(scriptInput).parse({
      node: 'project',
      tool: '/usr/local/bin/fill',
      env: at(['MODE=full', 1]),
      [TOOL_ARGUMENTS]: ['--fast'],
    });
    expect(scriptOf(input)).toEqual({
      tool: '/usr/local/bin/fill',
      arguments: ['--fast'],
      environment: { MODE: 'full' },
      shell: false,
    });
  });

  it.each([
    ['add-post', addPostInput],
    ['add-pre', addPreInput],
  ])(
    "graph %s takes the tool's arguments, environment, inputs and outputs from its input, in command-line order",
    (_command, schema) => {
      const input = z.object(schema).parse({
        tool: '/usr/local/bin/pandoc',
        env: at(['LANG=en', 0]),
        'input-script': at(['/usr/local/bin/list', 6]),
        input: at(['write', 2]),
        pattern: at(['docs/*.md', 4]),
        'input-file': at(['notes.md', 8]),
        output: at(['out.pdf', 10]),
        [TOOL_ARGUMENTS]: ['-o', 'out.pdf'],
      });
      expect(scriptNodeSettings(input)).toEqual({
        tool: '/usr/local/bin/pandoc',
        arguments: ['-o', 'out.pdf'],
        environment: { LANG: 'en' },
        shell: false,
        runFor: 'each-file',
        stopOnFailure: true,
        inputs: [
          { node: 'write', pattern: 'docs/*.md' },
          { script: '/usr/local/bin/list' },
          { files: ['notes.md'] },
        ],
        output: { files: ['out.pdf'] },
      });
    },
  );
});

/** A graph with two nodes that have a placeholder in quotes. */
async function twoFaults() {
  const graph = await scrivenersGraph();
  const quoted = { arguments: ['"<$inputfile>"'], shell: true };
  afterCompile(graph).nodes = { a: postNode('/bin/a', quoted), b: postNode('/bin/b', quoted) };
  graphIn('graph.json', graph);
}

describe('a change of a graph that has faults', () => {
  it.each(['bypass', 'remove'])(
    'goes through where it adds none, one node at a time: %s',
    async (command) => {
      await twoFaults();
      const first = await ran(...graphLine(command, 'a'));
      expect(first.exit).toBe(EXIT.done);
      expect(first.stderr).toContain('The graph had this fault before');
      expect(first.stderr).toContain('The command line of "b"');
      expect(await ran(...graphLine(command, 'b'))).toMatchObject({ stderr: '', exit: EXIT.done });
    },
  );

  it('stops where it adds one', async () => {
    await twoFaults();
    await ran(...graphLine('bypass', 'a'));
    const stderr = await refused(ran(...graphLine('bypass', 'a', '--undo')));
    expect(stderr).toContain('The command line of "a"');
    expect(stderr).not.toContain('"b"');
  });

  it('stops where it makes the graph too large', async () => {
    const graph = await scrivenersGraph();
    const held = everyNode(graph).length;
    afterCompile(graph).nodes = Object.fromEntries(
      Array.from({ length: MOST_NODES - held }, (_, place) => [`n${place}`, postNode('/bin/a')]),
    );
    graphIn('graph.json', graph);
    const before = fs.readFileSync(graphFile(), 'utf8');
    const line = ['graph', 'add-post', dir, '/bin/b', '--new-chain', '--graph', graphFile()];
    expect(await refused(ran(...line))).toContain(`holds more than ${MOST_NODES} nodes`);
    expect(fs.readFileSync(graphFile(), 'utf8')).toBe(before);
  });
});

describe('two commands that change one graph at once', () => {
  it.each([
    ['bypass', () => ['transformations']],
    ['set', (changed: string) => [changed]],
  ])(
    'graph %s stops where the file changed after its read, and keeps that change',
    async (name, given) => {
      const graph = await scrivenersGraph();
      graphIn('graph.json', graph);
      const other = writeGraph(bypassNode(graph, 'styles', true));
      const changed = graphIn('changed.json', graph);
      const readFile = disk.readFile.bind(disk);
      const putBack = () => Object.assign(disk, { readFile });
      onTestFinished(() => void putBack());
      Object.assign(disk, {
        readFile: async (...asked: unknown[]) => {
          const held: unknown = await Reflect.apply(readFile, disk, asked);
          if (asked[0] === graphFile()) {
            putBack();
            fs.writeFileSync(graphFile(), other);
          }
          return held;
        },
      });
      const told = await refused(
        ran('graph', name, dir, ...given(changed), '--graph', graphFile()),
      );
      expect(told).toContain(
        `${graphFile()} changed after the command read it, so the command wrote nothing. Run the command again.`,
      );
      expect(fs.readFileSync(graphFile(), 'utf8')).toBe(other);
    },
  );
});
