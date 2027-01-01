/** The files of a compile that the nodes after it had, by their inputs and their output artifacts. */
import * as path from 'pathe';
import { sameBytes, stepOutput } from 'scriv-tools';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { everyNode } from '../graph/levels.ts';
import { postInputFiles } from '../graph/post-inputs.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import type { ChainRun, SavedCompile } from './run-chain.ts';

/** What the nodes after a compile had of its files. */
export interface NodeFiles {
  /** The full path of each file that a node took or made. */
  files: ReadonlySet<string>;
  /**
   * Whether a tool ran whose files the run can't name: its node has no inputs, or a script prints them.
   * It can have changed any file.
   */
  hasUnnamed: boolean;
}

/** A file that a compile wrote, as the project knows it once the nodes after the write ended. */
export interface KnownFile {
  /** The bytes that the compile and its nodes left. Someone changed a file that has others now. */
  bytes: Uint8Array;
  /** A node or a person changed the file while the nodes ran, and the run can't tell which. */
  unsure?: true;
}

/**
 * The bytes by which the project knows a file, once the nodes after its write ended.
 *
 * @param nodes - What the nodes had, as `filesOfNodes` gives it.
 * @param file - The full path of the file.
 * @param wrote - The bytes that the write left.
 * @param now - The bytes that it has now.
 */
export function knownFile(
  { files, hasUnnamed }: NodeFiles,
  file: string,
  wrote: Uint8Array,
  now: Uint8Array,
): KnownFile {
  if (files.has(file) || sameBytes(wrote, now)) {
    return { bytes: now };
  }
  return hasUnnamed ? { bytes: now, unsure: true } : { bytes: wrote };
}

/**
 * What the nodes of a run had of the files of the compile.
 *
 * @param graph - The graph that ran.
 * @param saved - What the compile saved, and where.
 * @param ran - How each node ended.
 */
export function filesOfNodes(
  graph: CompileGraph,
  saved: SavedCompile,
  { nodes }: Pick<ChainRun, 'nodes'>,
): NodeFiles {
  const outputs = new Map([[WRITE_NODE, stepOutput({ written: saved.written })]]);
  const found = new Set<string>();
  for (const [id, { artifact }] of Object.entries(nodes)) {
    if (artifact !== undefined) {
      outputs.set(id, artifact);
      artifact.written.forEach((file) => found.add(file));
    }
  }
  const listed = saved.written.map((file) => path.relative(saved.outputFolder, file));
  const sources = { ...saved, listed, outputs, printed: new Map() };
  let hasUnnamed = false;
  for (const [id, { type, settings }] of everyNode(graph)) {
    if (id in nodes && settings !== undefined && 'inputs' in settings) {
      const { inputs } = settings;
      postInputFiles(inputs, sources).forEach((file) => found.add(file));
      const isNamed = inputs.length > 0 && inputs.every((source) => !('script' in source));
      hasUnnamed ||= type !== 'make-project' && !isNamed;
    }
  }
  return { files: found, hasUnnamed };
}
