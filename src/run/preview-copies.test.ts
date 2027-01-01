import { memoryFiles, textBytes } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { chain, post, pre, withPosts, withPres } from '../../test/graphs.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { toolNodes } from './tool-nodes.ts';
import { COPY_LIMIT } from './output-files.ts';
import { previewCopies } from './preview-copies.ts';
import type { PreviewNodes } from './preview-copies.ts';
import { keptOffRealPaths } from './real-paths.ts';
import { runPlace } from './run-folder.ts';
import type { ToolRunner } from './tools.ts';
import { watchedCopies } from './watched-copies.ts';

const PROJECT = '/repo/Book.grimspec/Book.scriv';
const GRIMSPEC = '/repo/Book.grimspec';
const DOCS = '/repo/docs';
const OUTPUT = { folder: DOCS, savedAs: `${DOCS}/Book.md` };

/** The plan of a preview with one post node, in a repository with a config in its output folder. */
async function planned(
  settings: Partial<NodeSettings<'post'>>,
  more: Partial<PreviewNodes> = {},
  beside: [string, Uint8Array][] = [],
) {
  const files = memoryFiles([
    [`${PROJECT}/Book.scrivx`, textBytes('binder')],
    [`${DOCS}/Book.md`, textBytes('page')],
    [`${DOCS}/.prettierrc`, textBytes('config')],
    [`${DOCS}/linked`, textBytes('config')],
    ...beside,
  ]);
  // The disk in memory takes no link, so the call answers for one.
  const realpath = files.promises.realpath.bind(files.promises);
  vi.spyOn(files.promises, 'realpath').mockImplementation(async (at) =>
    realpath(at === `${DOCS}/linked` ? `${DOCS}/.prettierrc` : at),
  );
  const folder = runPlace(GRIMSPEC, { dir: PROJECT });
  const plan = await previewCopies({
    graph: withPosts({ a: post('/bin/a', settings) }),
    starts: 'post',
    compiled: ['Book.md'],
    output: OUTPUT,
    project: PROJECT,
    grimspec: GRIMSPEC,
    folder,
    fileSystem: files.promises,
    ...more,
  });
  return { plan, files, folder };
}

describe('the plan of a preview on copies', () => {
  it('leads a full path to the copy that the node gets', async () => {
    const { plan, files, folder } = await planned({ arguments: [`${DOCS}/.prettierrc`] });
    expect(plan.isOnCopies).toBe(true);
    expect(plan.faults).toEqual([]);
    await plan.copies.make('a');
    const [node] = toolNodes(plan.graph);
    expect(node!.settings.arguments).toEqual(['<$outputfolder>/.prettierrc']);
    expect(files.all().get(`${folder.output}/.prettierrc`)).toEqual(textBytes('config'));
  });

  it.each<[string, Partial<NodeSettings<'post'>>, boolean]>([
    ['a config', { arguments: ['./.prettierrc'] }, true],
    ['a config in its environment', { environment: { CONFIG: '.prettierrc' } }, true],
    ['the page that the preview compiles', { arguments: ['Book.md'] }, false],
    ['no file of the folder', { arguments: ['--write', './none.json'] }, false],
    ['the full path of that page', { arguments: ['--write', `${DOCS}/Book.md`] }, true],
    ['the full path of that page as an output', { arguments: [`--out=${DOCS}/Book.md`] }, true],
    ['that full path in its environment', { environment: { PAGE: `${DOCS}/Book.md` } }, true],
    ['that page, from the folder itself', { folder: DOCS, arguments: ['Book.md'] }, true],
  ])('needs copies or not where the node names %s', async (_, settings, isOnCopies) => {
    expect((await planned(settings)).plan).toMatchObject({ isOnCopies, lacksOutput: false });
  });

  it.each<[string, Partial<NodeSettings<'post'>>, boolean]>([
    ['a relative path', { arguments: ['--config', './.prettierrc'] }, true],
    ['the placeholder of the folder', { arguments: ['<$outputfolder>/.prettierrc'] }, true],
    ['its environment', { environment: { CONFIG: './.prettierrc' } }, true],
    ['the page that the preview compiles', { arguments: ['./Book.md'] }, false],
    ['an option, a word and a full path', { arguments: ['--a.b', 'word', '/etc/x.json'] }, false],
    ['a path out of the folder', { arguments: ['../x.json'] }, false],
    ['a pattern', { arguments: ['*.json'] }, false],
    ['a number', { arguments: ['0.5', '--ratio=1.5', '+.5', '50.5%', '1.2.3'] }, false],
    ['a web address', { arguments: ['https://example.com/a.json'] }, false],
    ['a file with a number for a name', { arguments: ['1.md'] }, true],
    ['a file in a folder of its own', { folder: '/repo', arguments: ['./x.json'] }, false],
  ])('says or not that no output folder is known, with %s', async (_, settings, lacksOutput) => {
    const { plan } = await planned(settings, { output: undefined });
    expect(plan).toMatchObject({ isOnCopies: false, lacksOutput });
  });

  it('tells a copy that no tool wrote from one that a tool wrote or removed', async () => {
    const { plan, files, folder } = await planned({ arguments: ['./.prettierrc', './b', './c'] });
    expect(await plan.copies.untouched([])).toEqual([]);
    const other = await planned({ arguments: ['./.prettierrc', './Book.md'] });
    await other.plan.copies.make('a');
    expect(await other.plan.copies.untouched([])).toEqual(['.prettierrc', 'Book.md']);
    expect(await other.plan.copies.untouched(['Book.md'])).toEqual(['.prettierrc']);
    await other.files.promises.rm(`${other.folder.output}/Book.md`);
    expect(await other.plan.copies.untouched([])).toEqual(['.prettierrc']);
    await plan.copies.make('a');
    await files.promises.writeFile(`${folder.output}/.prettierrc`, textBytes('from a tool'));
    expect(await plan.copies.untouched([])).toEqual([]);
  });

  it('gives what each copy holds, by the real file and by where its link leads', async () => {
    const large: [string, Uint8Array] = [`${DOCS}/large.bin`, new Uint8Array(COPY_LIMIT + 1)];
    const { plan } = await planned({ arguments: ['./linked', './large.bin'] }, {}, [large]);
    expect(plan.copies.held()).toEqual(
      new Map([
        [`${DOCS}/linked`, textBytes('config')],
        [`${DOCS}/.prettierrc`, textBytes('config')],
      ]),
    );
  });

  it('takes only the nodes of the stage that it starts', async () => {
    const graph = withPres(
      { b: pre('/bin/b') },
      chain('b', 'before-compile'),
      withPosts({ a: post('/bin/a', { arguments: ['./.prettierrc'] }) }),
    );
    expect((await planned({}, { graph, starts: 'pre' })).plan.isOnCopies).toBe(false);
    expect((await planned({}, { graph })).plan.isOnCopies).toBe(true);
  });

  it.each([PROJECT, DOCS])('has a fault for a node that leads to %s', async (place) => {
    const { plan } = await planned({ arguments: [place] });
    expect(plan.faults).toEqual([expect.stringContaining('"a" leads to ')]);
  });
});

/** Whether a tool may run with an argument, where a preview runs its tools in a folder with no copies. */
async function mayRun(runsIn: string, args: string[], more: Partial<PreviewNodes> = {}) {
  const { plan, files } = await planned({}, { runsIn, ...more });
  const run = vi.fn<ToolRunner['run']>(async () => ({ exitCode: 0 }));
  const place = { folder: runsIn, environment: {} };
  const printed = { out() {}, err() {} };
  const { signal } = new AbortController();
  const tools = keptOffRealPaths({ run }, plan.places, files.promises);
  const [ended] = await Promise.allSettled([
    tools.run({ program: '/bin/a', args, place }, signal, printed),
  ]);
  return { ran: run.mock.calls.length === 1, ended: ended.status, plan };
}

describe('the guard of a preview whose tools run in the folder that takes its files', () => {
  it.each<[string, string, string[], boolean]>([
    ['its own file', `${GRIMSPEC}/preview`, ['Book.md'], true],
    ['the full path of its own file', `${GRIMSPEC}/preview`, [`${GRIMSPEC}/preview/a.md`], true],
    ['the real page', `${GRIMSPEC}/preview`, [`${DOCS}/Book.md`], false],
    ['the real page, in a command line', `${GRIMSPEC}/preview`, [`cat a > ${DOCS}/Book.md`], false],
    ['a path that leads there', `${GRIMSPEC}/preview`, ['../../docs/new.md'], false],
    ['its own file in the output folder', `${DOCS}/preview`, [`${DOCS}/preview/a.md`], true],
    ['a file beside it in the output folder', `${DOCS}/preview`, ['../Book.md'], false],
    ['its own file around the output folder', '/repo', ['a.md'], true],
    ['the output folder in it', '/repo', ['docs/Book.md'], false],
    ['the output folder in it, by its full path', '/repo', [`cat ${DOCS}/Book.md`], false],
    ['the output folder itself', DOCS, [`${DOCS}/Book.md`], true],
    ['the project', DOCS, [PROJECT], false],
  ])('lets a tool run or not on %s', async (_, runsIn, args, ran) => {
    const found = await mayRun(runsIn, args);
    expect(found).toMatchObject({ ran, ended: ran ? 'fulfilled' : 'rejected' });
    expect(found.plan).toMatchObject({ isOnCopies: false, isInOutput: runsIn === DOCS });
    expect(found.plan.faults).toEqual([]);
  });

  it('guards no output folder where none is known', async () => {
    const found = await mayRun(`${GRIMSPEC}/preview`, ['a.md'], { output: undefined });
    expect(found).toMatchObject({ ran: true, plan: { isInOutput: false } });
  });

  it('reads the relative paths of the nodes from that folder', async () => {
    const settings = { arguments: ['cat ../Book.scriv/Book.scrivx'], shell: true };
    const { plan } = await planned(settings, { runsIn: `${GRIMSPEC}/preview` });
    expect(plan.faults).toEqual([expect.stringContaining(`"a" leads to ${PROJECT}`)]);
  });
});

/** Starts the watch of a run on copies, with a file in the output folder that no node names. */
async function watch(output: string | undefined, work: () => Promise<void> = async () => {}) {
  const { plan, files } = await planned({ arguments: ['./.prettierrc', '/repo/shared.json'] });
  const warn = vi.fn<(line: string) => void>();
  await files.promises.writeFile(`${DOCS}/.editorconfig`, textBytes('root'));
  await plan.copies.make('a');
  const run = watchedCopies(
    plan.copies,
    { fileSystem: files.promises, output, compiled: [`${DOCS}/Book.md`], warn },
    work,
  );
  return { run, warn };
}

describe('the watch of tools on copies', () => {
  it('names a file that a tool can look for in the real folder, and that no copy was made of', async () => {
    const { run, warn } = await watch(DOCS);
    await run;
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('.editorconfig'));
  });

  it('names none where the tools run in that folder', async () => {
    const { run, warn } = await watch(undefined);
    await run;
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives the failure of the work', async () => {
    const { run } = await watch(undefined, async () => Promise.reject(new Error('It failed.')));
    await expect(run).rejects.toThrow('It failed.');
  });
});
