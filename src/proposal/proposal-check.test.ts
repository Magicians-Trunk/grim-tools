import * as path from 'pathe';
import { fixtureGraph } from '../../test/graphs.ts';
import { saveNoted } from '../../test/open-project.ts';
import { setFormatChoices } from 'scriv-tools';
import {
  deleteDocument,
  memoryProject,
  openProject,
  saveOpen,
  saveParagraphs,
  trashDocument,
} from '../../test/open-project.ts';
import { propose } from '../../test/proposing.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { writeIn } from '../grimspec/file-steps.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import { besideProject, inWindow } from '../grimspec/kept-files.ts';
import type { OpenProject } from './open-project.ts';
import { checkProposal } from './proposals.ts';
import {
  flatten,
  listFormats,
  memoryFiles,
  newBinderItem,
  setCompileChoices,
  setKeptGroup,
  textBytes,
} from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';

/** Has the project compile with a folder as its front matter. */
async function compilesFront(opened: OpenProject, folder: string) {
  const [format] = await listFormats(opened.project);
  setFormatChoices(opened.project, format!, { frontMatter: folder });
  await saveOpen(opened);
}

/** A project with a folder, a page that links to another, and a page with placeholders. */
async function fixture(
  starting: (opened: OpenProject, id: (key: Key) => string) => unknown = () => {},
) {
  const { dir, files, id } = await memoryProject<Key>({
    items: [
      { key: 'part', title: 'Licence', type: 'Folder', children: [{ title: 'T', text: 'MIT' }] },
      {
        key: 'linking',
        title: 'Linking',
        text: (of) => [
          {
            text: [
              { text: 'see ' },
              { text: 'Target', link: { kind: 'document', id: of('target') } },
            ],
          },
        ],
      },
      { key: 'target', title: 'Target', text: 'aimed at' },
      { key: 'counted', title: 'Counted', text: 'Figure <$n:figure> and <$n:figure> by <$author>' },
    ],
  });
  const opened = await openProject(memoryFiles([...files.all()]), dir);
  await starting(opened, id);
  return { opened, id };
}

type Key = 'part' | 'linking' | 'target' | 'counted';

/** The whole check of a proposal that `change` makes in the fixture. */
async function wholeCheck(
  change: (copy: OpenProject, id: (key: Key) => string) => unknown,
  starting?: Parameters<typeof fixture>[0],
) {
  const { opened, id } = await fixture(starting);
  await propose(opened, 'p', (copy) => change(copy, id));
  return checkProposal(opened, 'p');
}

/** What a proposal that `change` makes breaks in the fixture. */
const checked = async (...given: Parameters<typeof wholeCheck>) =>
  (await wholeCheck(...given)).problems;

/** Has the project keep the compile group Current Selection. */
async function keepsSelection(opened: OpenProject) {
  await setKeptGroup(opened.project, { kind: 'selection', ids: [] });
  await saveOpen(opened);
}

/** Has the compile take only the documents that the binder has selected, by its contents filter. */
async function filtersSelection(opened: OpenProject) {
  await setCompileChoices(opened.project, { filter: { field: 'selection', keep: true } });
  await saveOpen(opened);
}

/** Gives the project's `.grimspec` a compile graph. */
const keepsGraph = (opened: OpenProject, graph: ReturnType<typeof fixtureGraph>) =>
  writeIn(
    opened.files.promises,
    inWindow(opened.project.dir, besideProject(COMPILE_GRAPH_FILE)),
    textBytes(writeGraph(graph)),
  );

/** An item of the binder, as the project holds it. */
const itemOf = (opened: OpenProject, id: string) =>
  flatten(opened.project.binder).find((item) => item.id === id)!;

/** Gives the project a Trash folder, which the fixture has none of. */
async function withTrash(opened: OpenProject) {
  opened.project.binder.push(newBinderItem('TrashFolder', 'Trash'));
  await saveOpen(opened);
}

/** Moves the target to a Trash folder of its own. */
async function trashed(opened: OpenProject, id: (key: Key) => string) {
  await withTrash(opened);
  await trashDocument(opened, id('target'));
}

/** Gives the project a broken bookmark and a compile warning of its own. */
async function broken(opened: OpenProject, id: (key: Key) => string) {
  itemOf(opened, id('target')).bookmarks = [{ binderId: 'GONE', title: '' }];
  await saveOpen(opened);
  await compilesFront(opened, id('part'));
}

/**
 * Takes every compile format out of the project's files. The window never takes out a project's
 * last format, so the test does it here.
 */
const formatless = async (opened: OpenProject) =>
  saveOpen(opened, { removedFormats: await listFormats(opened.project) });

/** Has the compile of each version find an image beside the project. */
function beside(opened: OpenProject) {
  const folder = path.dirname(opened.project.dir);
  const reads = memoryFiles([[path.join(folder, 'beside.svg'), textBytes('<svg/>')]]).promises;
  opened.proposals = {
    ...opened.proposals,
    withOutsideFiles: (model) => ({ ...model, imageSource: { folder, reads } }),
  };
}

describe('the check of a proposal before review', () => {
  it('finds nothing in a proposal that breaks nothing', async () => {
    expect(
      await checked((copy, id) =>
        saveParagraphs(copy, id('target'), [{ text: [{ text: 'aimed' }] }]),
      ),
    ).toEqual([]);
  });

  it('names a document whose link goes to a document the proposal deletes, not one it trashes', async () => {
    expect(await checked((copy, id) => trashDocument(copy, id('target')), withTrash)).toEqual([]);
    expect(await checked((copy, id) => deleteDocument(copy, id('target')), trashed)).toEqual([
      '“Linking” links to a document that is not in the project.',
    ]);
  });

  it('names a document whose new link goes to a comment it does not hold, not one it holds', async () => {
    expect(
      await checked((copy, id) =>
        saveNoted(
          copy,
          id('target'),
          [{ text: 'held' }],
          [{ text: [{ text: 'note', link: { kind: 'comment', id: 'gone' } }] }],
        ),
      ),
    ).toEqual(['“Target” links to a comment that it does not hold.']);
  });

  it("names a bookmark, an item's or the project's, to a document that is not there", async () => {
    expect(
      await checked(async (copy, id) => {
        itemOf(copy, id('target')).bookmarks = [
          { binderId: 'GONE', title: '' },
          { destination: 'https://example.com', title: 'Web' },
        ];
        copy.project.projectBookmarks = [
          { binderId: 'ALSO-GONE', title: '' },
          { binderId: id('linking'), title: '' },
        ];
        await saveOpen(copy);
      }),
    ).toEqual([
      'The project has a bookmark to a document that is not in the project.',
      '“Target” has a bookmark to a document that is not in the project.',
    ]);
  });

  it('names each placeholder the changed text loses, once, and keeps quiet about those it keeps', async () => {
    expect(
      await checked((copy, id) =>
        saveParagraphs(copy, id('counted'), [
          { text: [{ text: 'Figure <$n:figure> by someone' }] },
        ]),
      ),
    ).toEqual([
      '“Counted” loses the placeholder <$n:figure>.',
      '“Counted” loses the placeholder <$author>.',
    ]);
  });

  it('finds nothing wrong with an image beside the project, which the compile takes', async () => {
    const linked = [{ text: [{ text: '{$SCRImageLink[]=beside.svg}' }] }];
    const gone = [{ text: [{ text: '{$SCRImageLink[]=gone.svg}' }] }];
    expect(
      await checked(async (copy, id) => saveParagraphs(copy, id('target'), linked), beside),
    ).toEqual([]);
    expect(
      await checked(async (copy, id) => saveParagraphs(copy, id('target'), gone), beside),
    ).toEqual([expect.stringContaining('gone.svg')]);
  });

  it('names a warning that the compile gives only with the proposal', async () => {
    expect(await checked(async (copy, id) => compilesFront(copy, id('part')))).toEqual([
      'The compile warns: The front matter folder "Licence" is inside the Draft folder. Its items move to the front matter, and do not compile in their place in the Draft.',
    ]);
  });

  it('says why the compile stops with the proposal', async () => {
    const [problem] = await checked(async (copy) => {
      const [found] = await listFormats(copy.project);
      // Add indent per outline level stops the compile.
      found!.model.transformations!.outlineIndent!.state = 'On';
      await saveOpen(copy, { formats: [found!] });
    });
    expect(problem).toMatch(/^The compile stops: Unsupported: /);
  });

  it.each(['compile graph', 'project'])('compiles the group that the %s keeps', async (keeper) => {
    const problems = await checked(
      (copy, id) => trashDocument(copy, id('part')),
      async (opened, id) => {
        await withTrash(opened);
        const group = { kind: 'container' as const, id: id('part') };
        if (keeper === 'project') {
          await setKeptGroup(opened.project, group);
          await saveOpen(opened);
          return;
        }
        const graph = fixtureGraph();
        graph.nodes['assemble-binder'].nodes['compile-group'].settings = { group };
        const file = inWindow(opened.project.dir, besideProject(COMPILE_GRAPH_FILE));
        await writeIn(opened.files.promises, file, textBytes(writeGraph(graph)));
      },
    );
    expect(problems).toEqual([expect.stringMatching(/^The compile stops: /)]);
  });

  it.each([
    ['of the project', keepsSelection, () => {}],
    ['that the proposal brings', () => {}, keepsSelection],
  ])('compares no compile of a Current Selection %s, and says why', async (_whose, was, now) => {
    const check = await wholeCheck(async (copy, id) => {
      itemOf(copy, id('target')).bookmarks = [{ binderId: 'GONE', title: '' }];
      await compilesFront(copy, id('part'));
      await now(copy);
    }, was);
    expect(check).toEqual({
      problems: ['“Target” has a bookmark to a document that is not in the project.'],
      notCompiled: expect.stringMatching(/^The compile group is Current Selection/),
    });
  });

  it('compiles the items of a selection that the compile graph names', async () => {
    const check = await wholeCheck(
      (copy, id) => compilesFront(copy, id('part')),
      async (opened, id) => {
        const graph = fixtureGraph();
        const group = { kind: 'selection' as const, ids: [id('target')] };
        graph.nodes['assemble-binder'].nodes['compile-group'].settings = { group };
        await keepsGraph(opened, graph);
      },
    );
    expect(check).not.toHaveProperty('notCompiled');
  });

  it.each([
    ['of the project', filtersSelection, () => {}],
    ['that the proposal brings', () => {}, filtersSelection],
  ])('compares no compile with a filter on the selection %s, and says why', async (...given) => {
    const [, was, now] = given;
    const check = await wholeCheck(async (copy, id) => {
      await compilesFront(copy, id('part'));
      await now(copy);
    }, was);
    expect(check).toEqual({
      problems: [],
      notCompiled: 'The filter takes Documents in Current Selection.',
    });
  });

  it('compares the compiles where the graph skips the filter on the selection', async () => {
    const check = await wholeCheck(
      (copy, id) => compilesFront(copy, id('part')),
      async (opened) => {
        await filtersSelection(opened);
        const graph = fixtureGraph();
        graph.nodes['assemble-binder'].nodes.filter.bypassed = true;
        await keepsGraph(opened, graph);
      },
    );
    expect(check).not.toHaveProperty('notCompiled');
  });

  it('finds nothing that the project held before the proposal', async () => {
    expect(
      await checked(
        (copy, id) => saveParagraphs(copy, id('target'), [{ text: [{ text: 'new' }] }]),
        broken,
      ),
    ).toEqual([]);
  });

  it('compiles nothing in a project with no compile format', async () => {
    expect(
      await checked(
        (copy, id) => saveParagraphs(copy, id('target'), [{ text: [{ text: 'new' }] }]),
        formatless,
      ),
    ).toEqual([]);
  });
});
