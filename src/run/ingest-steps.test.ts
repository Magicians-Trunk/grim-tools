import { argumentsAsRead } from '../graph/post-arguments.ts';
import { describe, expect, it } from 'vite-plus/test';
import { ingestScript, withIngestScripts } from '../../test/graphs.ts';
import { BEFORE_INGEST } from '../graph/levels.ts';
import { failedSteps, runIngestSteps } from './ingest-steps.ts';
import { TOOL_WORDS } from './tools.ts';
import type { ChainTools, ToolCall } from './tools.ts';

const PLACE = {
  project: '/work/p.grimspec/p.scriv',
  outputFolder: '/work/docs',
  grimspec: '/work/p.grimspec',
};
const { signal } = new AbortController();

/** Tools in memory, whose each run ends with this exit code. */
function machine(exitCode = 0) {
  const calls: ToolCall[] = [];
  const tools: ChainTools = {
    words: TOOL_WORDS,
    run: async (call) => {
      calls.push(call);
      return { exitCode };
    },
    list: async () => ({ files: [], unread: [] }),
    read: async () => '',
    output: () => ({ add() {}, end: async () => {} }),
  };
  return { calls, tools };
}

describe('the run of the steps around an ingest', () => {
  it('gives a tool the .grimspec, also in a line of a shell', async () => {
    const script = { arguments: ['<$grimspecfolder>/run.sh'] };
    const graph = withIngestScripts({
      a: ingestScript('/bin/a', script),
      b: ingestScript('/bin/b', { ...script, shell: true }),
    });
    const { calls, tools } = machine();
    await runIngestSteps(graph, BEFORE_INGEST, PLACE, tools, signal);
    expect(calls.map(({ args }) => argumentsAsRead(args))).toEqual([
      ['/work/p.grimspec/run.sh'],
      ['-c', "'/bin/b' '/work/p.grimspec'/run.sh"],
    ]);
  });

  it('runs no step where one takes the .grimspec of a project with none, and says why', async () => {
    const graph = withIngestScripts({
      a: ingestScript('/bin/a'),
      b: ingestScript('/bin/b', { arguments: ['<$grimspecfolder>'] }),
    });
    const { calls, tools } = machine();
    const alone = { ...PLACE, grimspec: undefined };
    await expect(runIngestSteps(graph, BEFORE_INGEST, alone, tools, signal)).rejects.toThrow(
      'No step around the ingest ran, because "b" takes <$grimspecfolder>, and the project has no .grimspec. Take <$grimspecfolder> out of its arguments, or put the project in a .grimspec.',
    );
    expect(calls).toEqual([]);
  });

  it('gives the tool of each step that is on, and names those that failed from it', async () => {
    const graph = withIngestScripts({
      a: ingestScript('/bin/a'),
      off: { ...ingestScript('/bin/off'), bypassed: true },
      b: ingestScript('/bin/b'),
    });
    const ran = await runIngestSteps(graph, BEFORE_INGEST, PLACE, machine(2).tools, signal);
    expect(ran.tools).toEqual({ a: '/bin/a', b: '/bin/b' });
    expect(failedSteps(ran)).toEqual([{ id: 'a', tool: '/bin/a', stops: true }]);
  });
});
