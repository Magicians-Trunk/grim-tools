import * as path from 'node:path';
import { refusalOf, unreadFiles } from '../../test/fixture-project.ts';
import { describe, expect, it } from 'vite-plus/test';
import { isFailedRead, memoryFiles, textBytes } from 'scriv-tools';
import { fixtureGraph } from '../../test/graphs.ts';
import type { CompileGraph } from './compile-graph.ts';
import { readGraph, writeGraph } from './graph-json.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';
import {
  graphFileBeside,
  grimSpecGraphFile,
  keptGraph,
  readGrimSpecGraph,
} from './grimspec-graph.ts';

const GRIMSPEC = path.join(path.sep, 'work', 'Book.grimspec');
const FILE = path.join(GRIMSPEC, COMPILE_GRAPH_FILE);

/** A project opened through the .grimspec, which keeps the graph in its file. */
async function keeping(graph: CompileGraph | undefined) {
  const files = memoryFiles([[path.join(GRIMSPEC, 'Book.scriv', 'Book.scrivx'), textBytes('')]]);
  if (graph !== undefined) {
    await files.writeAll([[FILE, textBytes(writeGraph(graph))]]);
  }
  return { grimspec: GRIMSPEC, files };
}

describe('grimSpecGraphFile', () => {
  it("is the file at the top of the project's .grimspec, and none without one", () => {
    expect(grimSpecGraphFile({ grimspec: GRIMSPEC })).toBe(FILE);
    expect(grimSpecGraphFile({ grimspec: undefined })).toBeUndefined();
  });
});

describe('keptGraph', () => {
  it('is the graph in a file, with no check of it, and none where no file is', async () => {
    const graph = fixtureGraph();
    const { files } = await keeping(graph);
    expect(await keptGraph(files.promises, FILE)).toEqual(readGraph(writeGraph(graph)));
    expect(await keptGraph((await keeping(undefined)).files.promises, FILE)).toBeUndefined();
  });

  it("is in the window beside the project's folder", () => {
    expect(graphFileBeside('/Book.scriv')).toBe('/grimspec.compile-graph.json');
  });
});

describe('readGrimSpecGraph', () => {
  it('reads none for a project without a .grimspec, or a .grimspec without a graph', async () => {
    expect(await readGrimSpecGraph({ grimspec: undefined, files: memoryFiles() })).toBeUndefined();
    expect(await readGrimSpecGraph(await keeping(undefined))).toBeUndefined();
  });

  it('reads the graph that the .grimspec keeps', async () => {
    const graph = readGraph(writeGraph(fixtureGraph()));
    expect(await readGrimSpecGraph(await keeping(graph))).toEqual(graph);
  });

  it('reads the graph alone of files held by their path alone', async () => {
    const graph = readGraph(writeGraph(fixtureGraph()));
    const { files, asked } = unreadFiles(GRIMSPEC, (await keeping(graph)).files);
    expect(await readGrimSpecGraph({ grimspec: GRIMSPEC, files })).toEqual(graph);
    expect(asked).toEqual([COMPILE_GRAPH_FILE]);
  });

  it('stops on a graph whose read fails, and takes it for no project without a graph', async () => {
    const { files: held } = await keeping(readGraph(writeGraph(fixtureGraph())));
    const { files, locked } = unreadFiles(GRIMSPEC, held);
    locked.add(COMPILE_GRAPH_FILE);
    const failed: unknown = await readGrimSpecGraph({ grimspec: GRIMSPEC, files }).catch(
      (error: unknown) => error,
    );
    expect(isFailedRead(failed)).toBe(true);
    expect(String(failed)).toContain(refusalOf(COMPILE_GRAPH_FILE));
  });

  it('stops on a graph with faults, with each of them', async () => {
    const graph = readGraph(writeGraph(fixtureGraph()));
    graph.display = 'nowhere';
    await expect(async () => readGrimSpecGraph(await keeping(graph))).rejects.toThrow(
      `The compile graph in ${FILE} has these faults:\nThe display flag names "nowhere", which is no node.`,
    );
  });
});
