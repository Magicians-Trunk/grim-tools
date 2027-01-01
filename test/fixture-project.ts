/**
 * The fixture project of the tests: a folder that holds a page with a target file, an untitled
 * heading, and an item that the compile leaves out. `fixture-files.ts` makes its files.
 */
import * as path from 'node:path';
import { memoryFiles, openInMemory, readModel, textBytes } from 'scriv-tools';
import type { MemoryFiles, Project, ScrivenerModel } from 'scriv-tools';
import { COMPILE_GRAPH_FILE } from '../src/grimspec/grimspec-format.ts';
import { inGrimSpec } from '../src/grimspec/grimspec-project.ts';
import type { GrimSpecModel } from '../src/grimspec/grimspec-project.ts';
import { compiledBy } from '../src/compile/graph-order.ts';
import type { Runs } from '../src/compile/chain-path.ts';
import type { CompileGraph } from '../src/graph/compile-graph.ts';
import { writeGraph } from '../src/graph/graph-json.ts';
import { fixtureFiles } from './fixture-files.ts';

/** The made-up folder of the project in memory. */
const FIXTURE_FOLDER = path.join(path.sep, 'fixtures', 'Fixture.scriv');

/** Each file of the fixture, made once for the test file. */
const HELD = await fixtureFiles();

/** A copy of each file of the fixture, by its path under `dir`. */
export const fixtureCopy = (dir: string): [string, Uint8Array][] =>
  HELD.map(([file, bytes]) => [path.join(dir, file), bytes.slice()]);

/** The fixture project in memory, a copy of its own, with these files over its own. */
const fixtureProject = (changed: readonly [string, Uint8Array][]): Promise<Project> =>
  openInMemory(FIXTURE_FOLDER, memoryFiles([...fixtureCopy(FIXTURE_FOLDER), ...changed]));

/** The fixture's model, of a `.scriv` with no `.grimspec`. */
export const fixtureModel = async (
  changed: readonly [string, Uint8Array][] = [],
): Promise<GrimSpecModel> => inGrimSpec(await readModel(await fixtureProject(changed)), undefined);

/** The fixture's model, whose page holds this RTF, with these styles by their IDs, and these files. */
export function modelWithPage(
  rtf: string,
  styles: readonly string[] = [],
  files: Readonly<Record<string, string>> = {},
): Promise<GrimSpecModel> {
  const page = path.join(FIXTURE_FOLDER, 'Files', 'Data', 'INTRO');
  return fixtureModel([
    [path.join(page, 'content.rtf'), textBytes(`{\\rtf1\\ansi ${rtf}}`)],
    [path.join(page, 'content.styles'), textBytes(styles.join(','))],
    ...Object.entries(files).map(([name, text]): [string, Uint8Array] => [
      path.join(page, name),
      textBytes(text),
    ]),
  ]);
}

/** The model, whose `.grimspec` keeps this graph. */
export async function keepingGraph(
  model: ScrivenerModel,
  graph: CompileGraph,
): Promise<GrimSpecModel> {
  const grimspec = path.join(path.dirname(model.project.dir), 'Fixture.grimspec');
  await model.project.files.writeAll([
    [path.join(grimspec, COMPILE_GRAPH_FILE), textBytes(writeGraph(graph))],
  ]);
  return inGrimSpec(model, grimspec);
}

/** The model, whose compile runs in the order of this graph. */
export const ordered = (model: GrimSpecModel, graph: CompileGraph, runs?: Runs): GrimSpecModel =>
  compiledBy(model, graph, runs);

/** Files held by their paths alone. */
export interface UnreadFiles {
  files: MemoryFiles;
  /** The path inside the folder of each file that a call read, in order. */
  asked: string[];
  /** The files, by their paths inside the folder, whose reads fail. */
  locked: Set<string>;
}

/** What stops the read of a file that a test locks, which names the file as a disk does. */
export const refusalOf = (file: string) => `EACCES: permission denied, open '${file}'`;

/** Files, each held by its path alone, which the first call that needs one reads. */
export function unreadFiles(dir: string, held: MemoryFiles): UnreadFiles {
  const asked: string[] = [];
  const locked = new Set<string>();
  const files = memoryFiles([], held.all().keys(), {
    async read(file) {
      const inside = path.relative(dir, file);
      if (locked.has(inside)) {
        throw new Error(refusalOf(inside));
      }
      asked.push(inside);
      return await held.promises.readFile(file);
    },
  });
  return { files, asked, locked };
}

/** The fixture's model, with each of its documents held by its path alone. */
export async function unreadModel() {
  const held = memoryFiles(fixtureCopy(FIXTURE_FOLDER));
  const unread = unreadFiles(FIXTURE_FOLDER, held);
  const model = inGrimSpec(
    await readModel(await openInMemory(FIXTURE_FOLDER, unread.files)),
    undefined,
  );
  unread.asked.length = 0;
  return { model, ...unread };
}
