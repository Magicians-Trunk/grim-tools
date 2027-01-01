import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import { openRepository } from '@magicians/git-repository';
import { remove } from 'isomorphic-git';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import {
  flatten,
  newBinderItem,
  openProject,
  readModel,
  removeCustomField,
  saveProject,
  setCustomField,
  stepOutput,
  TARGET_FILE_FIELD,
  trashItem,
  SCRIVENER_ORDER_READER,
} from 'scriv-tools';
import type { Project } from 'scriv-tools';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { answered, answeredUnseen, ran, refused } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { chain, post } from '../../test/graphs.ts';
import { noTools, tools } from '../../test/tool-process.ts';
import { scriptNode, withLeftFiles } from '../graph/change-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { readGraph, writeGraph } from '../graph/graph-json.ts';
import { withIngestSettings } from '../graph/ingest-settings.ts';
import { AFTER_COMPILE } from '../graph/levels.ts';
import { scrivenerGraph, WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { LeftFilesChoice } from '../graph/settings-stage.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { SCRIV_LIST } from '../grimspec/scriv-list.ts';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';
import { settleLeft } from '../left-files/left-files.ts';
import { withoutOld } from '../left-files/order-without-old.ts';
import { writtenPlace } from '../left-files/written-record.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

// Each call still goes to the package, and a test can count them.
vi.mock(import('@magicians/git-repository'), { spy: true });

vi.mock(
  'node:child_process',
  async () => (await import('../../test/tool-process.ts')).childProcess,
);

// The command loads as this file loads, and not in the time of the first test.
await import('./compile.ts');

afterEach(() => {
  noTools();
  vi.restoreAllMocks();
});

/** Stages the project and its compiled files, without the record that git ignores. */
async function stageProject(top: string, compiled: string) {
  await stage(top, 'Book.grimspec', compiled);
  await remove({
    fs: { promises: { ...disk } },
    dir: top,
    filepath: `Book.grimspec/${WRITTEN_FILES}`,
  });
}

/** The files that come in, each of which becomes a page. */
const PAGES = {
  'one.md': '# One\n\nThe first page. See [the second](two.md).\n',
  'two.md': '# Two\n\nThe second page.\n',
};

/**
 * A `.grimspec` in a git repository whose ingest took in the pages, and whose compile wrote them. With
 * `beside`, the `.grimspec` is beside the `.scriv`.
 */
async function compiledOnce({ beside = false } = {}) {
  const top = newFolder();
  await initRepo(top);
  const grimspec = path.join(top, 'Book.grimspec');
  const scriv = writeProject(path.join(beside ? top : grimspec, 'Book.scriv'));
  const docs = path.join(top, 'docs');
  const graph = withIngestSettings(await scrivenerGraph(await readModel(scriv)), { rules: {} });
  writeFiles([
    [path.join(grimspec, COMPILE_GRAPH_FILE), writeGraph(graph)],
    ...(beside
      ? [
          [
            path.join(grimspec, SCRIV_LIST),
            JSON.stringify({ scriv: [{ relative: '../Book.scriv' }] }),
          ] as const,
        ]
      : []),
    ...Object.entries(PAGES).map(([file, text]) => [path.join(docs, file), text] as const),
  ]);
  const project = beside ? [scriv, '--grimspec', grimspec] : [grimspec];
  const ingest = () => ran('item', 'ingest', ...project, 'id:PART', docs, '--quiet');
  expect((await ingest()).exit).toBe(EXIT.done);
  const line = ['project', 'compile', ...project, '--allow-tools', '-o', docs];
  const at = (file: string) => path.join(docs, file);
  /** Changes the project as a person does in the editor. */
  async function change(by: (opened: Project, page: (file: string) => Page) => void) {
    const opened = await openProject(scriv);
    by(opened, (file) => pageOf(opened, file));
    await saveProject(opened);
  }
  const there = () =>
    fs
      .readdirSync(docs, { recursive: true, encoding: 'utf8' })
      .filter((file) => fs.statSync(at(file)).isFile())
      .toSorted();
  return { top, grimspec, scriv, docs, project, line, at, change, there, ingest };
}

/** The item that names a file. */
type Page = ReturnType<typeof pageOf>;

/** The item of a project that names a file. */
const pageOf = ({ binder }: Project, file: string) =>
  flatten(binder).find((item) => item.metadata?.custom[TARGET_FILE_FIELD] === file)!;

/** Changes the graph of a `.grimspec`. */
function changeGraph(grimspec: string, by: (graph: CompileGraph) => CompileGraph) {
  const file = path.join(grimspec, COMPILE_GRAPH_FILE);
  fs.writeFileSync(file, writeGraph(by(readGraph(fs.readFileSync(file, 'utf8')))));
}

/** Keeps a choice for the files left in the graph of a `.grimspec`. */
const choose = (grimspec: string, choice: LeftFilesChoice) =>
  changeGraph(grimspec, (graph) => withLeftFiles(graph, choice));

/** Once the pages compiled, the page of `two.md` moves to `guide/two.md`. */
async function moved(given?: Parameters<typeof compiledOnce>[0]) {
  const opened = await compiledOnce(given);
  await ran(...opened.line);
  await opened.change((project, page) =>
    setCustomField(project, page('two.md'), TARGET_FILE_FIELD, 'guide/two.md'),
  );
  return opened;
}

/** Has the graph run these tools after Write, one after another. */
function runsAfter(grimspec: string, nodes: Record<string, ReturnType<typeof post>>) {
  changeGraph(grimspec, (graph) => {
    Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: chain(...Object.keys(nodes)) });
    return graph;
  });
}

/** What another editor writes to a page. */
const MINE = 'My other editor wrote this.\n';

/** Once the pages compiled, another editor changes `two.md`. */
async function editedOutside(given?: Parameters<typeof compiledOnce>[0]) {
  const opened = await compiledOnce(given);
  await ran(...opened.line);
  await opened.change((project, page) => {
    page('two.md').title = 'Second';
    page('one.md').title = 'First';
    project.compileSettings!.projectSettings.options.convertLinksToMmd = true;
  });
  fs.writeFileSync(opened.at('two.md'), MINE);
  const read = (file: string) => fs.readFileSync(opened.at(file), 'utf8');
  return { ...opened, read };
}

/** The settings of a script in place of Write. */
const WRITES = {
  tool: '/bin/write',
  arguments: ['<$outputfolder>'],
  environment: {},
  shell: false,
};

const QUESTION = 'No page writes this file any more. Remove it? [y/N] ';

describe('project compile, of the files that no page writes any more', () => {
  it('names the file of a page that moved, asks, and removes it on a yes', async () => {
    const { line, at, there } = await moved();
    const { stdout, stderr, exit } = await answered('y', ...line);
    expect(stderr).toMatch(new RegExp(`${at('two.md')}\\n[^\\n]*No page writes this file`));
    expect(stderr).toContain(QUESTION);
    expect(stdout).toContain(`removed ${at('two.md')}\n`);
    expect(exit).toBe(EXIT.done);
    expect(there()).toEqual(['guide/two.md', 'intro.md', 'one.md']);
  });

  it.each([false, true])(
    'removes no file by a record that git tracks, and says so, with the .grimspec beside: %s',
    async (beside) => {
      const { top, grimspec, line, at, there } = await moved({ beside });
      const found = fs.readdirSync(grimspec, { recursive: true, encoding: 'utf8' });
      const record = path.join(
        grimspec,
        found.find((file) => file.endsWith(WRITTEN_FILES))!,
      );
      const text = fs.readFileSync(record, 'utf8');
      await commitFiles(top, { [path.relative(top, record)]: text }, 'The pages');
      const { stdout, stderr, exit } = await ran(...line, '--yes');
      expect(exit).toBe(EXIT.done);
      expect(stdout).not.toContain('removed');
      expect(there()).toContain('two.md');
      expect(stderr).toContain(
        `No page writes these files any more, and they stay: ${at('two.md')}. Git tracks the record`,
      );
      expect(stderr).toContain(`git rm --cached '${record}'`);
      choose(grimspec, 'leave');
      expect((await ran(...line)).stderr).not.toContain('Git tracks the record');
    },
  );

  it('writes each page again with no commit between, where git tracks the record', async () => {
    const { top, scriv, line, at } = await compiledOnce();
    await ran(...line);
    await stage(top, 'Book.grimspec', 'docs');
    await commitFiles(top, {}, 'The project, with its record');
    const { id } = pageOf(await openProject(scriv), 'two.md');
    const content = path.join(scriv, 'Files', 'Data', id, 'content.rtf');
    for (const [was, now] of [
      ['The second', 'The other'],
      ['The other', 'The last'],
    ] as const) {
      const text = fs.readFileSync(content, 'latin1');
      expect(text).toContain(was);
      fs.writeFileSync(content, text.replace(was, now), 'latin1');
      const { stderr, exit } = await ran(...line);
      expect(stderr).not.toContain('something else changed');
      expect(exit).toBe(EXIT.done);
      expect(fs.readFileSync(at('two.md'), 'utf8')).toContain(now);
    }
  });

  it('gives a link to the moved page its new address', async () => {
    const { scriv, line, at, change } = await compiledOnce();
    await change((project) => {
      project.compileSettings!.projectSettings.options.convertLinksToMmd = true;
    });
    // The ingest keeps the link as an address. A person links the words to the page itself.
    const { binder } = await openProject(scriv);
    const [one, two] = ['one.md', 'two.md'].map((file) =>
      flatten(binder).find((item) => item.metadata?.custom[TARGET_FILE_FIELD] === file)!,
    );
    const content = path.join(scriv, 'Files', 'Data', one!.id, 'content.rtf');
    const linked = fs
      .readFileSync(content, 'latin1')
      .replace('"two.md"', `"scrivlnk://${two!.id}"`);
    fs.writeFileSync(content, linked, 'latin1');
    await ran(...line);
    expect(fs.readFileSync(at('one.md'), 'utf8')).toContain('](two.md');
    await change((project, page) =>
      setCustomField(project, page('two.md'), TARGET_FILE_FIELD, 'guide/two.md'),
    );
    await ran(...line, '--yes');
    const text = fs.readFileSync(at('one.md'), 'utf8');
    expect(text).toContain('](guide/two.md');
    expect(text).not.toContain('](two.md');
  });

  it('names each page that links to the file by an address, in the question or with --yes', async () => {
    const { line, at, change, there } = await moved();
    await change((project) => {
      project.compileSettings!.projectSettings.options.convertLinksToMmd = true;
    });
    const { stderr } = await answered('n', ...line);
    expect(stderr).toContain(
      `${at('two.md')}\n  ${at('one.md')} still links to it: [the second](two.md)\n`,
    );
    const agreed = await ran(...line, '--yes');
    expect(agreed.stderr).toContain(
      `${at('one.md')}: the link [the second](two.md) goes to a file that the compile removed.`,
    );
    expect(there()).not.toContain('two.md');
  });

  it('leaves the file on a no', async () => {
    const { line, there } = await moved();
    const { stdout, exit } = await answered('n', ...line);
    expect(stdout).not.toContain('removed');
    expect(exit).toBe(EXIT.done);
    expect(there()).toContain('two.md');
  });

  it('names the file and leaves it with no terminal, and with --no-input', async () => {
    const { line, at, there } = await moved();
    const stays = `${at('two.md')}: no page writes this file any more. It stays. To remove it, run the command again with --yes.\n`;
    for (const run of [() => ran(...line), () => answered('y', ...line, '--no-input')]) {
      const { stderr, exit } = await run();
      expect(stderr).toContain(stays);
      expect(stderr).not.toContain('[y/N]');
      expect(exit).toBe(EXIT.done);
      expect(there()).toContain('two.md');
    }
  });

  it('asks nothing where the question would go to a file, and leaves the file', async () => {
    const { line, there } = await moved();
    const { stderr, exit } = await answeredUnseen('y', ...line);
    expect(stderr).toContain('It stays. To remove it, run the command again with --yes.');
    expect(stderr).not.toContain('[y/N]');
    expect(exit).toBe(EXIT.done);
    expect(there()).toContain('two.md');
  });

  it('removes it with --yes, and asks nothing', async () => {
    const { line, at, there } = await moved();
    const { stdout, stderr } = await ran(...line, '--yes');
    expect(stdout).toContain(`removed ${at('two.md')}\n`);
    expect(stderr).not.toContain('two.md');
    expect(there()).not.toContain('two.md');
  });

  it('says in its JSON what went, and what stays', async () => {
    const { line, at } = await moved();
    const stays = JSON.parse((await answered('y', ...line, '--json')).stdout);
    expect(stays).toMatchObject({
      removed: [],
      warnings: expect.arrayContaining([
        { message: expect.stringContaining(`${at('two.md')}: no page writes this file any more.`) },
      ]),
    });
    const gone = JSON.parse((await ran(...line, '--json', '--yes')).stdout);
    expect(gone).toMatchObject({ removed: [at('two.md')] });
    expect(JSON.stringify(gone.warnings)).not.toContain('two.md');
  });

  it('writes and removes nothing with --dry-run, and names what --yes would remove', async () => {
    const { line, at, there } = await moved();
    const { stdout } = await ran(...line, '--dry-run', '--yes');
    expect(stdout).toContain(`removed ${at('two.md')}\n`);
    expect((await answered('y', ...line, '--dry-run')).stderr).not.toContain('[y/N]');
    expect(there()).toEqual(['intro.md', 'one.md', 'two.md']);
  });

  it('removes it with no question, or leaves it with no word, as the graph says', async () => {
    const { grimspec, line, there } = await moved();
    choose(grimspec, 'leave');
    const { stderr } = await answered('y', ...line);
    expect(stderr).not.toContain('two.md');
    expect(there()).toContain('two.md');
    choose(grimspec, 'remove');
    await ran(...line);
    expect(there()).not.toContain('two.md');
  });

  it('names a file that someone changed since, says why it stays, and never removes it', async () => {
    const { line, at, there } = await moved();
    fs.writeFileSync(at('two.md'), 'My own words\n');
    const { stderr } = await ran(...line, '--yes');
    expect(stderr).toContain(
      `${at('two.md')}: no page writes this file any more. It stays, because it changed after`,
    );
    expect(there()).toContain('two.md');
  });

  it('removes no file where a write fails', async () => {
    const { line, at, there } = await moved();
    writeFiles([[at('guide'), 'A file where the folder goes']]);
    expect((await ran(...line, '--yes')).exit).not.toBe(EXIT.done);
    expect(there()).toContain('two.md');
  });

  it('removes none of the files of an ingest that git took back', async () => {
    const { scriv, line, there } = await compiledOnce();
    fs.rmSync(scriv, { recursive: true });
    writeProject(scriv);
    expect((await ran(...line, '--yes')).stdout).not.toContain('removed');
    expect(there()).toEqual(['intro.md', 'one.md', 'two.md']);
  });

  it('removes the file of a page that moved after the ingest, before the first compile', async () => {
    const { line, change, there } = await compiledOnce();
    await change((project, page) =>
      setCustomField(project, page('two.md'), TARGET_FILE_FIELD, 'guide/two.md'),
    );
    await ran(...line, '--yes');
    expect(there()).toEqual(['guide/two.md', 'intro.md', 'one.md']);
  });

  it('fails where the file system does not remove a file, and says which one and why', async () => {
    const { line, at, there } = await moved();
    const rm = disk.rm.bind(disk);
    vi.spyOn(disk, 'rm').mockImplementation(async (file, options) => {
      if (file === at('two.md')) {
        throw new Error('EPERM: operation not permitted');
      }
      await rm(file, options);
    });
    expect(await refused(ran(...line, '--yes'))).toContain(
      `${at('two.md')}: no page writes this file any more, and it is still there. The file system did not remove it: EPERM`,
    );
    expect(there()).toEqual(['guide/two.md', 'intro.md', 'one.md', 'two.md']);
  });

  it('removes a file with a name of a script only after a whole compile', async () => {
    const { grimspec, line, at, change, there } = await compiledOnce();
    fs.rmSync(at('one.md'));
    fs.rmSync(at('two.md'));
    changeGraph(grimspec, (graph) => scriptNode(graph, WRITE_NODE, WRITES));
    let pages = ['intro.html', 'one.html', 'two.html'];
    tools.held = {
      '/bin/write': ([folder]) => {
        const files = pages.map((page) => path.join(folder!, page));
        writeFiles(files.map((file) => [file, 'A page']));
        return { out: JSON.stringify(stepOutput({ written: files })) };
      },
    };
    await ran(...line, '--yes');
    const include = (isIn: boolean) =>
      change((_project, page) => void (page('two.md').metadata!.includeInCompile = isIn));
    await include(false);
    pages = ['intro.html', 'one.html'];
    await ran(...line, '--yes');
    expect(there()).toEqual(['intro.html', 'one.html', 'two.html']);
    await include(true);
    await ran(...line, '--yes');
    expect(there()).toEqual(['intro.html', 'one.html']);
  });

  it('never offers a file that someone edited while the post nodes ran, and offers what a node changed', async () => {
    for (const [inputs, left] of [
      [[], ['guide/two.md', 'intro.md', 'one.md', 'two.md']],
      [[{ node: WRITE_NODE }], ['guide/two.md', 'intro.md', 'one.md']],
    ] as const) {
      const { grimspec, line, at, change, there } = await compiledOnce();
      changeGraph(grimspec, (graph) => {
        const nodes = { mend: post('/bin/mend', { inputs: [...inputs], runFor: 'all-files' }) };
        Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: chain('mend') });
        return graph;
      });
      tools.held = {
        '/bin/mend': () => {
          fs.writeFileSync(at('two.md'), 'Other words\n');
          return {};
        },
      };
      expect((await ran(...line)).exit).toBe(EXIT.done);
      tools.held = { '/bin/mend': () => ({}) };
      await change((project, page) =>
        setCustomField(project, page('two.md'), TARGET_FILE_FIELD, 'guide/two.md'),
      );
      await ran(...line, '--yes');
      expect(there()).toEqual(left);
    }
  });

  it('never offers a file that someone edited after a script in place of Write wrote it', async () => {
    const { grimspec, line, at, there } = await compiledOnce();
    changeGraph(grimspec, (graph) => {
      const nodes = { mend: post('/bin/mend') };
      Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: chain('mend') });
      return scriptNode(graph, WRITE_NODE, WRITES);
    });
    let extra = ['kept.html', 'mine.html'];
    tools.held = {
      '/bin/write': ([folder]) => {
        const files = ['intro.md', 'one.md', 'two.md', ...extra].map((file) =>
          path.join(folder!, file),
        );
        writeFiles(files.map((file) => [file, 'A page']));
        return { out: JSON.stringify(stepOutput({ written: files })) };
      },
      '/bin/mend': () => {
        if (extra.length > 0) {
          fs.writeFileSync(at('mine.html'), 'My own words');
        }
        return {};
      },
    };
    await ran(...line, '--yes');
    extra = [];
    await ran(...line, '--yes');
    expect(there()).toEqual(['intro.md', 'mine.html', 'one.md', 'two.md']);
  });

  it('removes the file of a page in the Trash', async () => {
    const { line, change, there } = await compiledOnce();
    await ran(...line);
    await change((project, page) => {
      project.binder.push(newBinderItem('TrashFolder', 'Trash'));
      trashItem(project, page('two.md'));
    });
    await ran(...line, '--yes');
    expect(there()).toEqual(['intro.md', 'one.md']);
  });

  it('removes the old file of two pages that merge, and of a page that splits', async () => {
    const { line, change, there } = await compiledOnce();
    await ran(...line);
    await change((project, page) =>
      setCustomField(project, page('two.md'), TARGET_FILE_FIELD, 'one.md'),
    );
    await ran(...line, '--yes');
    expect(there()).toEqual(['intro.md', 'one.md']);
    await change((project) => {
      for (const [at, item] of flatten(project.binder)
        .filter((each) => each.metadata?.custom[TARGET_FILE_FIELD] === 'one.md')
        .entries()) {
        setCustomField(project, item, TARGET_FILE_FIELD, `part-${at}.md`);
      }
    });
    await ran(...line, '--yes');
    expect(there()).toEqual(['intro.md', 'part-0.md', 'part-1.md']);
  });

  it('removes nothing for two pages that swap their files', async () => {
    const { line, at, change, there } = await compiledOnce();
    await ran(...line);
    await change((project, page) => {
      const [one, two] = [page('one.md'), page('two.md')];
      setCustomField(project, one, TARGET_FILE_FIELD, 'two.md');
      setCustomField(project, two, TARGET_FILE_FIELD, 'one.md');
    });
    const { stdout } = await ran(...line, '--yes');
    expect(stdout).not.toContain('removed');
    expect(there()).toEqual(['intro.md', 'one.md', 'two.md']);
    expect(fs.readFileSync(at('one.md'), 'utf8')).toContain('second');
  });

  it('offers no file of a page that a compile of another part leaves out', async () => {
    const { line, change, there } = await compiledOnce();
    await ran(...line);
    await change((_project, page) => void (page('two.md').metadata!.includeInCompile = false));
    expect((await ran(...line, '--yes')).stdout).not.toContain('removed');
    expect(there()).toContain('two.md');
  });

  it('keeps the record in the folder of the .scriv, in a .grimspec beside it', async () => {
    const { grimspec, line, there } = await moved({ beside: true });
    await ran(...line, '--yes');
    expect(there()).not.toContain('two.md');
    expect(fs.existsSync(path.join(grimspec, 'views/Book', WRITTEN_FILES))).toBe(true);
    expect(fs.existsSync(path.join(grimspec, WRITTEN_FILES))).toBe(false);
  });

  it('keeps no record for a .scriv with no .grimspec', async () => {
    const top = newFolder();
    const scriv = writeProject(path.join(top, 'Book.scriv'));
    const { exit } = await ran('project', 'compile', scriv, '-o', path.join(top, 'docs'), '--yes');
    expect(exit).toBe(EXIT.done);
    expect(fs.readdirSync(top).toSorted()).toEqual(['Book.scriv', 'docs']);
  });
});

describe('the old file of a page that moved', () => {
  it('does not come in as a new page, and the ingest names it', async () => {
    const { scriv, line, at, ingest } = await moved();
    await ran(...line);
    const count = async () => flatten((await openProject(scriv)).binder).length;
    const before = await count();
    const { stderr } = await ingest();
    expect(await count()).toBe(before);
    expect(stderr.split(`${at('two.md')}: a compile found`)).toHaveLength(2);
  });

  it('is no new page of an uncompile', async () => {
    const { top, docs, project, line, at } = await moved();
    await ran(...line);
    await stageProject(top, 'docs');
    await commitFiles(top, {}, 'The project');
    const { stdout, stderr } = await ran(
      'project',
      'uncompile',
      ...project,
      '-o',
      docs,
      '--dry-run',
      '--json',
    );
    expect(JSON.parse(stdout).report.newFiles).toEqual([]);
    expect(stderr).toContain(`${at('two.md')}: a compile found`);
  });

  it('is no new page of a second run of the order either', async () => {
    const { scriv, line, at, docs, grimspec } = await moved();
    await ran(...line);
    const leftOut: string[] = [];
    const order = { ...SCRIVENER_ORDER_READER, again: () => SCRIVENER_ORDER_READER };
    const place = await writtenPlace({ scriv, grimspec }, docs, disk);
    const second = withoutOld(order, place, (file) => leftOut.push(file)).again!({});
    const model = await second.ordered(await readModel(await openProject(scriv)));
    expect(leftOut).toEqual([at('two.md')]);
    expect(model.order?.source?.ignore).toEqual(['two.md']);
  });
});

describe('project compile, of a file that something else changed', () => {
  it.each([{}, { beside: true }])('leaves it, says how to go on, and fails: %j', async (given) => {
    const { line, at, read, there } = await editedOutside(given);
    const files = there();
    for (const more of [[], ['--yes'], ['--yes', '--json']]) {
      const { stdout, stderr, exit } = await ran(...line, ...more);
      expect(read('two.md')).toBe(MINE);
      expect(exit).toBe(EXIT.failed);
      expect(stdout).not.toContain(`${at('two.md')}\n`);
      expect(`${stdout}${stderr}`).toContain(`${at('two.md')}: something else changed this file`);
      expect(`${stdout}${stderr}`).toContain('--replace two.md');
    }
    expect(there()).toEqual(files);
  });

  it('replaces it where --replace names it, and knows it from then on', async () => {
    const { line, read } = await editedOutside();
    expect((await ran(...line, '--replace', './two.md')).exit).toBe(EXIT.done);
    expect(read('two.md')).toContain('The second page.');
    expect((await ran(...line)).exit).toBe(EXIT.done);
  });

  it('says that --replace names a file that the compile does not write', async () => {
    const { line, read } = await editedOutside();
    const { stderr, exit } = await ran(...line, '--replace', 'too.md');
    expect(stderr).toContain('--replace too.md: the compile writes no such file');
    expect([read('two.md'), exit]).toEqual([MINE, EXIT.failed]);
  });

  it('fails on a --replace of no file that it writes, also where no file stays', async () => {
    const { line } = await compiledOnce();
    const { stderr, exit } = await ran(...line, '--replace', 'too.md');
    expect(stderr).toContain('--replace too.md: the compile writes no such file');
    expect(exit).toBe(EXIT.failed);
  });

  it('stops on a --replace that can say nothing, before it writes', async () => {
    const { top, grimspec, line, there } = await moved();
    const alone = writeProject(path.join(top, 'Alone.scriv'));
    const files = there();
    for (const [given, why] of [
      [['project', 'compile', grimspec, '--one-file'], '--output'],
      [['project', 'compile', grimspec, '--one-file', '-o', '-'], '--output'],
      [[...line, '--check'], '--check'],
      [['project', 'compile', alone, '-o', line.at(-1)!], '.grimspec'],
    ] as const) {
      const { stderr: message, exit } = await ran(...given, '--replace', 'two.md');
      expect(message).toContain(why);
      expect(exit).toBe(EXIT.usage);
    }
    expect(there()).toEqual(files);
  });

  it('takes a full path, one from the current folder, and one in the letter case of the disk', async () => {
    const cwd = vi.spyOn(process, 'cwd');
    const realpath = disk.realpath.bind(disk);
    for (const nameOf of [
      ({ at }: { at: (file: string) => string }) => at('two.md'),
      () => 'docs/two.md',
      () => 'TWO.md',
    ]) {
      const opened = await editedOutside();
      cwd.mockReturnValue(opened.top);
      vi.spyOn(disk, 'realpath').mockImplementation(
        async (file) => await realpath(file.replace('TWO.md', 'two.md')),
      );
      expect((await ran(...opened.line, '--replace', nameOf(opened))).exit).toBe(EXIT.done);
      expect(opened.read('two.md')).toContain('The second page.');
    }
  });

  it('stops on a path that two files of the folder fit, and names both', async () => {
    const { line, at, read, docs } = await editedOutside();
    writeFiles([[at('guide/two.md'), 'Another']]);
    vi.spyOn(process, 'cwd').mockReturnValue(path.join(docs, 'guide'));
    const { stderr: message, exit } = await ran(...line, '--replace', 'two.md');
    expect(message).toContain(at('two.md'));
    expect(message).toContain(at('guide/two.md'));
    expect([read('two.md'), exit]).toEqual([MINE, EXIT.usage]);
  });

  it('gives the file that stays among the warnings of its JSON', async () => {
    const { line, at } = await editedOutside();
    const { stdout, stderr } = await ran(...line, '--json');
    expect(JSON.parse(stdout)).toMatchObject({
      warnings: expect.arrayContaining([
        expect.objectContaining({
          message: expect.stringContaining(`${at('two.md')}: something else changed this file`),
        }),
      ]),
    });
    expect(stderr).not.toContain('something else changed');
  });

  it('names what failed first, then the record that could not be kept', async () => {
    const { grimspec, line, at } = await editedOutside();
    runsAfter(grimspec, { mend: post('/bin/mend') });
    tools.held = { '/bin/mend': () => ({ err: 'No such style', exit: 3 }) };
    const rename = disk.rename.bind(disk);
    vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
      if (to.endsWith(WRITTEN_FILES)) {
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
      }
      await rename(from, to);
    });
    const { stderr, exit } = await ran(...line);
    expect(stderr).toContain('/bin/mend');
    expect(stderr).toContain('could not keep a record of the files that it wrote');
    expect(stderr).toContain('EACCES: permission denied');
    expect(stderr).toContain(`${at('two.md')}: something else changed this file`);
    expect(exit).toBe(EXIT.failed);
  });

  it('names a folder that is in the place of a file', async () => {
    const { line, at } = await compiledOnce();
    fs.rmSync(at('two.md'));
    fs.mkdirSync(at('two.md'));
    const { stderr: message } = await ran(...line);
    expect(message).toContain(`${at('two.md')} is a folder`);
  });

  it('asks git once of all its files', async () => {
    const { top, grimspec, line } = await editedOutside();
    fs.rmSync(path.join(grimspec, WRITTEN_FILES));
    await stage(top, 'docs');
    await commitFiles(top, {}, 'The pages');
    vi.mocked(openRepository).mockClear();
    expect((await ran(...line)).exit).toBe(EXIT.done);
    // One look has the status of all the files, and one has the commit that the record names.
    expect(openRepository).toHaveBeenCalledTimes(2);
  });

  it('leaves it out of a dry run', async () => {
    const { line, at, read } = await editedOutside();
    const { stdout, exit } = await ran(...line, '--dry-run');
    expect(stdout).not.toContain(`${at('two.md')}\n`);
    expect([read('two.md'), exit]).toEqual([MINE, EXIT.failed]);
  });

  it.each([false, true])(
    'goes on after a file that the system refuses: a node after it %s',
    async (node) => {
      const { grimspec, scriv, line, at } = await compiledOnce();
      const read = (file: string) => fs.readFileSync(at(file), 'utf8');
      await ran(...line);
      const was = read('one.md');
      const project = await openProject(scriv);
      for (const file of ['one.md', 'two.md']) {
        const content = path.join(scriv, 'Files', 'Data', pageOf(project, file).id, 'content.rtf');
        fs.writeFileSync(content, fs.readFileSync(content, 'utf8').replace('page.', 'leaf.'));
      }
      const took: string[] = [];
      if (node) {
        changeGraph(grimspec, (graph) => {
          const nodes = { mend: post('/bin/mend', { inputs: [{ node: WRITE_NODE }] }) };
          Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: chain('mend') });
          return graph;
        });
        tools.held['/bin/mend'] = (args) => {
          took.push(...args);
          return {};
        };
      }
      const rename = disk.rename.bind(disk);
      vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
        if (to === at('one.md')) {
          throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' });
        }
        await rename(from, to);
      });
      const { stderr, exit } = await ran(...line);
      expect(exit).toBe(EXIT.failed);
      expect(stderr).toContain(`${at('one.md')}: the file system did not write this file: EBUSY`);
      expect([read('one.md'), read('two.md')]).toEqual([
        was,
        expect.stringContaining('The second leaf.'),
      ]);
      expect(took).toEqual(node ? [at('intro.md'), at('two.md')] : []);
      vi.restoreAllMocks();
      expect((await ran(...line)).exit).toBe(EXIT.done);
      expect(read('one.md')).toContain('The first leaf.');
    },
  );

  it('gives it to no node, and sees a change from the time of the write', async () => {
    const { grimspec, line, at, read } = await editedOutside();
    fs.writeFileSync(at('two.md'), 'As before');
    changeGraph(grimspec, (graph) => {
      const nodes = { mend: post('/bin/mend', { inputs: [{ node: WRITE_NODE }] }) };
      Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: chain('mend') });
      return graph;
    });
    const took: string[] = [];
    tools.held = {
      '/bin/mend': (files) => {
        took.push(...files);
        return {};
      },
    };
    const rename = disk.rename.bind(disk);
    vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
      await rename(from, to);
      if (to.endsWith('one.md')) {
        fs.writeFileSync(at('two.md'), MINE);
      }
    });
    expect((await ran(...line)).exit).toBe(EXIT.failed);
    expect(read('two.md')).toBe(MINE);
    expect(took).toContain(at('one.md'));
    expect(took).not.toContain(at('two.md'));
  });

  it('goes by git where no record has the file', async () => {
    const { top, grimspec, line, read } = await editedOutside();
    const forget = () => fs.rmSync(path.join(grimspec, WRITTEN_FILES));
    forget();
    expect((await ran(...line)).exit).toBe(EXIT.failed);
    expect(read('two.md')).toBe(MINE);
    forget();
    await commitFiles(top, { 'docs/two.md': MINE }, 'Two');
    await ran(...line);
    expect(read('two.md')).toContain('The second page.');
  });

  it('goes by its record in a folder with no git, also through a link', async () => {
    const { grimspec, line } = await compiledOnce();
    changeGraph(grimspec, (graph) => {
      const nodes = { mend: post('/bin/mend') };
      Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: {} });
      return graph;
    });
    tools.held = { '/bin/mend': () => ({}) };
    const real = newFolder();
    const link = path.join(newFolder(), 'link');
    fs.symlinkSync(real, link);
    const page = path.join(real, 'two.md');
    writeFiles([[page, MINE]]);
    const out = [...line.slice(0, -1), link];
    const { stderr, exit } = await ran(...out);
    expect(stderr).toContain('--replace two.md');
    expect([fs.readFileSync(page, 'utf8'), exit]).toEqual([MINE, EXIT.failed]);
    expect((await ran(...out, '--replace', 'two.md')).exit).toBe(EXIT.done);
    expect((await ran(...out)).exit).toBe(EXIT.done);
  });

  it('leaves the files of an ingest that git took back', async () => {
    const { grimspec, scriv, line, at, change } = await compiledOnce();
    fs.rmSync(scriv, { recursive: true });
    writeProject(scriv);
    await change((project, page) =>
      setCustomField(project, page('intro.md'), TARGET_FILE_FIELD, 'one.md'),
    );
    expect(fs.existsSync(path.join(grimspec, WRITTEN_FILES))).toBe(true);
    const { exit } = await ran(...line);
    expect(fs.readFileSync(at('one.md'), 'utf8')).toBe(PAGES['one.md']);
    expect(exit).toBe(EXIT.failed);
  });

  it('knows what it wrote before a node failed, and not what a tool made of it', async () => {
    const { grimspec, line, read, at } = await editedOutside();
    fs.rmSync(at('two.md'));
    changeGraph(grimspec, (graph) => {
      const nodes = { fail: post('/bin/fail', { inputs: [{ files: ['one.md'] }] }) };
      Object.assign(graph.nodes[AFTER_COMPILE], { nodes, wires: {} });
      return graph;
    });
    const fails = (text?: string) => () => {
      if (text !== undefined) {
        fs.writeFileSync(at('two.md'), text);
      }
      return { exit: 3 };
    };
    tools.held = { '/bin/fail': fails() };
    fs.rmSync(path.join(grimspec, WRITTEN_FILES));
    expect((await ran(...line, '--replace', 'one.md', '--replace', 'intro.md')).exit).toBe(
      EXIT.failed,
    );
    tools.held = { '/bin/fail': () => ({}) };
    expect((await ran(...line)).exit).toBe(EXIT.done);
    tools.held = { '/bin/fail': fails(MINE) };
    await ran(...line);
    tools.held = { '/bin/fail': () => ({}) };
    expect((await ran(...line)).exit).toBe(EXIT.failed);
    expect(read('two.md')).toBe(MINE);
  });

  it('knows what another project of the .grimspec wrote', async () => {
    const { top, grimspec, line, read, at } = await editedOutside({ beside: true });
    const other = writeProject(path.join(grimspec, 'Other.scriv'));
    const place = await writtenPlace({ scriv: other, grimspec }, path.join(top, 'docs'), disk);
    const written = new Map([['two.md', MINE]]);
    await settleLeft(
      place,
      {
        written,
        named: { files: new Set(['two.md']), items: new Set() },
        taken: new Set(['two.md']),
      },
      async () => false,
    );
    await ran(...line);
    expect(read('two.md')).toContain('The second page.');
    expect(fs.existsSync(at('two.md'))).toBe(true);
  });
});

/** The artifact that names some files. */
const listed = (...written: string[]) => ({ out: JSON.stringify(stepOutput({ written })) });

describe('project compile, of what its nodes leave', () => {
  it.each([[[]], [[{ script: '/bin/list' }]]])(
    'knows each file that a node changed with inputs that say no file, and never removes it: %j',
    async (inputs) => {
      const { grimspec, line, at, change } = await compiledOnce();
      runsAfter(grimspec, { mend: post('/bin/mend', { inputs, runFor: 'all-files' }) });
      const page = at('two.md');
      tools.held = {
        '/bin/list': () => listed(page),
        '/bin/mend': () => {
          fs.writeFileSync(page, `${fs.readFileSync(page, 'utf8').trimEnd()}\n\nMended.\n`);
          return {};
        },
      };
      expect((await ran(...line)).exit).toBe(EXIT.done);
      expect((await ran(...line)).exit).toBe(EXIT.done);
      await change((project, two) =>
        setCustomField(project, two('two.md'), TARGET_FILE_FIELD, 'guide/two.md'),
      );
      const { stderr } = await ran(...line, '--yes');
      expect(stderr).toContain(`${page}: no page writes this file any more. It stays`);
      expect(fs.readFileSync(page, 'utf8')).toContain('Mended.');
    },
  );

  it('sees an edit from the time that the nodes ran, also once git has it', async () => {
    const { top, grimspec, line, at, read } = await editedOutside();
    fs.rmSync(at('two.md'));
    const inputs = [{ files: ['one.md'] }];
    for (const exit of [0, 3]) {
      runsAfter(grimspec, { mend: post('/bin/mend', { inputs, runFor: 'all-files' }) });
      tools.held = {
        '/bin/mend': () => {
          fs.writeFileSync(at('two.md'), MINE);
          return { exit };
        },
      };
      expect((await ran(...line, '--replace', 'two.md')).exit).toBe(
        exit === 0 ? EXIT.done : EXIT.failed,
      );
      await stage(top, 'docs');
      await commitFiles(top, {}, 'The pages');
      tools.held = { '/bin/mend': () => ({}) };
      expect((await ran(...line)).exit).toBe(EXIT.failed);
      expect(read('two.md')).toBe(MINE);
    }
  });

  it.each([[['*.md']], [['two.md', 'one.md']]])(
    'gives a file that stays to no node with inputs set by hand: %j',
    async (files) => {
      const { grimspec, line, at } = await editedOutside();
      const inputs = [{ files }];
      runsAfter(grimspec, { mend: post('/bin/mend', { inputs, runFor: 'all-files' }) });
      const took: string[] = [];
      tools.held = {
        '/bin/mend': (given) => {
          took.push(...given);
          return {};
        },
      };
      await ran(...line);
      expect(took).toContain(at('one.md'));
      expect(took).not.toContain(at('two.md'));
    },
  );
});

/** Once the project compiled to one file beside its pages, another editor changes that file. */
async function oneFile() {
  const opened = await compiledOnce();
  await ran(...opened.line);
  const file = opened.at('One.md');
  const one = ['project', 'compile', ...opened.project, '--allow-tools', '--one-file', '-o', file];
  expect((await ran(...one)).exit).toBe(EXIT.done);
  return { ...opened, one, file, text: () => fs.readFileSync(file, 'utf8') };
}

describe('project compile, to one file', () => {
  it('leaves the file with a change of something else, until --replace names it', async () => {
    const { one, file, text, change } = await oneFile();
    await change((_, page) => void (page('two.md').title = 'Second'));
    expect((await ran(...one)).exit).toBe(EXIT.done);
    fs.writeFileSync(file, MINE);
    const { stderr, exit } = await ran(...one);
    expect([text(), exit]).toEqual([MINE, EXIT.failed]);
    expect(stderr).toContain(`${file}: something else changed this file`);
    expect((await ran(...one, '--replace', 'One.md')).exit).toBe(EXIT.done);
    expect(text()).toContain('The second page.');
    expect((await ran(...one)).exit).toBe(EXIT.done);
  });

  it('quotes a name with a space, and keeps no record of a dry run', async () => {
    const { grimspec, project, at } = await oneFile();
    const file = at('My notes.md');
    const line = ['project', 'compile', ...project, '--one-file', '-o', file];
    const record = path.join(grimspec, WRITTEN_FILES);
    const before = fs.readFileSync(record, 'utf8');
    expect((await ran(...line, '--dry-run')).exit).toBe(EXIT.done);
    expect(fs.readFileSync(record, 'utf8')).toBe(before);
    fs.writeFileSync(file, MINE);
    expect((await ran(...line)).stderr).toContain("--replace 'My notes.md'.");
  });

  it('runs no node on the file that stays', async () => {
    const { grimspec, one, file } = await oneFile();
    runsAfter(grimspec, { mend: post('/bin/mend', { inputs: [], arguments: ['<$outputname>'] }) });
    fs.writeFileSync(file, MINE);
    tools.held = { '/bin/mend': () => ({}) };
    expect((await ran(...one)).exit).toBe(EXIT.failed);
    expect(tools.ran).toEqual([]);
  });

  it('offers to remove no file, and no other compile offers the one file', async () => {
    const { one, line, file, there, change } = await oneFile();
    await change((project, page) =>
      setCustomField(project, page('two.md'), TARGET_FILE_FIELD, 'guide/two.md'),
    );
    await ran(...one, '--yes');
    expect(there()).toContain('two.md');
    await ran(...line, '--yes');
    expect(there()).not.toContain('two.md');
    expect(fs.existsSync(file)).toBe(true);
  });

  it('knows the file once an uncompile took its change in, in a project with no field for paths', async () => {
    const top = newFolder();
    await initRepo(top);
    const grimspec = path.join(top, 'Book.grimspec');
    const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
    const empty = await openProject(scriv);
    removeCustomField(empty, TARGET_FILE_FIELD);
    await saveProject(empty);
    const file = path.join(top, 'Book.md');
    const rest = [grimspec, '-o', file] as const;
    expect((await ran('project', 'compile', ...rest)).exit).toBe(EXIT.done);
    await stageProject(top, 'Book.md');
    await commitFiles(top, {}, 'The project');
    const text = () => fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text().replace('First', 'The first'));
    const taken = await ran('project', 'uncompile', ...rest, '--no-input');
    expect(taken).toMatchObject({ exit: EXIT.done });
    const opened = await openProject(scriv);
    flatten(opened.binder).find(({ id }) => id === 'PART')!.title = 'Another';
    await saveProject(opened);
    expect((await ran('project', 'compile', ...rest)).exit).toBe(EXIT.done);
    expect([text().includes('The first'), text().includes('Another')]).toEqual([true, true]);
  });
});

describe('project compile, after item ingest --field', () => {
  it.each(['a graph with no Ingest settings', 'no graph'])(
    'writes the file that came in, with %s',
    async (kind) => {
      const { top, grimspec, scriv, project } = await compiledOnce();
      const file = path.join(grimspec, COMPILE_GRAPH_FILE);
      if (kind === 'no graph') {
        fs.rmSync(file);
      } else {
        fs.writeFileSync(file, writeGraph(await scrivenerGraph(await readModel(scriv))));
      }
      const more = path.join(top, 'more');
      const page = path.join(more, 'three.md');
      writeFiles([[page, '# Three\n\nThe third page.\n']]);
      const ingest = ['item', 'ingest', ...project, 'id:PART', more, '--field', TARGET_FILE_FIELD];
      expect((await ran(...ingest, '--quiet')).exit).toBe(EXIT.done);
      const { stderr, exit } = await ran('project', 'compile', ...project, '-o', more);
      expect([stderr, exit]).toEqual([expect.not.stringContaining('something else'), EXIT.done]);
    },
  );
});

describe('project compile, of a file whose change came into a page', () => {
  const EDIT = 'The second page, by my other editor.';

  /** Once the pages compiled and git has them, another editor changes `two.md`. */
  async function editedPage() {
    const opened = await compiledOnce();
    const { top, line, at, scriv } = opened;
    await ran(...line);
    await stageProject(top, 'docs');
    await commitFiles(top, {}, 'The project');
    const read = (file: string) => fs.readFileSync(at(file), 'utf8');
    const edit = (to: string) =>
      fs.writeFileSync(at('two.md'), read('two.md').replace(/The second page.*/, to));
    edit(EDIT);
    const folders = fs.readdirSync(scriv, { recursive: true, encoding: 'utf8' });
    const before = folders
      .map((file) => path.join(scriv, file))
      .filter((file) => fs.statSync(file).isFile())
      .map((file) => [file, fs.readFileSync(file)] as const);
    /** Puts the project back as it was before the change came in, as git does. */
    const takeBack = () => before.forEach(([file, held]) => fs.writeFileSync(file, held));
    /** Changes the text of the page alone, in the project. */
    async function rewrite() {
      const { binder } = await openProject(scriv);
      const { id } = flatten(binder).find(
        ({ metadata }) => metadata?.custom[TARGET_FILE_FIELD] === 'two.md',
      )!;
      const content = path.join(scriv, 'Files', 'Data', id, 'content.rtf');
      const text = fs.readFileSync(content, 'latin1');
      expect(text).toContain('The second');
      fs.writeFileSync(content, text.replace('The second', 'The 2nd'), 'latin1');
    }
    const uncompile = (...more: string[]) =>
      ran(
        'project',
        'uncompile',
        ...opened.project,
        '--allow-tools',
        '-o',
        opened.docs,
        '--no-input',
        ...more,
      );
    return { ...opened, read, edit, takeBack, rewrite, uncompile };
  }

  it.each(['uncompile', 'ingest'] as const)(
    'writes the page after a later change of it, once an %s took the change in',
    async (way) => {
      const opened = await editedPage();
      expect((await opened[way]()).exit).toBe(EXIT.done);
      await opened.rewrite();
      expect((await ran(...opened.line)).exit).toBe(EXIT.done);
      expect(opened.read('two.md')).toContain('The 2nd page, by my other editor.');
    },
  );

  it.each(['uncompile', 'ingest'] as const)(
    'leaves the file where git took the change of an %s back',
    async (way) => {
      const opened = await editedPage();
      await opened[way]();
      opened.takeBack();
      const { stdout, exit } = await ran(...opened.line);
      expect(exit).toBe(EXIT.failed);
      expect(stdout).not.toContain(opened.at('two.md'));
      expect(opened.read('two.md')).toContain(EDIT);
    },
  );

  it('fails the uncompile where the record can not be written, once the project has the change', async () => {
    const opened = await editedPage();
    const rename = disk.rename.bind(disk);
    let writes = 0;
    vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
      // The first write marks the record before the save, and the second one is after it.
      if (to.endsWith(WRITTEN_FILES) && (writes += 1) > 1) {
        throw new Error('EACCES: permission denied');
      }
      await rename(from, to);
    });
    const { stderr, exit } = await ran(
      'project',
      'uncompile',
      ...opened.project,
      '-o',
      opened.docs,
      '--no-input',
    );
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('The project could not keep a record of the files that came in.');
    vi.restoreAllMocks();
    expect((await opened.uncompile()).stdout).not.toContain('two.md');
  });

  it('leaves the file with a change since, and after a dry run', async () => {
    const opened = await editedPage();
    await opened.uncompile('--dry-run');
    await opened.rewrite();
    expect((await ran(...opened.line)).exit).toBe(EXIT.failed);
    await opened.uncompile();
    opened.edit('Yet more words.');
    expect((await ran(...opened.line)).exit).toBe(EXIT.failed);
    expect(opened.read('two.md')).toContain('Yet more words.');
  });

  it('leaves a file that an uncompile took only in part', async () => {
    const opened = await editedPage();
    // The project changed the same words, so those of the file stay out.
    await opened.rewrite();
    const text = opened.read('two.md');
    fs.writeFileSync(
      opened.at('two.md'),
      text.replace('# Two', '# Other').replace('The second', 'The third'),
    );
    expect((await opened.uncompile()).exit).not.toBe(EXIT.done);
    expect((await ran(...opened.line)).exit).toBe(EXIT.failed);
    expect(opened.read('two.md')).toContain('# Other');
  });

  it.each([
    ['never removes a new file whose page the project lost', true],
    ['removes a new file whose page moved', false],
  ])('%s', async (_, isLost) => {
    const opened = await editedPage();
    const words = '::: {file="new.md"}\n\n# New\nOnly copy of my words.\n\n:::';
    fs.writeFileSync(opened.at('new.md'), words);
    expect((await opened.uncompile()).stdout).toContain('new.md');
    if (isLost) {
      opened.takeBack();
    }
    await opened.change((project, page) => {
      page('one.md').title = 'First';
      if (!isLost) {
        setCustomField(project, page('new.md'), TARGET_FILE_FIELD, 'guide/new.md');
      }
    });
    await ran(...opened.line, '--yes');
    expect(opened.there().includes('new.md')).toBe(isLost);
  });

  it('leaves a file that the project holds otherwise, also where another change stayed out', async () => {
    const opened = await editedPage();
    const NEW = '# New\n\nMy words.\n';
    fs.writeFileSync(opened.at('new.md'), NEW);
    const one = opened.read('one.md');
    fs.writeFileSync(opened.at('one.md'), one.replace('::: {file', '::: {.x file'));
    expect((await opened.uncompile()).exit).not.toBe(EXIT.done);
    await opened.change((_, page) => void (page('two.md').title = 'x'));
    expect((await ran(...opened.line)).exit).toBe(EXIT.failed);
    expect(opened.read('new.md')).toBe(NEW);
  });
});
