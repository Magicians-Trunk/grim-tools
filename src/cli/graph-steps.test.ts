/** The commands that remove a step, move one onto a way on, start a chain, and add Make Project. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ran, refused, stdout, wrong } from '../../test/cli-streams.ts';
import { newFolder, writeProject } from '../../test/disk-project.ts';
import { readGraph, writeGraph } from '../graph/graph-json.ts';
import {
  AFTER_COMPILE,
  AFTER_INGEST,
  BEFORE_COMPILE,
  BEFORE_INGEST,
  ROUND_TRIP,
} from '../graph/levels.ts';
import { chain, makeProject, post, wiresOf, withPosts } from '../../test/graphs.ts';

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

const graphFile = () => path.join(path.dirname(dir), 'graph.json');
const onDisk = () => readGraph(fs.readFileSync(graphFile(), 'utf8'));
const line = (command: string, ...rest: string[]) => [
  'graph',
  command,
  dir,
  ...rest,
  '--graph',
  graphFile(),
];
const run = (command: string, ...rest: string[]) => stdout(...line(command, ...rest));

/** Build, then upload on success. A failure of upload sends an alert, and then upload goes on to site. */
async function deploys() {
  await run('add-post', '/bin/build');
  await run('add-post', '/bin/upload', '--after', 'build', '--on', 'success');
  await run('add-post', '/bin/alert', '--after', 'upload', '--on', 'failure');
  await run('add-post', '/bin/site', '--after', 'upload');
}

describe('graph remove', () => {
  it('says which step each follower follows then, and on what, and writes nothing with --dry-run', async () => {
    await deploys();
    const before = fs.readFileSync(graphFile(), 'utf8');
    const { stdout: out, stderr } = await ran(...line('remove', 'upload', '--dry-run'));
    expect(out).toBe(`${graphFile()}\n`);
    expect(stderr).toBe(
      '"alert" then follows "build", on failure.\n"site" then follows "build", on success.\n' +
        'The command wrote nothing, because --dry-run was given.\n',
    );
    expect(fs.readFileSync(graphFile(), 'utf8')).toBe(before);
    expect(JSON.parse(await run('remove', 'upload', '--dry-run', '--json'))).toMatchObject({
      dryRun: true,
      follows: [
        { from: 'build', to: 'alert', on: 'failure' },
        { from: 'build', to: 'site', on: 'success' },
      ],
    });
  });

  it('takes the step out, with its settings', async () => {
    await deploys();
    const { stderr } = await ran(...line('remove', 'upload', '--quiet'));
    expect(stderr).toBe('');
    expect(wiresOf(onDisk(), AFTER_COMPILE)).toEqual([
      'build -> alert on failure',
      'build -> site on success',
    ]);
    expect(Object.keys(onDisk().nodes[AFTER_COMPILE].nodes)).not.toContain('upload');
  });

  it('says the exit code, the start of a chain, the plain chain and the compile itself', async () => {
    await run('add-pre', '/bin/fetch');
    await run('add-pre', '/bin/tidy');
    await run('add-pre', '/bin/fill');
    expect((await ran(...line('remove', 'tidy'))).stderr).toBe('"fill" then follows "fetch".\n');
    expect((await ran(...line('remove', 'fill'))).stderr).toBe(
      'The compile then follows "fetch".\n',
    );
    expect((await ran(...line('remove', 'fetch'))).stderr).toBe(
      'The compile then follows no step of your own.\n',
    );
    await run('add-post', '/bin/a');
    await run('add-post', '/bin/b');
    await run('add-post', '/bin/c', '--after', 'b', '--on', '7');
    expect((await ran(...line('remove', 'b'))).stderr).toBe(
      '"c" then follows "a", on exit code 7.\n',
    );
    await run('move', 'c', '--after', 'a');
    expect((await ran(...line('remove', 'a'))).stderr).toBe('"c" then starts a chain.\n');
  });

  it('stops on a step that a follower needs, on one that stays, and on no node', async () => {
    await deploys();
    await run('move', 'upload', '--new-chain');
    expect(await wrong(line('remove', 'upload'))).toContain(
      '"alert" runs only when "upload" fails',
    );
    expect(await wrong(line('remove', 'transformations'))).toContain('is not a step of your own');
    await run('add-pre', '/bin/fetch');
    await run('add-pre', '/bin/mend', '--after', 'fetch', '--on', 'failure');
    const { stderr } = await ran(...line('remove', 'mend', '--dry-run'));
    expect(stderr).toContain('The compile then no longer follows "fetch", on failure.\n');
    const nodes = { a: post('/bin/a'), b: post('/bin/b') };
    const wires = { 'a->b': { from: 'a', to: 'b', on: 'failure' } } as const;
    const group = {
      type: 'group',
      bypassed: false,
      settings: { name: 'Mine' },
      nodes,
      wires,
    } as const;
    const graph = withPosts({ z: post('/bin/z') }, chain('mine', 'z'));
    Object.assign(graph.nodes[AFTER_COMPILE].nodes, { mine: group });
    fs.writeFileSync(graphFile(), writeGraph(graph));
    const out = await ran(...line('remove', 'b', '--dry-run'));
    expect(out.stderr).toContain('"z" then no longer follows "a", on failure.\n');
    expect(await wrong(line('remove', 'none'), EXIT.notFound)).toContain('no node with the ID');
  });
});

describe('graph move, of a step that led to the compile', () => {
  it('says each way to the compile that goes, also with --dry-run, and else nothing', async () => {
    await run('add-pre', '/bin/fetch');
    await run('add-pre', '/bin/mend', '--after', 'fetch', '--on', 'failure');
    const { stderr } = await ran(...line('move', 'mend', '--new-chain', '--dry-run'));
    expect(stderr).toBe(
      'The compile then no longer follows "fetch", on failure.\n' +
        'The command wrote nothing, because --dry-run was given.\n',
    );
    const told = await run('move', 'mend', '--new-chain', '--json');
    expect(JSON.parse(told)).toMatchObject({
      follows: [{ from: 'fetch', to: BEFORE_COMPILE, on: 'failure', gone: true }],
    });
    expect((await ran(...line('move', 'mend', '--before', BEFORE_COMPILE))).stderr).toBe('');
  });
});

/** A step around the ingest, on, with some settings of its own. */
const step = (tool: string, settings: object = {}) => ({
  type: 'ingest-script',
  bypassed: false,
  settings: {
    tool,
    arguments: [],
    environment: {},
    shell: false,
    stopOnFailure: true,
    ...settings,
  },
});

describe('graph add-ingest', () => {
  it('adds a step to Before ingest, or before or after another, with its settings', async () => {
    expect(await run('add-ingest', '/bin/fetch')).toBe('fetch\n');
    await run('add-ingest', '/bin/first', '--before', 'fetch');
    const how = ['--shell', 'yes', '--folder', '/docs', '--env', 'MODE=fast'];
    const tidy = line('add-ingest', '/bin/tidy', '--after', 'first', ...how);
    await stdout(...tidy, '--stop-on-failure', 'no', '--', '<$projectpath>');
    expect(wiresOf(onDisk(), BEFORE_INGEST)).toEqual(['first -> tidy', 'tidy -> fetch']);
    const { nodes } = onDisk().nodes[BEFORE_INGEST];
    expect(nodes['fetch']).toEqual(step('/bin/fetch'));
    expect(nodes['tidy']).toEqual(
      step('/bin/tidy', {
        arguments: ['<$projectpath>'],
        folder: '/docs',
        environment: { MODE: 'fast' },
        shell: true,
        stopOnFailure: false,
      }),
    );
  });

  it('keeps Check the round trip last', async () => {
    await run('add-ingest', '/bin/a', '--before', AFTER_INGEST);
    await run('add-ingest', '/bin/b', '--after', AFTER_INGEST);
    expect(wiresOf(onDisk(), AFTER_INGEST)).toEqual(['a -> b', `b -> ${ROUND_TRIP}`]);
    expect(await wrong(line('add-ingest', '/bin/c', '--after', ROUND_TRIP))).toContain(
      'so no step goes after it',
    );
  });

  it('stops on two places, and on a stage of the compile, and so does a move there', async () => {
    const two = line('add-ingest', '/bin/a', '--before', 'x', '--after', 'y');
    expect(await wrong(two)).toContain('give --before or --after, not both');
    const into = line('add-ingest', '/bin/a', '--before', BEFORE_COMPILE);
    expect(await wrong(into)).toContain('Before ingest or After ingest');
    await run('add-ingest', '/bin/fetch');
    expect(await wrong(line('move', 'fetch', '--before', BEFORE_COMPILE))).toContain(
      "A step around the ingest can't become a step of the compile.",
    );
  });
});

/** The arguments that a refused move names. */
async function about(...rest: string[]): Promise<unknown> {
  const told: unknown = JSON.parse(await wrong(line('move', ...rest, '--json')));
  return Reflect.get(Object(told), 'arguments');
}

describe('graph move onto a way on', () => {
  it('takes --on with --after, and --new-chain', async () => {
    await deploys();
    await run('move', 'site', '--after', 'build', '--on', 'failure');
    expect(wiresOf(onDisk(), AFTER_COMPILE)).toContain('build -> site on failure');
    await run('move', 'site', '--new-chain');
    expect(wiresOf(onDisk(), AFTER_COMPILE)).toEqual([
      'build -> upload on success',
      'upload -> alert on failure',
    ]);
  });

  it('names only the arguments that a refused command gave', async () => {
    await deploys();
    expect(await about('write', '--new-chain')).toEqual(['NODE']);
    expect(await about('site', '--before', 'write')).toEqual(['NODE', '--before']);
    expect(await about('site', '--after', 'write')).toEqual(['NODE', '--after']);
  });

  it('refuses --on with no --after, and two places', async () => {
    expect(await wrong(line('move', 'a', '--before', 'b', '--on', 'failure'))).toContain(
      '--on is wrong: it needs --after, with the step to branch from.',
    );
    for (const place of [
      ['--after', 'b'],
      ['--before', 'b'],
    ]) {
      expect(await wrong(line('move', 'a', '--new-chain', ...place))).toContain(
        '--new-chain is wrong: give one place: --after, --before or --new-chain.',
      );
    }
  });
});

describe('a new chain', () => {
  it('starts with --new-chain of graph add-post, beside the chains that are there', async () => {
    await run('add-post', '/bin/a');
    await run('add-post', '/bin/b', '--new-chain');
    expect(wiresOf(onDisk(), AFTER_COMPILE)).toEqual([]);
    expect(await wrong(line('add-post', '/bin/c', '--new-chain', '--after', 'a'))).toContain(
      '--new-chain is wrong: give --after or --new-chain, not both.',
    );
  });
});

describe('graph add-make-project', () => {
  it("adds a node that takes Write's files, at the end of the chain, and prints its ID", async () => {
    await run('add-post', '/bin/lint');
    expect(await run('add-make-project', '/books/Made.scriv')).toBe('make-project\n');
    const graph = onDisk();
    expect(graph.nodes[AFTER_COMPILE].nodes['make-project']).toEqual(makeProject());
    expect(wiresOf(graph, AFTER_COMPILE)).toEqual(['lint -> make-project']);
    expect(graph.nodes[BEFORE_COMPILE].nodes).toEqual({});
  });

  it('takes a place and its settings', async () => {
    await run('add-post', '/bin/make', '--output', 'x.md');
    await run(
      'add-make-project',
      'Made.scriv',
      '--after',
      'make',
      '--on',
      'success',
      '--input',
      'make',
      '--template',
      'Book.scrivtemplate',
      '--when-there',
      'stop',
      '--stop-on-failure',
      'no',
    );
    expect(wiresOf(onDisk(), AFTER_COMPILE)).toEqual(['make -> make-project on success']);
    expect(onDisk().nodes[AFTER_COMPILE].nodes['make-project']).toEqual(
      makeProject({
        project: path.resolve('Made.scriv'),
        template: path.resolve('Book.scrivtemplate'),
        inputs: [{ node: 'make' }],
        whenThere: 'stop',
        stopOnFailure: false,
      }),
    );
    await run('add-make-project', '/books/Two.scriv', '--new-chain');
    expect(wiresOf(onDisk(), AFTER_COMPILE)).toHaveLength(1);
  });

  it('stops on a path that is no project or no template, and on an input that is not there', async () => {
    expect(await wrong(line('add-make-project', '/books/Made'))).toContain(
      'Give the full path of the project, with .scriv or .grimspec at its end.',
    );
    expect(
      await wrong(line('add-make-project', '/books/Made.scriv', '--template', '/books/T.scriv')),
    ).toContain('Give the full path of the template, with .scrivtemplate at its end.');
    expect(
      await refused(ran(...line('add-make-project', '/books/Made.scriv', '--input', 'none'))),
    ).toContain('takes the output of "none"');
    expect(await wrong(line('add-make-project', '/b/M.scriv', '--on', 'success'))).toContain(
      '--on is wrong: it needs --after, with the step to branch from.',
    );
  });
});
