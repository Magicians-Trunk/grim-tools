import { memoryProject, openProject } from '../../test/open-project.ts';
import { placesIn, rearranged } from './binder-places.ts';
import { flatten } from 'scriv-tools';
import { expect, it } from 'vite-plus/test';

it('puts each item in at its place among those that stay, whatever order they come in', async () => {
  const { dir, files, id } = await memoryProject({
    items: [
      { key: 'one', title: 'One' },
      { key: 'two', title: 'Two' },
      { key: 'three', title: 'Three' },
    ],
  });
  const { project } = await openProject(files, dir);
  const items = new Map(flatten(project.binder).map((item) => [item.id, item]));
  const { parent } = placesIn(project.binder).get(id('one'))!;
  rearranged(project, new Set([id('two')]), [
    { item: items.get(id('one'))!, parent: parent!, index: 1 },
    { item: items.get(id('two'))!, parent: parent!, index: 0 },
  ]);
  expect(items.get(parent!)!.children.map(({ title }) => title)).toEqual(['Two', 'One', 'Three']);
});

it('puts an item in beside those that stood beside it, where some of them went', async () => {
  const { dir, files, id } = await memoryProject({
    items: ['A', 'B', 'C', 'D'].map((title) => ({ key: title, title })),
  });
  const beside = ['A', 'gone', 'B', 'C', 'D'].map((key) => (key === 'gone' ? key : id(key)));
  /** The titles once some items left, and some of them came back. */
  async function titlesAfter(leaves: string[], comes: string[], by: string[] | undefined) {
    const { project } = await openProject(files, dir);
    const places = placesIn(project.binder);
    const { parent } = places.get(id('A'))!;
    rearranged(project, new Set(leaves.map(id)), []);
    rearranged(
      project,
      new Set(),
      comes.map((key) => ({
        item: places.get(id(key))!.item,
        parent: parent!,
        index: beside.indexOf(id(key)),
        beside: by,
      })),
    );
    return placesIn(project.binder)
      .get(parent!)!
      .item.children.map(({ title }) => title);
  }
  expect(await titlesAfter(['A', 'C'], ['C', 'A'], beside)).toEqual(['A', 'B', 'C', 'D']);
  expect(await titlesAfter(['A', 'B', 'C', 'D'], ['B', 'D'], beside)).toEqual(['B', 'D']);
  // Without a word of what stood beside it, an item goes by its place alone.
  expect(await titlesAfter(['C'], ['C'], undefined)).toEqual(['A', 'B', 'D', 'C']);
  expect(await titlesAfter(['C'], ['C'], ['other'])).toEqual(['A', 'B', 'D', 'C']);
});
