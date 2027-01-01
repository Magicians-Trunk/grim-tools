/** Write, and the post nodes after it, in the run of a whole compile. */
import * as path from 'pathe';
import {
  bytesIfThere,
  isThere,
  isMarkdownFile,
  readStepOutput,
  textBytes,
  utf8Text,
} from 'scriv-tools';
import type { CompileOutput, WrittenFile } from 'scriv-tools';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { scriptsIn } from '../compile/planned-steps.ts';
import { filesOfNodes, knownFile } from './node-files.ts';
import { runPostNodes } from './run-chain.ts';
import { writeInto } from './run-folder.ts';
import { leftNone, realFolder, refuseStray, runEnded } from './run-places.ts';
import {
  filesUnder,
  placeIn,
  refuseFailed,
  refuseStopped,
  scripted,
  toolsOf,
  watched,
} from './run-state.ts';
import type { Run } from './run-state.ts';
import type { WholeFiles } from './whole-compile.ts';

/** The text of each Markdown file in the run's output folder, by its path from there. */
async function markdownIn(run: Run): Promise<Map<string, string>> {
  const files = await filesUnder(run, run.folder.output);
  const texts = new Map<string, string>();
  for (const file of files.filter(isMarkdownFile)) {
    texts.set(file, await run.tools.read(path.join(run.folder.output, file)));
  }
  return texts;
}

/** Stops where the script in Write's place names a file that is not there. */
async function refuseUnwritten(run: Run, tool: string, files: readonly string[]): Promise<void> {
  for (const file of files) {
    if (!(await isThere(run.fileSystem, path.resolve(run.folder.output, file)))) {
      const why = `the script in place of Write, ${tool}, names a file that it did not write: ${file}`;
      throw runEnded(run.inPlace !== undefined, why);
    }
  }
}

/**
 * Writes the compiled files where the run works, or runs the script that writes them. A stop ends the
 * write before the next file. A file that stays as it is, is one of the kept ones, so no node takes it.
 */
async function written(
  run: Run,
  graph: CompileGraph,
  files: ReadonlyMap<string, string | Uint8Array>,
): Promise<{ written: string[]; kept: string[]; writeScript?: string }> {
  const write = scriptsIn(graph).find(({ type }) => type === 'write');
  refuseStopped(run);
  if (write !== undefined) {
    const artifact = readStepOutput(await scripted(run, graph, write));
    await refuseUnwritten(run, write.script.tool, artifact.written);
    return { written: artifact.written, kept: [], writeScript: write.script.tool };
  }
  const full = [...files].map(
    ([file, content]) => [path.join(run.folder.output, file), content] as const,
  );
  const saved: string[] = [];
  const kept: string[] = [];
  for (const [file, content] of full) {
    // A copy that a tool before Write got can be one that nothing may write.
    await run.copies?.remove(path.relative(run.folder.output, file));
    if (run.inPlace === undefined) {
      await writeInto(run.fileSystem, file, content);
      saved.push(file);
    } else if (await run.inPlace.write(file, content)) {
      saved.push(file);
    } else {
      kept.push(file);
    }
    refuseStopped(run);
  }
  return { written: saved, kept };
}

/**
 * Each file, by its full path, with the bytes that its write left. A script in the place of Write leaves
 * its own, which it reads from the disk.
 */
async function bytesOf(
  run: Run,
  { written: saved, writeScript }: { written: readonly string[]; writeScript?: string },
  files: ReadonlyMap<string, string | Uint8Array>,
): Promise<Map<string, Uint8Array>> {
  const bytes = new Map<string, Uint8Array>();
  for (const each of saved) {
    const file = path.resolve(run.folder.output, each);
    const content = files.get(path.relative(run.folder.output, file));
    const own = typeof content === 'string' ? textBytes(content) : content;
    bytes.set(
      file,
      writeScript === undefined ? own! : new Uint8Array(await run.fileSystem.readFile(file)),
    );
  }
  return bytes;
}

/**
 * Writes the files, by their paths in the output folder, and runs the post nodes on them. None runs
 * where the one file of a compile to one file stays, since a node can read or change it by its name.
 */
async function processed(
  run: Run,
  graph: CompileGraph,
  files: ReadonlyMap<string, string | Uint8Array>,
) {
  const compiled = [...files.keys()].map((file) => path.join(realFolder(run), file));
  return await watched(run, compiled, async () => {
    const wroteFiles = await written(run, graph, files);
    const { writeScript, ...saved } = wroteFiles;
    const before = run.inPlace === undefined ? new Map() : await bytesOf(run, wroteFiles, files);
    const place = { ...placeIn(run), ...saved };
    const { tools, printed } = await toolsOf(run, 'post', saved.written);
    const isKept = !run.toFolder && saved.kept.includes(place.savedAs);
    const ran = isKept
      ? { nodes: {}, stopped: [] }
      : await runPostNodes(graph, place, tools, run.stop);
    const byNodes = filesOfNodes(graph, place, ran);
    for (const [file, bytes] of before) {
      const now = await bytesIfThere(run.fileSystem, file);
      if (now !== undefined) {
        run.inPlace!.left?.(file, knownFile(byNodes, file, bytes, now));
      }
    }
    refuseFailed(run, graph, ran, printed);
    return { writeScript, ...saved };
  });
}

/** Writes the compiled files, runs the post nodes on them, and reads the text of what they left. */
export async function finished(
  run: Run,
  graph: CompileGraph,
  files: readonly WrittenFile[],
): Promise<WholeFiles> {
  const real = realFolder(run);
  refuseStray(real, files);
  const inside = new Map(files.map(({ file, text }) => [path.relative(real, file), text]));
  const { writeScript, written: saved } = await processed(run, graph, inside);
  const left = await markdownIn(run);
  refuseStopped(run);
  const { output } = run.folder;
  const own = saved.map((file) => path.relative(output, path.resolve(output, file)));
  // A file that a node names, and that no tool wrote, is not one that the compile made.
  (await run.copies?.untouched(own))?.forEach((file) => left.delete(file));
  const texts = new Map<string, string>();
  for (const { file } of files) {
    const text = left.get(path.relative(real, file));
    if (text === undefined) {
      throw leftNone(file, writeScript);
    }
    texts.set(file, text);
  }
  const made = [...left].filter(([file]) => !inside.has(file));
  return {
    texts,
    made: new Map(made.map(([file, text]) => [path.join(real, file), text])),
    ...(writeScript === undefined ? {} : { writeScript }),
  };
}

/** Writes the compiled files, runs the post nodes on them, and reads what they left of each. */
export async function wrote(
  run: Run,
  graph: CompileGraph,
  files: readonly CompileOutput[],
): Promise<CompileOutput[]> {
  const real = realFolder(run);
  const full = files.map((each) => ({ ...each, full: path.resolve(each.file) }));
  if (run.inPlace === undefined) {
    refuseStray(
      real,
      full.map((each) => ({ file: each.full })),
    );
  }
  const inside = new Map(full.map((each) => [path.relative(real, each.full), each.content]));
  const { writeScript, written: saved } = await processed(run, graph, inside);
  const given = new Map(full.map((each) => [path.relative(real, each.full), each.file]));
  const left: CompileOutput[] = [];
  for (const at of saved) {
    const inFolder = path.relative(run.folder.output, path.resolve(run.folder.output, at));
    const file = given.get(inFolder) ?? path.join(real, inFolder);
    const bytes = await bytesIfThere(run.fileSystem, path.join(run.folder.output, inFolder));
    if (bytes !== undefined) {
      const isText = typeof inside.get(inFolder) === 'string' || isMarkdownFile(file);
      left.push({
        file,
        content: isText ? utf8Text(bytes).text : bytes,
      });
    } else if (run.inPlace === undefined) {
      throw leftNone(file, writeScript);
    }
  }
  refuseStopped(run);
  return left;
}
