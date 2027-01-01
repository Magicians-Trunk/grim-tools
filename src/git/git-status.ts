/**
 * What git says of some paths of a repository. Git itself applies its filters, its line endings and
 * the names as it keeps them, so a file counts as changed only where a commit would change it.
 */
import { ProjectGitError } from './git-error.ts';
import { runGit } from './git-program.ts';

/** A file that git tracks, or that the last commit has, and that differs somewhere. */
export interface TrackedFile {
  /** Its path from the top of the repository. */
  path: string;
  /** The mode and the object that the last commit has for it, if it has the file. */
  inCommit: IndexEntry | undefined;
  /** The mode and the object that the index has for it, if it has the file. */
  inIndex: IndexEntry | undefined;
  /** The mode of the file on the disk, if git found it there. */
  onDisk: string | undefined;
}

/** A file as git keeps it. */
export interface IndexEntry {
  mode: string;
  oid: string;
}

/** What `git status` says. */
export interface GitStatus {
  /** The commit that the repository is at, if it has one. */
  head: string | undefined;
  tracked: TrackedFile[];
  /** The paths of the files that git neither tracks nor ignores. */
  untracked: string[];
  /** The paths that git ignores. A folder that it ignores whole is one path. */
  ignored: string[];
}

/** The mode that git gives for a file that is not there. */
const NO_FILE = '000000';

/** How many fields come before the path of a changed file. */
const CHANGED_FIELDS = 8;

/** How many fields come before the path of a file with a conflict. */
const CONFLICT_FIELDS = 10;

/** Which fields of a file with a conflict hold the version of the last commit, and the disk's mode. */
const OURS = { mode: 4, oid: 8 };
const CONFLICT_DISK = 6;

/** What `git status` prints before the commit that the repository is at. */
const HEAD_LINE = '# branch.oid ';

const entryOf = (mode: string, oid: string): IndexEntry | undefined =>
  mode === NO_FILE ? undefined : { mode, oid };

const modeOf = (mode: string) => (mode === NO_FILE ? undefined : mode);

/** The path of an entry, which can hold spaces, after its fields. */
const pathAfter = (parts: string[], fields: number) => parts.slice(fields).join(' ');

/** One file of the status that git tracks. */
function trackedFile(entry: string): TrackedFile {
  const parts = entry.split(' ');
  if (parts[0] === 'u') {
    return {
      path: pathAfter(parts, CONFLICT_FIELDS),
      inCommit: entryOf(parts[OURS.mode]!, parts[OURS.oid]!),
      inIndex: undefined,
      onDisk: modeOf(parts[CONFLICT_DISK]!),
    };
  }
  const [, , , headMode, indexMode, onDisk, headOid, indexOid] = parts;
  return {
    path: pathAfter(parts, CHANGED_FIELDS),
    inCommit: entryOf(headMode!, headOid!),
    inIndex: entryOf(indexMode!, indexOid!),
    onDisk: modeOf(onDisk!),
  };
}

/** The path of an entry of one sign, without the slash that ends a folder. */
const pathOf = (entry: string) => entry.slice('? '.length).replace(/\/$/, '');

/**
 * Reads the status of some paths of a repository. It takes no lock, so it holds up no other git.
 *
 * @param top - The top folder of the repository.
 * @param paths - The files and folders to look at, from the top. The top itself is `.`.
 */
export async function gitStatus(top: string, paths: readonly string[]): Promise<GitStatus> {
  const ran = await runGit(top, [
    '--no-optional-locks',
    'status',
    '--porcelain=v2',
    '-z',
    '--branch',
    '--no-ahead-behind',
    '--untracked-files=all',
    '--ignored=matching',
    '--no-renames',
    '--ignore-submodules=dirty',
    '--',
    ...paths,
  ]);
  if (!ran.ok) {
    throw new ProjectGitError('unread', `Git could not read ${top}: ${ran.err}`, ran.err);
  }
  const entries = ran.out.split('\0');
  const starting = (sign: string) => entries.filter((entry) => entry.startsWith(sign));
  const oid = starting(HEAD_LINE)[0]?.slice(HEAD_LINE.length);
  return {
    head: oid === '(initial)' ? undefined : oid,
    tracked: entries.filter((entry) => /^[1u] /.test(entry)).map(trackedFile),
    // A folder here is another repository, whose files are not this one's.
    untracked: starting('? ')
      .filter((entry) => !entry.endsWith('/'))
      .map(pathOf),
    ignored: starting('! ').map(pathOf),
  };
}

/**
 * Which files on the disk are as the last commit has them, once git's filters ran. `git status` also
 * gives a file whose size alone differs, as by its line endings, or that differs in the index.
 *
 * @param top - The top folder of the repository.
 * @param files - Files that are on the disk and in the last commit.
 * @returns The paths of those that are the same.
 */
export async function sameAsCommit(
  top: string,
  files: readonly { path: string; oid: string }[],
): Promise<Set<string>> {
  if (files.length === 0) {
    return new Set();
  }
  // A path in quotes can hold any character.
  const input = files.map(({ path }) => JSON.stringify(path)).join('\n');
  const { out } = await runGit(top, ['hash-object', '--stdin-paths'], { input });
  const found = out.split('\n');
  return new Set(files.filter(({ oid }, at) => oid === found[at]).map(({ path }) => path));
}
