/**
 * The whole compile of a project, with the tools of its graph on copies of the files on the disk, as
 * Check the round trip of an ingest runs it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import { openProject, readModel, targetFileField, textBytes } from 'scriv-tools';
import type { CompileOutput } from 'scriv-tools';
import { takeInOutside } from 'scriv-tools/cli';
import { vi } from 'vite-plus/test';
import { compileRoundTrip } from '../src/compile/round-trip.ts';
import { orderAt } from '../src/cli/graph-order-reader.ts';
import { ToolConsent } from '../src/cli/tool-consent.ts';
import { Told, toolRun } from '../src/cli/tool-run.ts';
import type { Ran } from './cli-streams.ts';

/** Whether a file of the compile is on the disk as the compile left it. */
const isOnDisk = ({ file, content }: CompileOutput) =>
  fs.existsSync(file) &&
  Buffer.from(typeof content === 'string' ? textBytes(content) : content).equals(
    fs.readFileSync(file),
  );

/** Runs the compile, and gives its files as the tools left them. */
async function compiled(
  { scriv, grimspec, docs }: { scriv: string; grimspec: string; docs: string },
  told: Told,
): Promise<CompileOutput[]> {
  const run = toolRun({}, new ToolConsent({ 'allow-tools': true }, told.warn), told);
  try {
    const project = await openProject(scriv, disk);
    const order = orderAt(scriv, grimspec, true, { run });
    await takeInOutside(project, order.files);
    const field = targetFileField(project)!;
    const target = { output: docs, field, writesNothing: true };
    const tools = (await order.compile!(await readModel(project), {}, target))!;
    return await tools.finish(await compileRoundTrip(tools.model, docs, { field }));
  } finally {
    await run.end();
  }
}

/**
 * Runs the compile of a project on copies, with a yes to its tools.
 *
 * @param place - The project, and the folder that it compiles to.
 * @param compares - Whether a file that differs from the one on the disk gives the exit code for it.
 * @returns What the run said, as a command tells it.
 */
export async function onCopies(
  place: Parameters<typeof compiled>[0],
  compares: boolean,
): Promise<Ran> {
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const told = new Told();
  let exit: ExitCode = EXIT.done;
  let failure = '';
  let files: CompileOutput[] = [];
  try {
    files = await compiled(place, told);
    exit = told.exitOf(compares && !files.every(isOnDisk) ? EXIT.difference : EXIT.done);
  } catch (failed) {
    exit = EXIT.failed;
    failure = failed instanceof Error ? failed.message : String(failed);
  }
  const stderr = `${err.mock.calls.map(([chunk]) => String(chunk)).join('')}${failure}`;
  err.mockRestore();
  return { stdout: files.map(({ file }) => `${path.resolve(file)}\n`).join(''), stderr, exit };
}
