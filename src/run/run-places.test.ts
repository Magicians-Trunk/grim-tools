import { memoryFiles } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { post, pre, withPosts, withPres } from '../../test/graphs.ts';
import { bypassNode } from '../graph/change-graph.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { postsReachProject } from './run-places.ts';

const PLACE = { project: '/repo/Book.scriv', output: '/out' };

/** Whether a post node of the graph can change `/repo/Book.scriv`, from the output folder `/out`. */
const reaches = (graph: CompileGraph) => postsReachProject(graph, PLACE, memoryFiles([]).promises);

describe('postsReachProject', () => {
  it.each([
    ['its arguments name the project', { arguments: ['--of=<$projectpath>'] }],
    ['its folder is in the project', { folder: '/repo/Book.scriv/Files' }],
    ['its environment holds the path', { environment: { BOOK: '/repo/Book.scriv' } }],
  ])('finds a post node where %s', async (_, settings) => {
    const graph = withPosts({ a: post('/bin/a', settings) });
    expect(await reaches(graph)).toBe(true);
    expect(await reaches(bypassNode(graph, 'a', true))).toBe(false);
  });

  it.each(['', '--project='])(
    'finds a post node after "%s" where the path has a space, and the output is around the project',
    async (option) => {
      const project = '/repo/My Book.grimspec/Book.scriv';
      const graph = withPosts({ a: post('/bin/a', { arguments: [`${option}${project}`] }) });
      const place = { project, output: '/repo' };
      expect(await postsReachProject(graph, place, memoryFiles([]).promises)).toBe(true);
    },
  );

  it("leaves out a post node that runs a format's script, with a .grimspec or none", async () => {
    const graph = withPosts({ a: post('/bin/sh', { arguments: ['<$grimspecfolder>/scripts/a'] }) });
    expect(await reaches(graph)).toBe(false);
    const kept = { ...PLACE, grimspec: '/repo/Book.grimspec' };
    expect(await postsReachProject(graph, kept, memoryFiles([]).promises)).toBe(false);
  });

  it('leaves out a post node that names only the output, and a pre-process node', async () => {
    const args = { arguments: ['<$outputfolder>'] };
    expect(await reaches(withPosts({ a: post('/bin/a', args) }))).toBe(false);
    const project = { arguments: ['<$projectpath>'] };
    expect(await reaches(withPres({ a: pre('/bin/a', project) }))).toBe(false);
  });
});
