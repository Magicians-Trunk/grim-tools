import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import {
  addCustomFieldAt,
  flatten,
  newBinderItem,
  openProject,
  readModel,
  removeCustomField,
  saveProject,
  TARGET_FILE_FIELD,
  trashItem,
} from 'scriv-tools';
import type { CompileGroup, Project, SourceSettings } from 'scriv-tools';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';
import { COMPILE_CHOICES_FILE } from '../grimspec/preview-place.ts';
import { SCRIV_LIST } from '../grimspec/scriv-list.ts';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ran, refused, stdout, wrong } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { bypassNode, withLanguage } from '../graph/change-graph.ts';
import { readGraph, writeGraph } from '../graph/graph-json.ts';
import { scrivenerGraph } from '../graph/scrivener-graph.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/**
 * A `.grimspec` in a git repository, whose graph skips Transformations, and whose Ingest
 * stage keeps `settings` where the test gives some.
 */
async function opened(settings?: SourceSettings) {
  const top = newFolder();
  await initRepo(top);
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
  const scrivener = bypassNode(
    await scrivenerGraph(await readModel(scriv)),
    'transformations',
    true,
  );
  const graph = settings === undefined ? scrivener : withIngestSettings(scrivener, settings);
  fs.writeFileSync(path.join(grimspec, COMPILE_GRAPH_FILE), writeGraph(graph));
  return { top, grimspec, scriv, docs: path.join(top, 'docs') };
}

/** The path of each file under a repository's folder, but for git's own. */
const filesUnder = (top: string) =>
  fs
    .readdirSync(top, { recursive: true, encoding: 'utf8' })
    .filter((file) => !file.startsWith('.git/') && fs.statSync(path.join(top, file)).isFile());

/** The files that a person commits: git ignores the record of the written files. */
const toCommit = (top: string) => filesUnder(top).filter((file) => !file.endsWith(WRITTEN_FILES));

/** The text of the fixture's page, whose quotes and dashes Transformations take out. */
const CURLY = 'Hello “world” — fine… – it’s';

/** The same text as Scrivener's own order writes it. */
const STRAIGHT = 'Hello "world" --- fine... -- it\'s';

/** What a command says on stderr that takes Scrivener's order for want of a `.grimspec`. */
const NO_GRIMSPEC =
  "The .scriv is in no .grimspec, so the command took Scrivener's order. To follow a compile graph, name the .grimspec that tracks the .scriv with --grimspec.\n";

/** A `.scriv` and the `.grimspec` beside it that tracks it, whose graph skips Transformations. */
async function beside() {
  const { top, grimspec: around } = await opened();
  const scriv = writeProject(path.join(top, 'Guide.scriv'));
  const grimspec = path.join(top, 'Guide.grimspec');
  writeFiles([
    [path.join(grimspec, SCRIV_LIST), JSON.stringify({ scriv: [{ relative: '../Guide.scriv' }] })],
    [
      path.join(grimspec, COMPILE_GRAPH_FILE),
      fs.readFileSync(path.join(around, COMPILE_GRAPH_FILE), 'utf8'),
    ],
  ]);
  return { top, scriv, grimspec };
}

describe('project compile', () => {
  it("compiles a .grimspec in its graph's order, to files, and lists them", async () => {
    const { grimspec, docs } = await opened();
    const file = path.join(docs, 'intro.md');
    expect(await stdout('project', 'compile', grimspec, '-o', docs, '--dry-run')).toBe(`${file}\n`);
    expect(fs.existsSync(docs)).toBe(false);
    const { exit } = await ran('project', 'compile', grimspec, '-o', docs);
    expect(exit).toBe(EXIT.done);
    expect(fs.readFileSync(file, 'utf8')).toContain(CURLY);
  });

  it('follows the graph of the .grimspec around a .scriv, by its folder or its .scrivx', async () => {
    const { scriv } = await opened();
    for (const project of [scriv, path.join(scriv, 'Fixture.scrivx')]) {
      expect(await stdout('project', 'compile', project, '--one-file')).toContain(CURLY);
    }
  });

  it("compiles a .scriv with no .grimspec in Scrivener's order", async () => {
    const scriv = writeProject(path.join(newFolder(), 'Book.scriv'));
    const { stdout: out, stderr, exit } = await ran('project', 'compile', scriv, '--one-file');
    expect(out).toContain(STRAIGHT);
    expect(stderr).toBe(NO_GRIMSPEC);
    expect(exit).toBe(EXIT.done);
  });

  it('follows the graph of the .grimspec beside a .scriv, which --grimspec names', async () => {
    const { scriv, grimspec } = await beside();
    const before = fs.readdirSync(scriv, { recursive: true });
    const line = ['project', 'compile', scriv, '--one-file'];
    expect(await stdout(...line)).toContain(STRAIGHT);
    expect(await stdout(...line, '--grimspec', grimspec)).toContain(CURLY);
    expect(await stdout('project', 'compile', grimspec, '--one-file')).toContain(CURLY);
    expect(fs.readdirSync(scriv, { recursive: true })).toEqual(before);
  });

  it('refuses a --grimspec that does not track the .scriv, and exits 2', async () => {
    const { top, grimspec } = await beside();
    const other = writeProject(path.join(top, 'Other.scriv'));
    expect(await wrong(['project', 'compile', other, '--grimspec', grimspec])).toContain(
      `${grimspec} is not a .grimspec that holds or tracks ${other}.`,
    );
  });

  it('stops on a list of the .grimspec beside a .scriv that is no list, and names it', async () => {
    const { scriv, grimspec } = await beside();
    writeFiles([[path.join(grimspec, SCRIV_LIST), '{']]);
    const line = ['project', 'compile', scriv, '--one-file', '--grimspec', grimspec];
    const [told] = (await refused(ran(...line))).split('\n');
    expect(told).toBe(`${SCRIV_LIST} in ${grimspec} isn't a list of .scriv files.`);
  });

  it('says why the system refused a read of the list, as for any other file', async () => {
    const { scriv, grimspec } = await beside();
    const list = path.join(grimspec, SCRIV_LIST);
    fs.chmodSync(list, 0o000);
    const line = ['project', 'compile', scriv, '--one-file', '--grimspec', grimspec];
    const [told] = (await refused(ran(...line), EXIT.denied)).split('\n');
    expect(told).toBe(`You do not have permission to use ${list}.`);
  });

  it('stops on a .grimspec with more than one .scriv, exits 2, and says how to give each', async () => {
    const { scriv, grimspec } = await beside();
    const held = writeProject(path.join(grimspec, 'Held.scriv'));
    expect(await wrong(['project', 'compile', grimspec])).toContain(
      `${grimspec} has more than one Scrivener project, and the command takes one. Give one of these:\n` +
        `  '${held}'\n` +
        `  '${scriv}' --grimspec '${grimspec}'\n`,
    );
  });

  it('stops on a .grimspec with no .scriv, and exits 1', async () => {
    const grimspec = path.join(newFolder(), 'Empty.grimspec');
    fs.mkdirSync(grimspec);
    expect(await refused(ran('project', 'compile', grimspec))).toContain(
      `${grimspec} holds no Scrivener project, and its list tracks none.`,
    );
  });

  it('gives the errors of scriv-tools their own exit codes', async () => {
    const missing = path.join(newFolder(), 'Gone.scriv');
    expect(await refused(ran('project', 'compile', missing), EXIT.notFound)).toContain('Gone');
  });
});

/** Has the graph of a `.grimspec` keep a compile group. */
function keepGroup(grimspec: string, group: CompileGroup) {
  const file = path.join(grimspec, COMPILE_GRAPH_FILE);
  const graph = readGraph(fs.readFileSync(file, 'utf8'));
  graph.nodes['assemble-binder'].nodes['compile-group'].settings = { group };
  fs.writeFileSync(file, writeGraph(graph));
}

/** Has a project keep a folder as its compile group, as Scrivener's compile panel does. */
async function keepInProject(scriv: string, id: string) {
  const project = await openProject(scriv);
  project.compileSettings!.projectSettings.content!.group = { type: 'BinderItem', id };
  await saveProject(project);
}

/** The compile of a project to one file, with these options. */
const compiled = (project: string, ...options: string[]) =>
  stdout('project', 'compile', project, '--one-file', ...options);

/** Collections of these titles, by their IDs, in the project. */
async function withCollections(scriv: string, titles: Record<string, string>) {
  const project = await openProject(scriv);
  const search = project.collections.find(({ type }) => type === 'RecentSearch')!;
  for (const [id, title] of Object.entries(titles)) {
    project.collections.push({ ...structuredClone(search), id, title });
  }
  await saveProject(project);
}

describe('the compile group that a graph keeps', () => {
  it('is what project compile takes, and --group wins over it', async () => {
    const { grimspec } = await opened();
    const draft = await compiled(grimspec);
    keepGroup(grimspec, { kind: 'container', id: 'PART' });
    const part = await compiled(grimspec);
    expect(part).toBe(await compiled(grimspec, '--group', 'id:PART'));
    expect(part).not.toBe(draft);
    expect(await compiled(grimspec, '--group', 'draft')).toBe(draft);
    keepGroup(grimspec, { kind: 'draft' });
    expect(await compiled(grimspec)).toBe(draft);
  });

  it('is the group that the project keeps where the graph keeps none, or else the Draft folder', async () => {
    const { grimspec, scriv } = await opened();
    const draft = await compiled(grimspec);
    expect(draft).toBe(await compiled(grimspec, '--group', 'draft'));
    await keepInProject(scriv, 'PART');
    const part = await compiled(grimspec, '--group', 'id:PART');
    expect(part).not.toBe(draft);
    expect(await ran('project', 'compile', grimspec, '--one-file')).toMatchObject({
      stdout: part,
      stderr: expect.stringContaining('as its compile group, and the command takes that group.'),
    });
    keepGroup(grimspec, { kind: 'draft' });
    expect(await compiled(grimspec)).toBe(draft);
  });

  it('gives way to the group that the project keeps where the .grimspec has no graph', async () => {
    const { grimspec, scriv } = await opened();
    fs.rmSync(path.join(grimspec, COMPILE_GRAPH_FILE));
    await keepInProject(scriv, 'PART');
    expect(await compiled(grimspec)).toBe(await compiled(grimspec, '--group', 'id:PART'));
  });

  it('is what project uncompile compares with, and --group wins over it', async () => {
    const { top, grimspec, scriv } = await opened();
    const project = await openProject(scriv);
    removeCustomField(project, TARGET_FILE_FIELD);
    await saveProject(project);
    keepGroup(grimspec, { kind: 'container', id: 'PART' });
    const output = path.join(top, 'One.md');
    await ran('project', 'compile', grimspec, '-o', output);
    await stage(top, ...toCommit(top));
    await commitFiles(top, {}, 'The project');
    const line = ['project', 'uncompile', grimspec, '-o', output, '--dry-run'];
    expect(await ran(...line)).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
    expect((await ran(...line, '--group', 'draft')).exit).not.toBe(EXIT.done);
  });

  it('can be a collection, by its ID, which has a title of its own', async () => {
    const { grimspec, scriv } = await opened();
    await withCollections(scriv, { ONE: 'Twice', TWO: 'Twice', THREE: 'Once' });
    keepGroup(grimspec, { kind: 'collection', id: 'THREE' });
    expect(await compiled(grimspec)).toBe(await compiled(grimspec, '--group', 'collection:Once'));
    keepGroup(grimspec, { kind: 'collection', id: 'TWO' });
    expect(await wrong(['project', 'compile', grimspec])).toContain(
      'The compile graph keeps the collection "TWO" as its compile group, which shares its title, "Twice", with another. Give the group with --group.',
    );
    keepGroup(grimspec, { kind: 'collection', id: 'GONE' });
    expect(await wrong(['project', 'compile', grimspec])).toContain(
      'keeps the collection "GONE" as its compile group, which the project does not have.',
    );
  });

  it('stops project compile where it is chosen items, which only GrimSpec compiles', async () => {
    const { grimspec } = await opened();
    keepGroup(grimspec, { kind: 'selection', ids: ['INTRO'] });
    expect(await wrong(['project', 'compile', grimspec])).toContain(
      'The compile graph keeps chosen items as its compile group, which only GrimSpec compiles. Give the group with --group.',
    );
  });

  it('is named by each other command, which goes by the Draft folder, but not with --quiet', async () => {
    const { grimspec, docs } = await opened();
    keepGroup(grimspec, { kind: 'container', id: 'PART' });
    const says =
      'The compile graph keeps a compile group, which only project compile and project uncompile take. This command goes by the Draft folder.\n';
    expect((await ran('item', 'read', grimspec, 'id:INTRO')).stderr).toBe(says);
    writeFiles([[path.join(docs, 'Words.md'), 'Words.\n']]);
    const line = ['item', 'ingest', grimspec, 'id:PART', docs, '--dry-run'];
    expect((await ran(...line)).stderr).toContain(says);
    expect((await ran(...line, '--quiet')).stderr).not.toContain(says);
  });
});

describe('the language that a graph keeps', () => {
  it('is that of project compile, and --language wins over it', async () => {
    const { grimspec, scriv } = await opened();
    const page = path.join(scriv, 'Files', 'Data', 'INTRO', 'content.rtf');
    fs.writeFileSync(page, fs.readFileSync(page, 'latin1').replace('world', '<$w>'), 'latin1');
    const file = path.join(grimspec, COMPILE_GRAPH_FILE);
    const kept = withLanguage(readGraph(fs.readFileSync(file, 'utf8')), 'fr-FR');
    fs.writeFileSync(file, writeGraph(kept));
    expect(await compiled(grimspec)).toContain('Hello “un”');
    expect(await compiled(grimspec, '--language', 'it-IT')).toContain('Hello “uno”');
  });

  it('stops a command where nothing has dates in it', async () => {
    const { grimspec } = await opened();
    const file = path.join(grimspec, COMPILE_GRAPH_FILE);
    const kept = withLanguage(readGraph(fs.readFileSync(file, 'utf8')), 'tlh');
    fs.writeFileSync(file, writeGraph(kept));
    expect(await refused(ran('project', 'compile', grimspec, '--one-file'))).toContain(
      'the language "tlh" that the compile graph keeps, which has no dates. Choose another Language in the Placeholders box',
    );
  });
});

describe('a graph that skips a style that is gone', () => {
  it('has each command that compiles say so once, but not with --quiet', async () => {
    const { grimspec, docs } = await opened({ rules: {} });
    const file = path.join(grimspec, COMPILE_GRAPH_FILE);
    const graph = readGraph(fs.readFileSync(file, 'utf8'));
    const { nodes } = graph.nodes.styles.nodes['your-styles'];
    nodes['style:Old'] = { ...nodes['style:Marked']!, bypassed: true };
    fs.writeFileSync(file, writeGraph(graph));
    const says = /The compile graph skips "style:Old", but the format has no style "Old"/g;
    const told = async (...line: string[]) =>
      ((await ran(...line)).stderr.match(says) ?? []).length;
    expect(await told('project', 'compile', grimspec, '--one-file')).toBe(1);
    writeFiles([[path.join(docs, 'Words.md'), 'Words.\n']]);
    const line = ['item', 'ingest', grimspec, 'id:PART', docs, '--dry-run'];
    expect(await told(...line)).toBe(1);
    expect(await told(...line, '--quiet')).toBe(0);
  });
});

describe('project uncompile', () => {
  it("brings a change back through the graph's order, as the project was committed", async () => {
    const { top, grimspec, docs } = await opened();
    await ran('project', 'compile', grimspec, '-o', docs);
    await stage(top, ...toCommit(top));
    await commitFiles(top, {}, 'The project');
    expect(await ran('project', 'uncompile', grimspec, '-o', docs, '--dry-run')).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
    const file = path.join(docs, 'intro.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('world', 'moon'));
    expect((await ran('project', 'uncompile', grimspec, '-o', docs)).exit).toBe(EXIT.done);
    expect(await stdout('project', 'compile', grimspec, '--one-file')).toContain('Hello “moon”');
  });

  it('compares the folder that the .grimspec keeps, and --output wins over it', async () => {
    const { top, grimspec, docs } = await opened();
    await ran('project', 'compile', grimspec, '-o', docs);
    const choices = path.join(grimspec, COMPILE_CHOICES_FILE);
    const compiledFolder = path.relative(grimspec, docs);
    writeFiles([[choices, JSON.stringify({ compiledFolder })]]);
    await stage(top, ...toCommit(top));
    await commitFiles(top, {}, 'The project');
    const file = path.join(docs, 'intro.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('world', 'moon'));
    const line = ['project', 'uncompile', grimspec, '--dry-run'];
    expect((await ran(...line)).stdout).toContain(`${file}: a change to the text`);
    const other = path.join(top, 'other');
    fs.cpSync(docs, other, { recursive: true });
    const there = path.join(other, 'intro.md');
    expect((await ran(...line, '-o', other)).stdout).toContain(`${there}: a change to the text`);
    fs.rmSync(docs, { recursive: true });
    const real = ['project', 'uncompile', grimspec];
    expect(await wrong(real)).toContain(`The folder ${docs} is not there, so nothing changed.`);
    fs.rmSync(there);
    expect(await wrong([...real, '-o', other, '--yes'])).toContain('holds none of the files');
  });

  it('stops where neither --output nor the .grimspec names the folder', async () => {
    const { top, scriv, grimspec } = await beside();
    const says =
      'project uncompile needs the compiled file or folder, and nothing names it. Give it with --output';
    expect(await wrong(['project', 'uncompile', scriv, '--dry-run'])).toContain(says);
    const line = ['project', 'uncompile', scriv, '--grimspec', grimspec, '--dry-run'];
    expect(await wrong(line)).toContain(says);
    expect(filesUnder(top).some((each) => each.endsWith('.md'))).toBe(false);
  });
});

describe('project uncompile of a .scriv beside its .grimspec', () => {
  it('reads the graph of the last commit from the .grimspec, for the compile at that commit', async () => {
    const { top, scriv, grimspec } = await beside();
    const docs = path.join(top, 'docs');
    const line = ['project', 'uncompile', scriv, '-o', docs, '--grimspec', grimspec];
    await ran('project', 'compile', scriv, '-o', docs, '--grimspec', grimspec);
    await stage(top, ...toCommit(top));
    await commitFiles(top, {}, 'The project');
    expect(await ran(...line, '--dry-run')).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
    const file = path.join(docs, 'intro.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('world', 'moon'));
    expect((await ran(...line)).exit).toBe(EXIT.done);
    expect(await stdout('project', 'compile', grimspec, '--one-file')).toContain('Hello “moon”');
  });

  it('stops where the last commit of the .scriv does not hold the graph, and writes nothing', async () => {
    const { top, scriv, grimspec } = await beside();
    const docs = path.join(top, 'docs');
    const line = ['project', 'uncompile', scriv, '-o', docs, '--grimspec', grimspec];
    await ran('project', 'compile', scriv, '-o', docs, '--grimspec', grimspec);
    const graph = path.join(grimspec, COMPILE_GRAPH_FILE);
    const file = path.join(docs, 'intro.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('world', 'moon'));
    await stage(top, ...toCommit(top).filter((each) => !each.includes('Guide.grimspec')));
    await commitFiles(top, {}, 'The project');
    const says = `The last commit of ${scriv} does not hold its compile graph, ${graph}.`;
    expect(await wrong(line)).toContain(says);
    // A commit of the .grimspec in a repository of its own says nothing of the .scriv's commit.
    await initRepo(grimspec);
    await stage(grimspec, COMPILE_GRAPH_FILE);
    await commitFiles(grimspec, {}, 'The graph');
    expect(await wrong(line)).toContain(says);
    expect(await stdout('project', 'compile', grimspec, '--one-file')).toContain('Hello “world”');
  });

  it('compares in the order of Scrivener where the .grimspec keeps no graph', async () => {
    const { top, scriv, grimspec } = await beside();
    fs.rmSync(path.join(grimspec, COMPILE_GRAPH_FILE));
    const docs = path.join(top, 'docs');
    const options = ['-o', docs, '--grimspec', grimspec];
    await ran('project', 'compile', scriv, ...options);
    await stage(top, ...toCommit(top));
    await commitFiles(top, {}, 'The project');
    expect((await ran('project', 'uncompile', scriv, ...options, '--dry-run')).exit).toBe(
      EXIT.done,
    );
  });

  it('says once that it took the order of Scrivener with no --grimspec, and nothing with --quiet', async () => {
    const { top, scriv } = await beside();
    const docs = path.join(top, 'docs');
    await ran('project', 'compile', scriv, '-o', docs);
    await stage(top, ...toCommit(top));
    await commitFiles(top, {}, 'The project');
    const line = ['project', 'uncompile', scriv, '-o', docs];
    expect((await ran(...line)).stderr).toBe(NO_GRIMSPEC);
    expect((await ran(...line, '--quiet')).stderr).toBe('');
  });
});

/**
 * A project that compiles to one file, committed with its compile, and then the text in it changed.
 * The last commit holds the compile graph, or the project holds it only now.
 */
async function oneFile(graphIn: 'last commit' | 'now') {
  const { top, grimspec, scriv } = await opened();
  const project = await openProject(scriv);
  removeCustomField(project, TARGET_FILE_FIELD);
  await saveProject(project);
  const kept = path.join(grimspec, COMPILE_GRAPH_FILE);
  const graph = fs.readFileSync(kept, 'utf8');
  if (graphIn === 'now') {
    fs.rmSync(kept);
  }
  const output = path.join(top, 'One.md');
  await ran('project', 'compile', grimspec, '-o', output);
  await stage(top, ...toCommit(top));
  await commitFiles(top, {}, 'The project');
  if (graphIn === 'now') {
    fs.writeFileSync(kept, graph);
  } else {
    fs.rmSync(kept);
  }
  return { grimspec, output, line: ['project', 'uncompile', grimspec, '-o', output] };
}

describe('project uncompile of one file, whose compile graph is not in both versions', () => {
  it.each(['now', 'last commit'] as const)(
    'compares the file with the compile at the last commit, with the graph in it %s',
    async (graphIn) => {
      const { grimspec, output, line } = await oneFile(graphIn);
      expect(await ran(...line, '--dry-run')).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
      fs.writeFileSync(output, fs.readFileSync(output, 'utf8').replace('world', 'moon'));
      expect((await ran(...line, '--dry-run')).exit).toBe(EXIT.difference);
      expect((await ran(...line)).exit).toBe(EXIT.done);
      expect(await stdout('project', 'compile', grimspec)).toContain('moon');
    },
  );
});

describe('project uncompile of moved files', () => {
  it("pairs them by the settings of the graph's Ingest stage", async () => {
    const { top, grimspec, docs } = await opened({
      rules: {},
      movedFiles: { compareWith: 'working-tree' },
    });
    await ran('project', 'compile', grimspec, '-o', docs);
    await stage(top, ...toCommit(top));
    await commitFiles(top, {}, 'The project');
    fs.renameSync(path.join(docs, 'intro.md'), path.join(docs, 'moved.md'));
    const line = ['project', 'uncompile', grimspec, '-o', docs, '--dry-run', '--json'];
    expect(JSON.parse(await stdout(...line)).report).toMatchObject({
      moved: [{ file: path.join(docs, 'moved.md'), from: path.join(docs, 'intro.md') }],
      newFiles: [],
      gone: [],
    });
  });
});

describe('item export and item read', () => {
  it("give an item's compiled text in the graph's order", async () => {
    const { top, grimspec } = await opened();
    const output = path.join(top, 'intro');
    expect(await ran('item', 'export', grimspec, 'id:INTRO', '-o', output)).toEqual({
      stdout: `${output}.md\n${output}.json\n`,
      stderr: '',
      exit: EXIT.done,
    });
    expect(fs.readFileSync(`${output}.md`, 'utf8')).toContain(CURLY);
    expect(fs.readFileSync(`${output}.json`, 'utf8')).toContain(CURLY);
    expect(await stdout('item', 'read', grimspec, 'id:INTRO')).toContain(CURLY);
  });

  it('say that they took the order of Scrivener for a .scriv in no .grimspec, but not for its notes', async () => {
    const scriv = writeProject(path.join(newFolder(), 'Book.scriv'));
    expect(await ran('item', 'read', scriv, 'id:INTRO')).toMatchObject({
      stdout: expect.stringContaining(STRAIGHT),
      stderr: NO_GRIMSPEC,
    });
    expect((await ran('item', 'read', scriv, 'id:INTRO', '--notes')).stderr).toBe('');
  });

  it('stop on a graph that bypasses Write, and write nothing', async () => {
    const { top, grimspec, scriv } = await opened();
    const whole = await scrivenerGraph(await readModel(scriv));
    fs.writeFileSync(
      path.join(grimspec, COMPILE_GRAPH_FILE),
      writeGraph(bypassNode(whole, 'write', true)),
    );
    const refusal = `The compile graph in ${path.join(grimspec, COMPILE_GRAPH_FILE)}`;
    const output = path.join(top, 'intro');
    const line = ['item', 'export', grimspec, 'id:INTRO', '-o', output];
    expect(await refused(ran(...line))).toContain(refusal);
    expect(fs.existsSync(`${output}.md`)).toBe(false);
    expect(await refused(ran('item', 'read', grimspec, 'id:INTRO'))).toContain(refusal);
  });
});

describe('item ingest', () => {
  it("takes files in by the rules of the graph's Ingest stage", async () => {
    const { grimspec, scriv, docs } = await opened({
      rules: { api: { match: 'path', pattern: 'api/*.md', sectionType: 'T-HEADING' } },
    });
    writeFiles([[path.join(docs, 'api', 'calls.md'), 'Calls.\n']]);
    const dry = await stdout('item', 'ingest', grimspec, 'id:PART', docs, '--dry-run');
    expect(dry).toContain('api/calls.md: Heading, by the rule api (path api/*.md)');
    // The fixture's layouts write a mark around each page, which the new files do not have.
    expect((await ran('item', 'ingest', grimspec, 'id:PART', docs)).exit).toBe(EXIT.difference);
    const { binder } = await openProject(scriv);
    const added = flatten(binder).find(({ title }) => title === 'calls');
    expect(added?.metadata?.custom.targetfile).toBe('api/calls.md');
    expect(added?.metadata?.sectionType?.id).toBe('T-HEADING');
  });

  it('says that it took the order of Scrivener for a .scriv in no .grimspec', async () => {
    const top = newFolder();
    const scriv = writeProject(path.join(top, 'Book.scriv'));
    writeFiles([[path.join(top, 'docs', 'Words.md'), 'Words.\n']]);
    const { stderr } = await ran('item', 'ingest', scriv, 'id:PART', path.join(top, 'docs'));
    expect(stderr).toBe(NO_GRIMSPEC);
  });

  it('takes files in by their names where the Ingest stage keeps no settings, or no graph is there', async () => {
    const { grimspec, scriv, docs } = await opened();
    writeFiles([[path.join(docs, 'Words.md'), 'Words.\n']]);
    for (const project of [grimspec, scriv]) {
      expect((await ran('item', 'ingest', project, 'id:PART', docs)).exit).toBe(EXIT.done);
    }
    const { binder } = await openProject(scriv);
    expect(flatten(binder).map(({ title }) => title)).toContain('Words');
  });
});

/** The Markdown files of an ingest, with text that a mapping gives a style. */
const INGESTED: readonly (readonly [string, string])[] = [
  ['a.md', '**Bold** words.\n'],
  ['b.md', 'More words.\n'],
];

/** A time of day for each run of an ingest, so that two runs write the same dates. */
const SAME_TIME = new Date('2026-01-02T03:04:05Z');

/** A new ID of each run of an ingest, which counts from 0 as each run starts. */
function sameIds() {
  let made = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => `0-0-0-0-${made++}`);
}

/**
 * Each file of the `.scriv` and the folder of Markdown files, with its text, after `item ingest`
 * with `words` before the folder. The Ingest stage of the graph keeps `settings`, and `change`
 * changes the project first. Each run makes the same IDs, at the same time.
 */
async function ingestedBy(
  settings: SourceSettings,
  words: readonly string[],
  change: (project: Project) => void = () => undefined,
) {
  const { grimspec, scriv, docs } = await opened(settings);
  const project = await openProject(scriv);
  change(project);
  await saveProject(project);
  writeFiles(INGESTED.map(([file, text]) => [path.join(docs, file), text]));
  sameIds();
  vi.useFakeTimers({ toFake: ['Date'], now: SAME_TIME });
  try {
    const { exit } = await ran('item', 'ingest', grimspec, ...words, docs);
    const read = (folder: string) =>
      Object.fromEntries(
        filesUnder(folder).map((file) => [file, fs.readFileSync(path.join(folder, file), 'utf8')]),
      );
    return { exit, scriv: read(scriv), docs: read(docs) };
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
}

/** The title of the custom field that keeps each path in the tests of the field. */
const PATH_FIELD = 'Path';

/** Adds the field that keeps each path. */
const withPathField = (project: Project) => void addCustomFieldAt(project, PATH_FIELD);

/** Rules that give each file its section type. */
const RULES: SourceSettings['rules'] = {
  all: { match: 'path', pattern: '*.md', sectionType: 'T-HEADING' },
};

describe('item ingest by the settings of the boxes of the Ingest stage', () => {
  it('takes the field of Is it in the project already? as --field gives it', async () => {
    const field = addCustomFieldAt(
      await openProject(writeProject(path.join(newFolder(), 'Book.scriv'))),
      PATH_FIELD,
    );
    const kept = await ingestedBy({ rules: RULES, field }, ['id:PART'], withPathField);
    const given = await ingestedBy({ rules: RULES }, ['id:PART', '--field', field], withPathField);
    const plain = await ingestedBy({ rules: RULES }, ['id:PART'], withPathField);
    expect(kept.exit).toBe(EXIT.difference);
    expect(kept).toEqual(given);
    expect(kept.scriv).not.toEqual(plain.scriv);
  });

  it('takes the mapping of Give each thing a style as --mapping gives it', async () => {
    const mapping = { strong: 'Code Span' };
    const file = path.join(newFolder(), 'mapping.json');
    writeFiles([[file, JSON.stringify(mapping)]]);
    const kept = await ingestedBy({ rules: RULES, mapping }, ['id:PART']);
    const given = await ingestedBy({ rules: RULES }, ['id:PART', '--mapping', file]);
    const plain = await ingestedBy({ rules: RULES }, ['id:PART']);
    expect(kept.exit).toBe(EXIT.difference);
    expect(kept).toEqual(given);
    expect(kept.scriv).not.toEqual(plain.scriv);
  });

  it('puts new documents where Make the documents says, as the selector does', async () => {
    const kept = await ingestedBy({ rules: RULES, destination: 'PART' }, []);
    const given = await ingestedBy({ rules: RULES }, ['id:PART']);
    expect(kept.exit).toBe(EXIT.difference);
    expect(kept).toEqual(given);
  });

  it('ingests by the TargetFile field and the styles of Scrivener where the boxes keep none', async () => {
    const plain = await ingestedBy({ rules: RULES }, ['id:PART']);
    const named = await ingestedBy({ rules: RULES, mapping: {} }, [
      'id:PART',
      '--field',
      TARGET_FILE_FIELD,
    ]);
    expect(plain.exit).toBe(EXIT.difference);
    expect(plain).toEqual(named);
  });

  it('takes the command line over each of them', async () => {
    const other = {
      rules: RULES,
      field: 'gone',
      mapping: { strong: 'Marked' },
      destination: 'GONE',
    };
    const file = path.join(newFolder(), 'mapping.json');
    writeFiles([[file, JSON.stringify({ strong: 'Code Span' })]]);
    const words = ['id:PART', '--mapping', file];
    const over = await ingestedBy(other, [...words, '--field', TARGET_FILE_FIELD]);
    const given = await ingestedBy({ rules: RULES }, [...words, '--field', TARGET_FILE_FIELD]);
    expect(over.exit).toBe(EXIT.difference);
    expect(over).toEqual(given);
  });

  it('stops where neither the command line nor the graph names where new documents go', async () => {
    const { grimspec, docs } = await opened({ rules: RULES });
    const bare = await opened();
    for (const project of [
      grimspec,
      bare.grimspec,
      writeProject(path.join(newFolder(), 'A.scriv')),
    ]) {
      const stderr = await wrong(['item', 'ingest', project, docs]);
      expect(stderr).toContain(
        'Give its selector before PATH, or keep the item in the Make the documents box of the compile graph.',
      );
    }
  });

  it('stops where Make the documents keeps an item that the project does not have', async () => {
    const { grimspec, docs } = await opened({ rules: RULES, destination: 'GONE' });
    writeFiles(INGESTED.map(([file, text]) => [path.join(docs, file), text]));
    const stderr = await wrong(['item', 'ingest', grimspec, docs]);
    expect(stderr).toContain(
      'The Make the documents box of the compile graph keeps the item ID GONE, which the project does not have.',
    );
    expect(stderr).not.toContain('SELECTOR');
  });

  it.each([
    ['PART', 'Part'],
    ['UNTITLED', 'First line'],
  ])(
    'stops where Make the documents keeps the item %s in the Trash, and puts nothing there',
    async (destination, shown) => {
      const { grimspec, scriv, docs } = await opened({ rules: RULES, destination });
      const project = await openProject(scriv);
      project.binder.push(newBinderItem('TrashFolder', 'Trash'));
      trashItem(
        project,
        flatten(project.binder).find(({ id }) => id === destination)!,
      );
      await saveProject(project);
      writeFiles(INGESTED.map(([file, text]) => [path.join(docs, file), text]));
      const stderr = await wrong(['item', 'ingest', grimspec, docs]);
      expect(stderr).toContain(`"${shown}" (${destination}), which is in the Trash.`);
      expect(stderr).toContain('Make the documents box');
      const { binder } = await openProject(scriv);
      expect(flatten(binder).map(({ title }) => title)).not.toContain('a');
    },
  );

  it('takes a selector with no path as a selector, and asks for the path', async () => {
    const { grimspec } = await opened({ rules: RULES, destination: 'PART' });
    const stderr = await wrong(['item', 'ingest', grimspec, 'id:PART']);
    expect(stderr).toContain('grim-tools item ingest needs PATH');
  });
});

/** The help of a command, on one line. */
const plain = async (...words: string[]) =>
  (await stdout(...words, '--help')).replaceAll(/\s+/g, ' ');

describe('--help', () => {
  it.each([
    ['project', 'compile'],
    ['project', 'uncompile'],
    ['item', 'export'],
    ['item', 'read'],
  ])('says which language %s %s takes', async (...words) => {
    expect(await plain(...words)).toContain(
      "The default is the Language that the compile graph keeps, which GrimSpec takes too. With none there, this command follows LANG, and GrimSpec goes by the computer's own languages.",
    );
  });

  it('says what the Ingest stage of the graph gives each command', async () => {
    expect(await plain('project', 'compile')).toContain(
      'These tools can change the project itself.',
    );
    expect(await plain('project', 'uncompile')).toContain(
      'The default is the fittingStyle setting of the Ingest stage of the compile graph',
    );
    const ingest = await plain('item', 'ingest');
    expect(ingest).toContain('Then Check the round trip compiles the project again');
    expect(ingest).toContain(
      'With the rules of an Ingest stage, the default is the field that the Is it in the project already? box keeps, else the TargetFile field.',
    );
    expect(ingest).toContain(
      'With the rules of an Ingest stage, the default is the mapping that the Give each thing a style box keeps.',
    );
    expect(ingest).toContain(
      'Leave it out to put new documents under the item that the Make the documents box of the compile graph keeps.',
    );
    expect(ingest).toContain('with the path of the file in its path field');
    expect(ingest).toContain('With the rules of an Ingest stage, first print each file');
    expect(ingest).toContain("When the Ingest stage of the project's compile graph keeps settings");
  });
});
