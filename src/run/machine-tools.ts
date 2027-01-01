/**
 * The tools of the computer, for the run of a person's nodes and scripts: each by its full path,
 * and the files that it leaves. It searches no PATH for a tool, and runs no shell of its own: a node
 * that wants one names `/bin/sh` through its `shell` setting. Windows has no such shell, and a run there
 * refuses it. It runs on Node only.
 */
import { spawn } from 'node:child_process';
import type { ChildProcessByStdio } from 'node:child_process';
import { isAbsolute, join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { EXIT } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import { POST_SHELL } from '../graph/post-arguments.ts';
import { reasonOf } from './tools.ts';
import type {
  EndedBy,
  Listed,
  ToolCall,
  ToolEnd,
  ToolOutput,
  ToolRunner,
  ToolWords,
} from './tools.ts';

/** The exit code of a tool that doesn't start, by the system's reason. */
const NOT_STARTED: Record<string, number> = {
  ENOENT: EXIT.notFound,
  EACCES: EXIT.denied,
  EPERM: EXIT.denied,
};

/** The exit code of a tool or a folder that a run can't use: not found, denied, or failed. */
const notStarted = (failed: NodeJS.ErrnoException) =>
  NOT_STARTED[String(failed.code)] ?? EXIT.failed;

/** How long a tool has to end once a stop asks it to, before the run ends it outright. */
export const KILL_GRACE_MS = 10_000;

/** Windows' own tool that ends a process and every process it started. */
export const TASKKILL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');

/** What the machine's tools need of their caller. */
export interface MachineToolsInput {
  /** The words for what goes wrong. */
  words: ToolWords;
  /** The caller's own end, which ends each tool outright, at once. */
  quit?: AbortSignal;
}

/** What ends a run, and what it says and prints. */
interface Run {
  words: ToolWords;
  quit: AbortSignal;
  stop: AbortSignal;
  output: ToolOutput;
}

/** Why a run can't go in a folder, with the exit code that fits it, or none when it can. */
async function folderFault(
  { program, place: { folder } }: ToolCall,
  words: ToolWords,
): Promise<{ exitCode: number; said: string } | undefined> {
  const found = await disk.stat(folder).catch((failed: NodeJS.ErrnoException) => failed);
  if (found instanceof Error) {
    const said = words.noFolder({ program, folder, reason: reasonOf(found) });
    return { exitCode: notStarted(found), said };
  }
  const reason = words.notAFolder({ folder });
  return found.isDirectory()
    ? undefined
    : { exitCode: EXIT.failed, said: words.noFolder({ program, folder, reason }) };
}

/**
 * Sends a signal to a tool and every process it started: its process group, which it leads. Windows
 * has no process groups, so there `taskkill` ends the whole tree at once. A group that has ended
 * already needs no signal.
 */
function signalTree(
  program: string,
  pid: number,
  signal: NodeJS.Signals,
  { words, output }: Pick<Run, 'words' | 'output'>,
): void {
  const unstopped = (failed: unknown) =>
    output.err(`${words.unstopped({ program, reason: reasonOf(failed) })}\n`);
  if (process.platform === 'win32') {
    spawn(TASKKILL, ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' }).on('error', unstopped);
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch (failed) {
    if (Reflect.get(Object(failed), 'code') !== 'ESRCH') {
      unstopped(failed);
    }
  }
}

/** Why a stop ended a run: the node's time limit, or else a person's stop. */
const endedByOf = (stop: AbortSignal): EndedBy =>
  stop.reason === 'timedOut' ? 'timedOut' : 'stopped';

/** A tool's process, whose output goes to pipes. */
type ToolProcess = ChildProcessByStdio<Writable | null, Readable, Readable>;

/**
 * Starts a tool, as the leader of a process group of its own, which a stop ends whole. A tool with
 * an input reads it on stdin. Any other reads the system's null device.
 */
function spawned({ program, args, place, input }: ToolCall): ToolProcess {
  const options = {
    cwd: place.folder,
    env: { ...process.env, ...place.environment },
    detached: process.platform !== 'win32',
  };
  if (input === undefined) {
    return spawn(program, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  const child = spawn(program, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
  // A tool can end, or close its stdin, before it reads it all.
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  return child;
}

/** Gives what a tool prints to the run's output, each stream decoded on its own. */
function hear({ stdout, stderr }: ToolProcess, output: ToolOutput): void {
  stdout.setEncoding('utf8').on('data', (text: string) => output.out(text));
  stderr.setEncoding('utf8').on('data', (text: string) => output.err(text));
}

/**
 * Runs a tool to its end. A stop asks it to end, with every process it started, and ends it outright
 * after a grace. `quit` ends it outright at once. The run then fails, whatever its exit code. Once
 * the run has ended a tool outright, it is over when the tool exits, even while a process that the
 * tool started holds what it prints open.
 */
function ran(call: ToolCall, run: Run): Promise<ToolEnd> {
  const { program } = call;
  const { stop, quit, words, output } = run;
  return new Promise((resolve) => {
    const child = spawned(call);
    let killed = false;
    let exited = false;
    let killing: ReturnType<typeof setTimeout> | undefined;
    const done = (exitCode: number) => {
      clearTimeout(killing);
      stop.removeEventListener('abort', ending);
      quit.removeEventListener('abort', kill);
      resolve(
        stop.aborted || quit.aborted
          ? { exitCode: EXIT.failed, endedBy: endedByOf(stop) }
          : { exitCode },
      );
    };
    const overOnceExited = () => {
      if (killed && exited) {
        child.stdout.destroy();
        child.stderr.destroy();
        done(EXIT.failed);
      }
    };
    function kill() {
      // A tool that never started has no process to end, and its 'error' settles the run.
      if (!killed && child.pid !== undefined) {
        killed = true;
        clearTimeout(killing);
        signalTree(program, child.pid, 'SIGKILL', run);
        overOnceExited();
      }
    }
    // A process that the tool started can outlive it, where it ignores the first signal. Windows has
    // ended the whole tree by then.
    function endLeft() {
      if (!killed && process.platform !== 'win32') {
        signalTree(program, child.pid!, 'SIGKILL', run);
      }
    }
    function ending() {
      if (!killed && child.pid !== undefined) {
        signalTree(program, child.pid, 'SIGTERM', run);
        killing = setTimeout(kill, KILL_GRACE_MS);
      }
    }
    stop.addEventListener('abort', ending, { once: true });
    quit.addEventListener('abort', kill, { once: true });
    hear(child, output);
    child.on('error', (failed: NodeJS.ErrnoException) => {
      output.err(`${words.notStarted({ program, reason: reasonOf(failed) })}\n`);
      done(notStarted(failed));
    });
    child.on('exit', () => {
      exited = true;
      overOnceExited();
    });
    child.on('close', (code: number | null, signal: NodeJS.Signals | null) => {
      if (stop.aborted || quit.aborted) {
        endLeft();
      } else if (signal !== null) {
        output.err(`${words.signal({ program, signal })}\n`);
      }
      done(code ?? EXIT.failed);
    });
  });
}

/**
 * Runs a tool, unless it has no full path, is a shell that the system lacks, its folder can't take it, or
 * a stop came first.
 */
async function runTool(call: ToolCall, run: Run): Promise<ToolEnd> {
  const { program } = call;
  if (!isAbsolute(program)) {
    run.output.err(`${run.words.notFullPath({ program })}\n`);
    return { exitCode: EXIT.failed };
  }
  if (process.platform === 'win32' && program === POST_SHELL) {
    run.output.err(`${run.words.noShell({ program })}\n`);
    return { exitCode: EXIT.failed };
  }
  const fault = await folderFault(call, run.words);
  if (fault !== undefined) {
    run.output.err(`${fault.said}\n`);
    return { exitCode: fault.exitCode };
  }
  if (run.stop.aborted || run.quit.aborted) {
    return { exitCode: EXIT.failed, endedBy: endedByOf(run.stop) };
  }
  return await ran(call, run);
}

/** Adds to a list the files of one folder under `root`, `under` it, and of each folder in it. */
async function listUnder(
  root: string,
  under: string,
  words: ToolWords,
  listed: Listed = { files: [], unread: [] },
): Promise<Listed> {
  const folder = join(root, under);
  let entries;
  try {
    entries = await disk.readdir(folder, { withFileTypes: true });
  } catch (unread) {
    listed.unread.push(words.unlisted({ folder, reason: reasonOf(unread) }));
    return listed;
  }
  for (const entry of entries) {
    const at = join(under, entry.name);
    if (entry.isDirectory()) {
      await listUnder(root, at, words, listed);
    } else if (entry.isFile()) {
      listed.files.push(at);
    }
  }
  return listed;
}

/**
 * The tools and the files of the computer that Node runs on, for `runPostNodes`, `runPreNodes` and
 * `startWholeCompile`. A tool takes the environment of this process, with the node's own variables
 * over it.
 *
 * @param input - The words for what goes wrong, and the caller's own end.
 * @returns What runs a tool, and reaches the files that it leaves.
 */
export function machineTools({
  words,
  quit = new AbortController().signal,
}: MachineToolsInput): ToolRunner {
  return {
    words,
    run: (call, stop, output) => runTool(call, { words, quit, stop, output }),
    list: (folder) => listUnder(folder, '', words),
    read: (file) => disk.readFile(file, 'utf8'),
  };
}
