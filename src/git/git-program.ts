/**
 * The git program of the computer, which makes the commits of a project, so that the hooks of the
 * repository run. A Mac's own `/usr/bin/git` only stands in for the one in Apple's command line
 * tools. Without them, each run of it opens Apple's install dialog, so nothing here runs it before
 * it knows that they are there.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { gitEnvironment } from '@magicians/git-repository/environment';
import { runProgram } from '@magicians/git-repository/program';
import type { ProgramRun } from '@magicians/git-repository/program';
import { toolEnvironment } from '@magicians/git-repository/tool-path';
import * as path from 'pathe';
import { ProjectGitError } from './git-error.ts';

/** The git that every Mac has, which stands in for the one in Apple's command line tools. */
export const MAC_GIT = '/usr/bin/git';

/** Apple's own tool that finds its command line tools, and installs them. */
export const XCODE_SELECT = '/usr/bin/xcode-select';

/** The first git on the `PATH` of a Mac, if any. */
async function gitOnPath(files: Pick<FileCalls, 'access'>): Promise<string | undefined> {
  for (const folder of (process.env.PATH ?? '').split(':').filter(Boolean)) {
    const git = path.join(folder, 'git');
    const isThere = await files.access(git).then(
      () => true,
      () => false,
    );
    if (isThere) {
      return git;
    }
  }
  return undefined;
}

/**
 * Why the computer runs no git, or nothing where it runs one. On a Mac it opens no dialog.
 *
 * @param files - The computer's disk.
 */
export async function gitMissing(
  files: Pick<FileCalls, 'access'>,
): Promise<'noAppleTools' | 'noGit' | undefined> {
  if (process.platform === 'darwin' && (await gitOnPath(files)) === MAC_GIT) {
    return (await runProgram(XCODE_SELECT, ['-p'])).ok ? undefined : 'noAppleTools';
  }
  return (await runProgram('git', ['--version'])).ok ? undefined : 'noGit';
}

/** The words for each reason that the computer runs no git. */
const MISSING = {
  noAppleTools: "This Mac has no command line tools of Apple's, which hold git.",
  noGit: 'This computer has no git.',
};

/** How to install git on a system with a command of its own for it. */
const INSTALL_GIT: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'run xcode-select --install',
  win32: 'run winget install --id Git.Git -e, then open a new shell',
};

/** How to install git on any other system, whose package manager has it. */
const INSTALL_GIT_PACKAGE =
  "install git with the system's package manager, such as sudo apt install git or sudo dnf install git";

/** That the computer runs no git, by the reason, with the install that fixes it. */
export const noGitError = (missing: keyof typeof MISSING) =>
  new ProjectGitError(
    missing,
    `${MISSING[missing]} To fix it, ${INSTALL_GIT[process.platform] ?? INSTALL_GIT_PACKAGE}.`,
  );

/** Stops where the computer runs no git. */
export async function refuseNoGit(files: Pick<FileCalls, 'access'>): Promise<void> {
  const missing = await gitMissing(files);
  if (missing !== undefined) {
    throw noGitError(missing);
  }
}

/**
 * Asks the Mac to install Apple's command line tools. It opens Apple's own dialog, and ends before
 * the person answers it.
 *
 * @throws Why Apple's tool opened no dialog, in its own words.
 */
export async function installAppleTools(): Promise<void> {
  const { ok, err } = await runProgram(XCODE_SELECT, ['--install']);
  if (!ok) {
    throw new Error(err);
  }
}

/** What a run of git takes besides its command. */
export interface GitRunOptions {
  /** What the command takes on stdin as its paths, for a command that takes any. */
  paths?: readonly string[];
  /** What the command reads on stdin, for a command that takes no paths there. */
  input?: string;
  /** Ends git, and each hook and signer that it runs, once it aborts. */
  signal?: AbortSignal | undefined;
}

/**
 * Runs git in a folder, on paths by their names alone, so that no `*` in one matches another. Its
 * hooks, its filters and its signer find the person's tools (see: `toolEnvironment`).
 *
 * @param folder - The folder it runs in.
 * @param args - Git's command and its options.
 * @param options - What it reads, and what stops it.
 */
export const runGit = async (
  folder: string,
  args: readonly string[],
  { paths, input = '', signal }: GitRunOptions = {},
): Promise<ProgramRun> =>
  runProgram(
    'git',
    [
      '--literal-pathspecs',
      ...args,
      ...(paths === undefined ? [] : ['--pathspec-from-file=-', '--pathspec-file-nul']),
    ],
    {
      cwd: folder,
      env: await toolEnvironment(gitEnvironment()),
      input: paths?.join('\0') ?? input,
      signal,
    },
  );
