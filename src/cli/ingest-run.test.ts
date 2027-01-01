import * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { flatten, openProject, readModel, saveProject } from 'scriv-tools';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { ran, refused } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { disk } from '@magicians/filesystem/disk';
import { chain, ingestScript, nodeOf, post, pre } from '../../test/graphs.ts';
import { noTools, tools } from '../../test/tool-process.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';
import { AFTER_INGEST, BEFORE_INGEST, ROUND_TRIP } from '../graph/levels.ts';
import { scrivenerGraph, WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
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

afterEach(noTools);

/** The steps of the two stages, and the settings of Check the round trip. */
interface Around {
  before?: Record<string, ReturnType<typeof ingestScript>>;
  after?: Record<string, ReturnType<typeof ingestScript>>;
  check?: NodeSettings<typeof ROUND_TRIP>;
  change?: (graph: CompileGraph) => void;
}

/** A project with these steps around its ingest, and a folder with one new file to take in. */
async function around({ before = {}, after = {}, check = {}, change = () => {} }: Around) {
  const top = newFolder();
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const docs = path.join(top, 'docs');
  writeFiles([[path.join(docs, 'new.md'), 'Words.\n']]);
  const graph = withIngestSettings(await scrivenerGraph(await readModel(scriv)), {
    rules: { all: { match: 'path', pattern: '*.md', sectionType: 'T-HEADING' } },
  });
  Object.assign(graph.nodes[BEFORE_INGEST], {
    nodes: before,
    wires: chain(...Object.keys(before)),
  });
  const stage = graph.nodes[AFTER_INGEST];
  Object.assign(stage.nodes, after);
  Object.assign(stage.nodes[ROUND_TRIP]!, { settings: check });
  stage.wires = chain(...Object.keys(after), ROUND_TRIP);
  change(graph);
  fs.writeFileSync(path.join(grimspec, COMPILE_GRAPH_FILE), writeGraph(graph));
  const line = ['item', 'ingest', grimspec, 'id:PART', docs, '--allow-tools'];
  const titles = async () => flatten((await openProject(scriv)).binder).map(({ title }) => title);
  return { scriv, docs, line, titles };
}

const OFF = { compileAgain: false };

/** Gives a project a folder outside its Draft, which its compile writes nothing of. */
function addResearch(scriv: string): void {
  const file = path.join(
    scriv,
    fs.readdirSync(scriv).find((each) => each.endsWith('.scrivx'))!,
  );
  const at = '2026-10-31 01:13:04 -0400';
  const item = `<BinderItem UUID="RESEARCH" Type="ResearchFolder" Created="${at}" Modified="${at}"><Title>Research</Title></BinderItem>`;
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, text.replace('</Binder>', `${item}</Binder>`));
}

describe('item ingest with steps around it', () => {
  it('runs the steps of Before ingest first, and those of After ingest on the saved project', async () => {
    const { scriv, docs, line, titles } = await around({
      before: { fetch: ingestScript('/bin/fetch', { arguments: ['<$outputfolder>'] }) },
      after: { mend: ingestScript('/bin/mend', { arguments: ['<$projectpath>'] }) },
      check: OFF,
    });
    const given: string[][] = [];
    const saved: boolean[] = [];
    tools.held = {
      '/bin/fetch': (args) => {
        given.push(args);
        fs.writeFileSync(path.join(args[0]!, 'fetched.md'), 'More.\n');
        return {};
      },
      '/bin/mend': (args) => {
        given.push(args);
        const scrivx = fs.readdirSync(scriv).find((file) => file.endsWith('.scrivx'))!;
        saved.push(fs.readFileSync(path.join(scriv, scrivx), 'utf8').includes('fetched'));
        return {};
      },
    };
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(tools.ran).toEqual(['/bin/fetch', '/bin/mend']);
    expect(given).toEqual([[docs], [scriv]]);
    expect(saved).toEqual([true]);
    expect(await titles()).toEqual(expect.arrayContaining(['new', 'fetched']));
  });

  it('gives a step the .grimspec, and runs none where its scripts folder is a link', async () => {
    const script = { arguments: ['<$grimspecfolder>/scripts/4EF6'] };
    const { scriv, docs, line, titles } = await around({
      before: { fetch: ingestScript('/bin/fetch', script) },
      after: { mend: ingestScript('/bin/mend', script) },
      check: OFF,
    });
    const given: string[][] = [];
    const takes = (args: string[]) => {
      given.push(args);
      return {};
    };
    tools.held = { '/bin/fetch': takes, '/bin/mend': takes };
    expect((await ran(...line)).exit).toBe(EXIT.done);
    const scripts = path.join(path.dirname(scriv), 'scripts');
    expect(given).toEqual([[path.join(scripts, '4EF6')], [path.join(scripts, '4EF6')]]);
    fs.symlinkSync(path.dirname(scriv), scripts);
    fs.writeFileSync(path.join(docs, 'more.md'), 'More.\n');
    expect(await refused(ran(...line))).toContain(`because ${scripts} is a link`);
    expect(given).toHaveLength(2);
    expect(await titles()).not.toContain('more');
  });

  it('takes nothing in where a step fails, but goes past one that does not stop on a failure', async () => {
    tools.held = { '/bin/fetch': () => ({ err: 'It broke.', exit: 2 }) };
    const stops = await around({ before: { fetch: ingestScript('/bin/fetch') }, check: OFF });
    expect(await refused(ran(...stops.line))).toContain(
      'The ingest stopped, because the tool of "fetch", /bin/fetch, failed. The project and the folder may hold what the tools changed. It printed:\nIt broke.',
    );
    expect(await stops.titles()).not.toContain('new');
    const goes = await around({
      before: { fetch: ingestScript('/bin/fetch', { stopOnFailure: false }) },
      check: OFF,
    });
    const told = await ran(...goes.line);
    expect(told.exit).toBe(EXIT.done);
    expect(told.stderr).toContain(
      'The tool of "fetch", /bin/fetch, failed, and the ingest went on. It printed:\nIt broke.\n',
    );
    expect(await goes.titles()).toContain('new');
  });

  it('says that Check the round trip is missing where a tool has its ID, and runs nothing', async () => {
    const { line, titles } = await around({
      change: ({ nodes }) => {
        Object.assign(nodes[AFTER_INGEST].nodes, { [ROUND_TRIP]: ingestScript('/bin/mend') });
      },
    });
    expect(await refused(ran(...line))).toContain(
      `"after-ingest" has no "${ROUND_TRIP}", which it always holds.`,
    );
    expect(tools.ran).toEqual([]);
    expect(await titles()).not.toContain('new');
  });

  it('runs no step with --dry-run, and says so', async () => {
    const { line } = await around({ before: { fetch: ingestScript('/bin/fetch') } });
    const { stderr, exit } = await ran(...line, '--dry-run');
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(
      `With --dry-run, the command runs no tool of the project. It left out:
  "fetch", step of Before ingest
    Left out: /bin/fetch
So the command does not know what these tools change in the project and in the files.`,
    );
    expect(tools.ran).toEqual([]);
  });

  it('refuses a project that Scrivener has open, before any step runs', async () => {
    const { scriv, line } = await around({ before: { fetch: ingestScript('/bin/fetch') } });
    fs.writeFileSync(path.join(scriv, 'Files', 'user.lock'), '');
    expect(await refused(ran(...line))).toContain(`Scrivener has ${scriv} open`);
    expect(tools.ran).toEqual([]);
  });

  it('ends on Ctrl+C, and takes nothing in', async () => {
    const { line, titles } = await around({ before: { fetch: ingestScript('/bin/fetch') } });
    vi.spyOn(process, 'kill').mockReturnValue(true);
    const listening = process.listenerCount('SIGINT');
    tools.held = {
      '/bin/fetch': (_args, _input, child) => {
        process.listeners('SIGINT').at(-1)!('SIGINT');
        child.closeWith('', '', 0);
      },
    };
    expect(await refused(ran(...line))).toContain('a stop ended the run of the tools');
    expect(await titles()).not.toContain('new');
    expect(process.listenerCount('SIGINT')).toBe(listening);
  });
});

/** Puts a pre-process node in a graph, which runs this tool on the project. */
function withPre(graph: CompileGraph, args = ['<$projectpath>']): void {
  Object.assign(graph.nodes['before-compile'], {
    nodes: { fill: pre('/bin/fill', { arguments: args }) },
    wires: chain('fill', 'before-compile'),
  });
}

describe('what item ingest checks before its first step', () => {
  const before = { fetch: ingestScript('/bin/fetch') };

  it('stops on a selector or a field that is not there, and runs no step', async () => {
    const { scriv, docs, line } = await around({ before });
    tools.held = { '/bin/fetch': () => ({}) };
    const other = ['item', 'ingest', scriv, 'id:NOPE', docs];
    expect(await refused(ran(...other), EXIT.notFound)).toContain('NOPE');
    expect(await refused(ran(...line, '--field', 'nope'), EXIT.notFound)).toContain(
      'There is no custom field with the ID "nope".',
    );
    expect(tools.ran).toEqual([]);
  });

  it.each<[string, (graph: CompileGraph) => void, string]>([
    [
      'bypasses a step that the compile needs',
      (graph) => void Object.assign(nodeOf(graph, WRITE_NODE), { bypassed: true }),
      '"write" is skipped, but its step always runs. Turn it on.',
    ],
    ['leads a tool to the real project', (graph) => withPre(graph, ['/']), '"fill" leads to'],
  ])('stops on a graph that %s, and runs no step', async (_, change, why) => {
    const { line, titles } = await around({ before, change });
    tools.held = { '/bin/fetch': () => ({}) };
    expect(await refused(ran(...line))).toContain(why);
    expect(tools.ran).toEqual([]);
    expect(await titles()).not.toContain('new');
  });

  it('says what a step before it may have changed where the compile of the ingest fails', async () => {
    const { line, titles } = await around({ before, change: withPre });
    tools.held = { '/bin/fetch': () => ({}), '/bin/fill': () => ({ err: 'It broke.', exit: 2 }) };
    expect(await refused(ran(...line))).toContain(
      'The ingest stopped, because the tool of "fill", /bin/fill, failed. The project and the folder may hold what the tools changed. It printed:\nIt broke.',
    );
    expect(await titles()).not.toContain('new');
  });

  it('runs a pre-process node on a copy for the compile of the ingest', async () => {
    const { scriv, line, titles } = await around({
      before,
      check: { compileAgain: false },
      change: withPre,
    });
    const given: string[] = [];
    tools.held = {
      '/bin/fetch': () => ({}),
      '/bin/fill': ([copy]) => {
        given.push(copy!);
        fs.writeFileSync(path.join(copy!, 'Files', 'Data', 'INTRO', 'content.rtf'), '{\\rtf1 No}');
        return {};
      },
    };
    const page = path.join(scriv, 'Files', 'Data', 'INTRO', 'content.rtf');
    const text = fs.readFileSync(page, 'latin1');
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(tools.ran).toEqual(['/bin/fetch', '/bin/fill']);
    expect(given[0]).toContain('/uncompile/');
    expect(fs.readFileSync(page, 'latin1')).toBe(text);
    expect(await titles()).toContain('new');
  });
});

describe('a record that item ingest can not write', () => {
  it('fails the command, once the steps of After ingest ran', async () => {
    const { line, titles } = await around({
      after: { mend: ingestScript('/bin/mend') },
      check: OFF,
    });
    tools.held = { '/bin/mend': () => ({}) };
    const rename = disk.rename.bind(disk);
    const spied = vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
      if (to.endsWith(WRITTEN_FILES)) {
        throw new Error('EACCES: permission denied');
      }
      await rename(from, to);
    });
    const told = await refused(ran(...line));
    spied.mockRestore();
    expect(told).toContain('The project could not keep a record of the files that came in');
    expect(told).toContain('EACCES: permission denied');
    expect(tools.ran).toEqual(['/bin/mend']);
    expect(await titles()).toContain('new');
  });
});

describe('a stop of item ingest', () => {
  it('says that the ingest is saved where it comes in the save, and runs no step after it', async () => {
    const { line, titles } = await around({ after: { mend: ingestScript('/bin/mend') } });
    tools.held = { '/bin/mend': () => ({}) };
    const rename = disk.rename.bind(disk);
    const spied = vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
      process.listeners('SIGINT').at(-1)?.('SIGINT');
      await rename(from, to);
    });
    const told = await refused(ran(...line));
    spied.mockRestore();
    expect(told).toContain(
      'The ingest is saved. A stop ended the command before the steps of After ingest ran.',
    );
    expect(await titles()).toContain('new');
    expect(tools.ran).toEqual([]);
  });

  it('saves nothing where it comes while the ingest reads the files', async () => {
    const { line, titles } = await around({
      before: { fetch: ingestScript('/bin/fetch') },
      after: { mend: ingestScript('/bin/mend') },
    });
    tools.held = { '/bin/fetch': () => ({}), '/bin/mend': () => ({}) };
    const stat = disk.stat.bind(disk);
    const spied = vi.spyOn(disk, 'stat').mockImplementation(async (at) => {
      if (at.endsWith('/new.md')) {
        process.listeners('SIGINT').at(-1)?.('SIGINT');
      }
      return await stat(at);
    });
    const told = await refused(ran(...line));
    spied.mockRestore();
    expect(told).toContain('The ingest stopped, because a stop ended the command.');
    expect(await titles()).not.toContain('new');
    expect(tools.ran).toEqual(['/bin/fetch']);
  });
});

/** Puts a tool after Write in a graph, which takes each of its files. */
function withFormat(graph: CompileGraph): void {
  const nodes = { a: post('/bin/format', { inputs: [{ node: WRITE_NODE }] }) };
  Object.assign(graph.nodes['after-compile'], { nodes, wires: {} });
}

describe('item ingest into a project whose filter goes by the current selection', () => {
  it('stops before it saves, and says what to do', async () => {
    const { scriv, line, titles } = await around({});
    const file = path.join(scriv, 'Settings', 'compile.xml');
    const filter = '<Filter State="On" Exclude="No" Type="CurrentSelection"/>';
    const changed = fs
      .readFileSync(file, 'utf8')
      .replace(/<Filter[^>]*?(?:\/>|>[^]*?<\/Filter>)/, filter);
    expect(changed).toContain(filter);
    fs.writeFileSync(file, changed);
    const told = await refused(ran(...line));
    expect(told).toContain('“Filter: Documents in Current Selection” (Contents tab, Filter)');
    expect(told).toContain('Take the changes into the project by hand.');
    expect(await titles()).not.toContain('new');
  });
});

/** A project with steps around its ingest, whose folder also has a list, which a style of the compile format writes too. */
async function withList(check: NodeSettings<typeof ROUND_TRIP> = {}) {
  const all = await around({ check });
  const formats = path.join(all.scriv, 'Settings', 'Compile Formats');
  const format = path.join(formats, fs.readdirSync(formats)[0]!);
  fs.writeFileSync(format, fs.readFileSync(format, 'utf8').replace('[| ]', '[* ]'));
  writeFiles([[path.join(all.docs, 'list.md'), '* one\n* two\n']]);
  return all;
}

describe('item ingest of a file with a place that reads in two ways', () => {
  const OUT = /list\.md: line 1, .+ So the file stays out\. .+--reading (\w+)=list/;

  it('leaves the file out, says why, and runs nothing after the ingest', async () => {
    const { line, titles } = await withList();
    const { stderr, exit } = await ran(...line, '--no-input');
    expect(stderr).toMatch(OUT);
    expect(stderr).toContain('The ingest left out a change, so Check the round trip did not run.');
    expect(exit).toBe(EXIT.failed);
    expect(await titles()).toContain('new');
    expect(await titles()).not.toContain('list');
  });

  it('compares no file that stays out, in the check before the save', async () => {
    const { line, titles } = await withList({ stopBeforeSave: true });
    const { stderr, exit } = await ran(...line, '--no-input');
    expect(exit).toBe(EXIT.difference);
    expect(stderr).toContain('because 1 file differs from its compile.');
    expect(stderr).toContain('new.md differs');
    expect(await titles()).not.toContain('new');
  });

  it('takes the file in by the reading that it is given, and checks its round trip', async () => {
    const { line, titles } = await withList();
    const dry = await ran(...line, '--dry-run');
    const [, id] = OUT.exec(`${dry.stdout}${dry.stderr}`)!;
    const { stderr } = await ran(...line, '--reading', `${id}=style`);
    expect(stderr).not.toContain('stays out');
    expect(stderr).toContain('list.md differs from the compile of the project');
    expect(await titles()).toContain('list');
  });
});

describe('Check the round trip of item ingest', () => {
  /** The first line where a file differs from the compile. */
  const DIFFERS =
    /new\.md differs from the compile of the project at line \d+:\n {2}came in: .*\n {2}compile: .*\n/;

  it('shows each file that differs from the compile after the ingest, which stays saved', async () => {
    const { line, titles } = await around({});
    const { stderr, exit } = await ran(...line);
    expect(stderr).toMatch(DIFFERS);
    expect(stderr).toContain(
      'The ingest is saved, but 1 file differs from the compile of the project.',
    );
    expect(exit).toBe(EXIT.difference);
    expect(await titles()).toContain('new');
  });

  it('asks the disk of an image outside the project for an answer, in a process of its own', async () => {
    const { scriv, line } = await around({});
    const page = path.join(scriv, 'Files', 'Data', 'INTRO', 'content.rtf');
    const link = String.raw`\{$SCRImageLink[w:1;h:1]=/far/gone.png\}`;
    fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/\}\s*$/, `${link}}`));
    const started = vi.spyOn(childProcess, 'execFile');
    onTestFinished(() => started.mockRestore());
    await ran(...line);
    // The save looks for the image in a process too, and reads none of it.
    const reads = started.mock.calls.filter(
      ([program, script]) => program === process.execPath && String(script).includes('held.read'),
    );
    expect(reads).toHaveLength(1);
  });

  it.each([
    ['a first ingest', false],
    ['a second one', true],
    ['an ingest that a difference stops before its save', false],
  ])('names a file that only wraps apart, and is done: %s', async (name, isAgain) => {
    const check = { stopBeforeSave: name.includes('before its save') };
    const { scriv, docs, line, titles } = await around({ check });
    const format = path.join(scriv, 'Settings', 'Compile Formats', 'Fixture Format.scrformat');
    const written = fs.readFileSync(format, 'utf8');
    fs.writeFileSync(
      format,
      written
        .replace('[<$title>]\\\n', '')
        .replace('<PlainTextConversion State="Off">', '<PlainTextConversion State="On">'),
    );
    fs.writeFileSync(path.join(docs, 'new.md'), 'More\nwords.\n');
    if (isAgain) {
      await ran(...line);
    }
    const { stderr, exit } = await ran(...line);
    expect(stderr).toContain(
      'new.md has the text of the compile, with its lines wrapped at other places. The compile joins 1 wrapped line to the line before, the first on line 2.\n',
    );
    expect(stderr).not.toContain('differs from the compile');
    expect(exit).toBe(EXIT.done);
    expect(await titles()).toContain('new');
  });

  it('compares with the files as the tools after Write leave their copies', async () => {
    const { docs, line } = await around({
      change: withFormat,
    });
    tools.held = {
      '/bin/format': (files) => {
        for (const file of files.filter((each) => each.endsWith('new.md'))) {
          fs.writeFileSync(file, 'Words.\n');
        }
        return {};
      },
    };
    const { stderr } = await ran(...line);
    expect(stderr).not.toContain('differs');
    expect(tools.ran.length).toBeGreaterThan(0);
    expect(fs.readFileSync(path.join(docs, 'new.md'), 'utf8')).toBe('Words.\n');
  });

  it('says that the ingest is saved where a tool of the compile fails after it', async () => {
    const { line, titles } = await around({
      change: withFormat,
    });
    tools.held = { '/bin/format': () => ({ err: 'It broke.', exit: 2 }) };
    const told = await refused(ran(...line));
    expect(told).toContain(
      'The ingest is saved, but Check the round trip could not run: the tool of "a", /bin/format, failed. It printed:\nIt broke.',
    );
    expect(told).not.toContain('Nothing changed');
    expect(await titles()).toContain('new');
  });

  const mend = { mend: ingestScript('/bin/mend') };

  it.each<[string, Around, string | undefined]>([
    [
      'the steps and the check',
      { after: mend },
      'the steps of After ingest and Check the round trip',
    ],
    ['the check alone', {}, 'Check the round trip'],
    ['the steps alone', { after: mend, check: OFF }, 'the steps of After ingest'],
    ['nothing', { check: OFF }, undefined],
  ])(
    'runs nothing after an ingest that leaves out a change, and says so of %s',
    async (_, given, left) => {
      const { scriv, docs, line } = await around(given);
      tools.held = { '/bin/mend': () => ({}) };
      await ran('project', 'compile', scriv, '-o', docs);
      // The layout writes this mark, so a change to it has no item to go back to.
      const page = path.join(docs, 'intro.md');
      fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('{file=', '{page='));
      const { stderr, exit } = await ran(...line, '--no-input');
      expect(exit).toBe(EXIT.failed);
      expect(stderr.match(/The ingest left out a change, so (.*) did not run\./)?.[1]).toBe(left);
      expect(tools.ran).toEqual([]);
    },
  );

  it('names each file that came in and that the compile does not write', async () => {
    const { scriv, docs, line, titles } = await around({});
    addResearch(scriv);
    const told = await refused(ran(...line.with(3, 'id:RESEARCH')), EXIT.difference);
    expect(told).toContain(
      `${path.join(docs, 'new.md')}: The compile of the project does not write this file.\nThe ingest is saved, but 1 file differs from the compile of the project.`,
    );
    expect(await titles()).toContain('new');
  });

  it('checks the one file that the command takes in, and no other file of its folder', async () => {
    const { docs, line } = await around({});
    writeFiles([[path.join(docs, 'intro.md'), 'Other words.\n']]);
    const file = path.join(docs, 'new.md');
    const told = await refused(ran(...line.with(4, file)), EXIT.difference);
    expect(told).toMatch(DIFFERS);
    expect(told).not.toContain('intro.md');
  });

  it('compiles nothing with the switch off, with --quiet, or where the files come in by their names', async () => {
    const off = await around({ check: OFF });
    expect((await ran(...off.line)).stderr).not.toContain('differs');
    const quiet = await around({});
    expect((await ran(...quiet.line, '--quiet')).stderr).not.toContain('differs');
    const none = await around({});
    const project = await openProject(none.scriv);
    project.customFields = [];
    await saveProject(project);
    // With no rule, the ingest goes by the names of the files, and needs no field.
    const plain = writeGraph(await scrivenerGraph(await readModel(none.scriv)));
    fs.writeFileSync(path.join(path.dirname(none.scriv), COMPILE_GRAPH_FILE), plain);
    const { stderr, exit } = await ran(...none.line);
    expect({ exit, differs: stderr.includes('differs') }).toEqual({
      exit: EXIT.done,
      differs: false,
    });
    expect(stderr).toContain(
      'Check the round trip compared no file, since the Ingest stage keeps no settings. Files then come in by their names, and no item keeps their paths.\n',
    );
  });

  describe('before the save', () => {
    const check = { stopBeforeSave: true };

    it('saves nothing where a file differs, with --quiet too, and names the file', async () => {
      const { line, titles } = await around({ check, after: { mend: ingestScript('/bin/mend') } });
      tools.held = { '/bin/mend': () => ({}) };
      for (const how of [[], ['--quiet']]) {
        const told = await refused(ran(...line, ...how), EXIT.difference);
        expect(told).toMatch(DIFFERS);
        expect(told).toContain(
          'The ingest did not save the project, because 1 file differs from its compile.',
        );
      }
      expect(await titles()).not.toContain('new');
      expect(tools.ran).toEqual([]);
    });

    it('saves nothing where the compile does not write a file, or where the files come in by their names', async () => {
      const outside = await around({ check });
      addResearch(outside.scriv);
      const told = await refused(ran(...outside.line.with(3, 'id:RESEARCH')), EXIT.difference);
      expect(told).toContain('new.md: The compile of the project does not write this file.\n');
      expect(await outside.titles()).not.toContain('new');
      const none = await around({ check });
      const project = await openProject(none.scriv);
      project.customFields = [];
      await saveProject(project);
      const graph = await scrivenerGraph(await readModel(none.scriv));
      Object.assign(graph.nodes[AFTER_INGEST].nodes[ROUND_TRIP]!, { settings: check });
      const file = path.join(path.dirname(none.scriv), COMPILE_GRAPH_FILE);
      fs.writeFileSync(file, writeGraph(graph));
      expect(await refused(ran(...none.line))).toContain(
        'The ingest did not save the project, because Check the round trip could not run: the Ingest stage keeps no settings. Files then come in by their names, and no item keeps their paths.',
      );
      expect(await none.titles()).not.toContain('new');
    });

    it('saves the project where no file differs, and compiles once', async () => {
      const { line, titles } = await around({ check, change: withFormat });
      let runs = 0;
      tools.held = {
        '/bin/format': ([file]) => {
          if (file!.endsWith('new.md')) {
            runs += 1;
            fs.writeFileSync(file!, 'Words.\n');
          }
          return {};
        },
      };
      expect((await ran(...line)).exit).toBe(EXIT.done);
      expect(runs).toBe(1);
      expect(await titles()).toContain('new');
    });

    it('saves nothing where a tool of the compile fails', async () => {
      const { line, titles } = await around({ check, change: withFormat });
      tools.held = { '/bin/format': () => ({ err: 'It broke.', exit: 2 }) };
      expect(await refused(ran(...line))).toContain(
        'The ingest did not save the project, because Check the round trip could not run: the tool of "a", /bin/format, failed. It printed:\nIt broke.',
      );
      expect(await titles()).not.toContain('new');
    });
  });
});
