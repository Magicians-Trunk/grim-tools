/**
 * git, as grim-tools runs it, on the disk that the test gives: the few commands that it runs, by
 * isomorphic-git. It refuses what the real one refuses, such as a commit of a path that git does not
 * track. The live check `live/project-git.live.ts` runs the real one.
 */
import type { ProgramOptions, ProgramRun } from '@magicians/git-repository/program';
import {
  add,
  commit,
  getConfig,
  hashBlob,
  isIgnored,
  listFiles,
  readBlob,
  remove,
  resetIndex,
  resolveRef,
  setConfig,
  STAGE,
  statusMatrix,
  updateIndex,
  walk,
} from 'isomorphic-git';
import { join } from 'node:path';
import type { PromiseFsClient } from 'isomorphic-git';

/** A run that ended well, with nothing printed. */
const DONE: ProgramRun = { ok: true, out: '', err: '' };

/** The options that make a command read its paths from stdin, each ended by a null byte. */
const FROM_STDIN = ['--pathspec-from-file=-', '--pathspec-file-nul'];

/** What a test makes of the computer's git. */
export interface FakeGit {
  /** What a hook of the repository says as it refuses each commit. */
  hookSays?: string | undefined;
  /** Whether Apple's command line tools are there. */
  appleTools: boolean;
  /** Whether the computer has a git. */
  git: boolean;
  /** Whether the first git on the PATH of a Mac is one of its own, and not Apple's stand-in. */
  ownGit?: boolean;
  /**
   * Whether a scriv-tools runs that has the commands of the drivers and the hooks, or the folder that
   * alone has it.
   */
  scrivTools: boolean | string;
  /** What Apple's tool says as it opens no install dialog. */
  installSays?: string | undefined;
  /** The key of the config that git does not write. */
  lockedKey?: string | undefined;
  /** Whether git takes no new path. */
  addRefused?: boolean;
  /** Why git can't read the repository. */
  unread?: string | undefined;
  /** The files with a conflict that nobody has resolved. */
  conflicts?: string[];
  /** The stages that git has of a file in conflict, where they are not all three. */
  stages?: Record<string, number[]>;
  /** What happens as a hook runs, before the commit, and whether git makes the commit anyway. */
  onHook?: (() => boolean) | undefined;
  /** Each program that ran, with its arguments. */
  ran: string[][];
}

/** A git that is there and refuses nothing. */
export const newGit = (): FakeGit => ({
  appleTools: true,
  git: true,
  scrivTools: true,
  ran: [],
});

const refusal = (err: string): ProgramRun => ({ ok: false, out: '', err });

/** The object that the index holds for a file. */
async function oidInIndex(fs: PromiseFsClient, dir: string, filepath: string): Promise<string> {
  const oids: (string | undefined)[] = await walk({
    fs,
    dir,
    trees: [STAGE()],
    map: async (path, [entry]) => (path === filepath ? [await entry!.oid()] : []),
    reduce: async (own, inside) => [...own, ...inside.flat()],
  });
  return oids[0]!;
}

/** Commits these paths as they are on the disk. What is staged of others stays staged. */
async function commitOnly(fs: PromiseFsClient, dir: string, message: string, paths: string[]) {
  const where = { fs, dir };
  const rows = await statusMatrix(where);
  const staged = rows.filter(([path, head, , index]) => !paths.includes(path) && index !== head);
  const held = new Map<string, string>();
  for (const [path, , , index] of staged) {
    if (index !== 0) {
      held.set(path, await oidInIndex(fs, dir, path));
    }
    await resetIndex({ ...where, filepath: path });
  }
  for (const [path, , onDisk] of rows.filter(([each]) => paths.includes(each))) {
    await (onDisk === 0 ? remove : add)({ ...where, filepath: path });
  }
  const name = String(await getConfig({ ...where, path: 'user.name' }));
  const email = String(await getConfig({ ...where, path: 'user.email' }));
  await commit({ ...where, message, author: { name, email } });
  for (const [path] of staged) {
    const oid = held.get(path);
    await (oid === undefined
      ? remove({ ...where, filepath: path })
      : updateIndex({ ...where, filepath: path, oid, add: true, force: true }));
  }
}

/** What a run prints. */
const printed = (out: string): ProgramRun => ({ ...DONE, out });

/**
 * The disk as a Mac's git has it where `core.precomposeunicode` is on: each name in a folder has its
 * accents composed, and such a name finds the file, however the disk writes it.
 */
function precomposed({ promises }: PromiseFsClient): PromiseFsClient {
  const found =
    (call: Function) =>
    async (path: string, ...rest: unknown[]): Promise<unknown> => {
      const there = await promises.lstat(path).then(
        () => path,
        () => path.normalize('NFD'),
      );
      return Reflect.apply(call, promises, [there, ...rest]);
    };
  return {
    promises: {
      ...promises,
      readFile: found(promises.readFile),
      lstat: found(promises.lstat),
      stat: found(promises.stat),
      readdir: async (path: string) => {
        const names: string[] = await promises
          .readdir(path)
          .catch(() => promises.readdir(path.normalize('NFD')));
        return names.map((name) => name.normalize());
      },
    },
  };
}

/** The object of a file as the last commit has it. */
const oidAt = async (fs: PromiseFsClient, dir: string, filepath: string) =>
  (await readBlob({ fs, dir, filepath, oid: await resolveRef({ fs, dir, ref: 'HEAD' }) })).oid;

/** The object that a commit of a file on the disk would make. */
const oidOnDisk = async ({ promises }: PromiseFsClient, dir: string, path: string) =>
  (await hashBlob({ object: await promises.readFile(join(dir, path)) })).oid;

const FILE = '100644';
const NO_FILE = '000000';
const NO_OID = '0'.repeat(40);

/** The line of a file that the index lacks. An ignored one goes by its first folder that git ignores. */
async function besideIndex(fs: PromiseFsClient, dir: string, path: string): Promise<string> {
  const parts = path.split('/');
  for (const at of parts.keys()) {
    const folder = parts.slice(0, at + 1).join('/');
    if (await isIgnored({ fs, dir, filepath: folder })) {
      return folder === path ? `! ${path}` : `! ${folder}/`;
    }
  }
  return `? ${path}`;
}

/** What the status says of one file: each is its number in isomorphic-git's matrix. */
async function statusLines(
  fs: PromiseFsClient,
  dir: string,
  [path, head, disk, index]: [string, number, number, number],
): Promise<string[]> {
  const beside = index === 0 && disk !== 0 ? [await besideIndex(fs, dir, path)] : [];
  if (head === index && (disk === index || index === 0)) {
    return beside;
  }
  const inCommit = head === 1 ? await oidAt(fs, dir, path) : NO_OID;
  const staged = index === head ? '.' : ({ 0: 'D' }[index] ?? (head === 0 ? 'A' : 'M'));
  const edited = index === 0 || disk === index ? '.' : ({ 0: 'D' }[disk] ?? 'M');
  const modes = [head, index, index === 0 ? 0 : disk].map((at) => (at === 0 ? NO_FILE : FILE));
  const inIndex = index === 0 ? NO_OID : await oidInIndex(fs, dir, path);
  return [`1 ${staged}${edited} N... ${modes.join(' ')} ${inCommit} ${inIndex} ${path}`, ...beside];
}

/** What `git status --porcelain=v2 -z` prints of these paths. */
async function status(fs: PromiseFsClient, dir: string, filepaths: string[]): Promise<ProgramRun> {
  const head = await resolveRef({ fs, dir, ref: 'HEAD' }).catch(() => '(initial)');
  const lines = [`# branch.oid ${head}`];
  // Git takes the paths of its command line composed too.
  const where = { fs, dir, filepaths: filepaths.map((path) => path.normalize()) };
  for (const row of await statusMatrix({ ...where, ignored: true })) {
    lines.push(...(await statusLines(fs, dir, row)));
  }
  return printed(`${lines.join('\0')}\0`);
}

/** The commands that only read a repository, by their names. */
const READS: Record<
  string,
  (
    fs: PromiseFsClient,
    dir: string,
    asked: { git: FakeGit; args: string[]; input: string },
  ) => Promise<ProgramRun>
> = {
  status: async (fs, dir, { git, args }) =>
    git.unread === undefined
      ? status(fs, dir, args.slice(args.indexOf('--') + 1))
      : refusal(git.unread),
  'hash-object': async (fs, dir, { input }) => {
    const paths = input.split('\n').map((path): string => JSON.parse(path));
    const oids = await Promise.all(paths.map((path) => oidOnDisk(fs, dir, path)));
    return printed(oids.join('\n'));
  },
  'ls-files': async (fs, dir, { git, args }) => {
    if (args.includes('--unmerged')) {
      const stages = (git.conflicts ?? []).flatMap((path) =>
        (git.stages?.[path] ?? [1, 2, 3]).map((stage) => `${FILE} ${NO_OID} ${stage}\t${path}\0`),
      );
      return printed(stages.join(''));
    }
    const folder = args.at(-1)!;
    const files = await listFiles({ fs, dir });
    return printed(
      files.filter((file) => folder === '.' || file.startsWith(`${folder}/`)).join('\0'),
    );
  },
  'rev-parse': async (fs, dir) => printed(await resolveRef({ fs, dir, ref: 'HEAD' })),
};

/** Runs one command of git in a repository. */
async function gitCommand(
  onDisk: PromiseFsClient,
  git: FakeGit,
  { cwd: dir = '', input = '', signal }: ProgramOptions,
  given: readonly string[],
): Promise<ProgramRun> {
  const paths = input.split('\0');
  const args = given.filter((arg) => !FROM_STDIN.includes(arg) && arg !== '--no-optional-locks');
  const isComposed = Boolean(await getConfig({ fs: onDisk, dir, path: 'core.precomposeunicode' }));
  const fs = isComposed ? precomposed(onDisk) : onDisk;
  const read = READS[args[0]!];
  if (read !== undefined) {
    return read(fs, dir, { git, args, input });
  }
  if (args[0] === 'update-index') {
    for (const [, oid, filepath] of input.matchAll(/\d+ (\w+)\t([^\0]+)\0/g)) {
      await updateIndex({ fs, dir, filepath: filepath!, oid: oid!, add: true, force: true });
    }
    return DONE;
  }
  // Git composes no path that it reads on stdin, so a path with a loose accent matches nothing.
  const loose = isComposed ? paths.find((path) => path !== path.normalize()) : undefined;
  if (loose !== undefined) {
    return refusal(`fatal: pathspec '${loose}' did not match any files`);
  }
  if (args[0] === 'config') {
    const [, , key = '', value] = args;
    if (key === git.lockedKey) {
      return refusal('error: could not lock config file .git/config: File exists');
    }
    await setConfig({ fs, dir, path: key, value });
    return DONE;
  }
  if (args[0] === 'add') {
    if (git.addRefused === true) {
      return refusal("fatal: Unable to create '.git/index.lock': File exists.");
    }
    // A file takes the place of a folder in the index, with every entry in it.
    for (const entry of await listFiles({ fs, dir })) {
      if (paths.some((path) => entry.startsWith(`${path}/`))) {
        await remove({ fs, dir, filepath: entry });
      }
    }
    for (const filepath of paths) {
      await add({ fs, dir, filepath });
    }
    return DONE;
  }
  if (args[0] === 'rm') {
    for (const filepath of paths) {
      await remove({ fs, dir, filepath });
    }
    return DONE;
  }
  const known = new Set([
    ...(await listFiles({ fs, dir })),
    ...(await listFiles({ fs, dir, ref: 'HEAD' }).catch(() => [])),
  ]);
  const unknown = paths.find((path) => !known.has(path));
  if (unknown !== undefined) {
    return refusal(`error: pathspec '${unknown}' did not match any file(s) known to git`);
  }
  if ((git.conflicts ?? []).length > 0) {
    return refusal('error: Committing is not possible because you have unmerged files.');
  }
  if (git.hookSays !== undefined) {
    return refusal(git.hookSays);
  }
  const isMade = git.onHook?.() ?? true;
  if (signal?.aborted === true && !isMade) {
    return refusal('');
  }
  await commitOnly(fs, dir, args.at(-1)!, paths);
  return signal?.aborted === true ? refusal('') : DONE;
}

/** Runs a program as `runProgram` does, on a disk, with the computer's git as the test makes it. */
export async function runFake(
  fs: PromiseFsClient,
  git: FakeGit,
  program: string,
  args: readonly string[],
  options: ProgramOptions = {},
): Promise<ProgramRun> {
  git.ran.push([program, ...args]);
  if (program === '/bin/sh') {
    const finds =
      typeof git.scrivTools === 'string'
        ? options.env?.PATH?.split(':').includes(git.scrivTools)
        : git.scrivTools;
    return finds ? DONE : refusal('sh: scriv-tools: command not found');
  }
  if (args[0] === '-p') {
    return git.appleTools
      ? DONE
      : refusal('xcode-select: error: unable to get active developer directory');
  }
  if (args[0] === '--install') {
    return git.installSays === undefined ? DONE : refusal(git.installSays);
  }
  if (!git.appleTools && git.ownGit !== true) {
    throw new Error("This run of git opens Apple's install dialog.");
  }
  if (!git.git) {
    return refusal('spawn git ENOENT');
  }
  return args.includes('--version') ? DONE : gitCommand(fs, git, options, args.slice(1));
}
