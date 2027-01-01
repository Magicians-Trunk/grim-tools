/** Runs the command line in a test and keeps what it writes, so nothing reaches the test output. */
import { PassThrough } from 'node:stream';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { EXIT } from '@magicians/command-line/exit-codes';
import { expect, vi } from 'vite-plus/test';
import { runCli } from '../src/cli/main.ts';

/** What a run of a command wrote, and the exit code that it gave back. */
export interface Ran {
  stdout: string;
  stderr: string;
  exit: ExitCode;
}

/** Runs `grim-tools` with these arguments. */
export async function ran(...rawArgs: string[]): Promise<Ran> {
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const written = (spy: typeof out) => spy.mock.calls.map(([chunk]) => String(chunk)).join('');
  try {
    const exit = await runCli(rawArgs);
    return { stdout: written(out), stderr: written(err), exit };
  } finally {
    out.mockRestore();
    err.mockRestore();
  }
}

/** What `grim-tools` with these arguments wrote to stdout. */
export const stdout = async (...rawArgs: string[]) => (await ran(...rawArgs)).stdout;

/**
 * What a command line that is wrong told on stderr: it wrote nothing to stdout, and its exit code is
 * `exit`, a usage error unless a test says.
 */
export async function wrong(rawArgs: string[], exit: ExitCode = EXIT.usage): Promise<string> {
  const run = await ran(...rawArgs);
  expect(run.stdout).toBe('');
  expect(run.exit).toBe(exit);
  return run.stderr;
}

/** What a command that could not do as asked told on stderr. */
export async function refused(
  running: Promise<Ran>,
  exit: ExitCode = EXIT.failed,
): Promise<string> {
  const { stderr, exit: ended } = await running;
  expect(ended).toBe(exit);
  return stderr;
}

/** Runs a command with a person at the terminal, who types this answer to each question, and with stderr there or in a file. */
async function typedTo(isShown: boolean, answer: string, rawArgs: string[]): Promise<Ran> {
  /** The terminal as each question finds it, with the answer typed. */
  const terminal = () => {
    const input = Object.assign(new PassThrough(), { isTTY: true });
    input.write(`${answer}\n`);
    return input;
  };
  const withStdin: { readonly stdin: NodeJS.ReadableStream } = process;
  const stdin = vi.spyOn(withStdin, 'stdin', 'get').mockImplementation(terminal);
  const { isTTY } = process.stderr;
  process.stderr.isTTY = isShown;
  try {
    return await ran(...rawArgs);
  } finally {
    process.stderr.isTTY = isTTY;
    stdin.mockRestore();
  }
}

/** Runs a command with a person at the terminal, who types this answer. */
export const answered = (answer: string, ...rawArgs: string[]): Promise<Ran> =>
  typedTo(true, answer, rawArgs);

/** Runs a command as {@link answered} does, with stderr in a file, so that no question shows. */
export const answeredUnseen = (answer: string, ...rawArgs: string[]): Promise<Ran> =>
  typedTo(false, answer, rawArgs);
