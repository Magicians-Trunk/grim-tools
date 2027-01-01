import { DRAFT_GROUP, setKeptGroup } from 'scriv-tools';
import type { CompileGroup } from 'scriv-tools';
import { expect, it } from 'vite-plus/test';
import { fixtureGraph } from '../../test/graphs.ts';
import { memoryProject, openProject } from '../../test/open-project.ts';
import { startGroup } from './start-group.ts';

const PART: CompileGroup = { kind: 'container', id: 'PART' };
const LIST: CompileGroup = { kind: 'collection', id: 'LIST' };

/** A project that keeps this compile group. */
async function keeping(group: CompileGroup | undefined) {
  const { dir, files } = await memoryProject({ items: [{ key: 'one', title: 'One' }] });
  const { project } = await openProject(files, dir);
  await setKeptGroup(project, group);
  return project;
}

/** A graph that keeps this compile group. */
function graphWith(group: CompileGroup | undefined) {
  const graph = fixtureGraph();
  graph.nodes['assemble-binder'].nodes['compile-group'].settings = { group };
  return graph;
}

it("is the graph's group, else the group that the project keeps, else the Draft folder", async () => {
  const project = await keeping(LIST);
  expect(startGroup(graphWith(PART), project)).toEqual(PART);
  expect(startGroup(graphWith(DRAFT_GROUP), project)).toEqual(DRAFT_GROUP);
  expect(startGroup(graphWith(undefined), project)).toEqual(LIST);
  expect(startGroup(undefined, project)).toEqual(LIST);
  expect(startGroup(undefined, await keeping(undefined))).toEqual(DRAFT_GROUP);
});

it('takes the items that the binder has selected where the project keeps the selection', async () => {
  const project = await keeping({ kind: 'selection', ids: [] });
  expect(startGroup(undefined, project, ['A'])).toEqual({ kind: 'selection', ids: ['A'] });
  expect(startGroup(undefined, project)).toEqual({ kind: 'selection', ids: [] });
  const chosen = { kind: 'selection' as const, ids: ['B'] };
  expect(startGroup(graphWith(chosen), project, ['A'])).toEqual(chosen);
});
