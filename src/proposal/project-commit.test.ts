import { join } from 'node:path';
import { memoryRepos, TEST_AUTHOR } from '@magicians/test-utils/memory-repos';
import { runProgram } from '@magicians/git-repository/program';
import {
  add,
  init,
  listFiles,
  log,
  readBlob,
  readCommit,
  setConfig,
  statusMatrix,
  writeRef,
} from 'isomorphic-git';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { disk } from '@magicians/filesystem/disk';
import { commitProject } from './project-commit.ts';

// Every repository here is on a disk in memory, so no test starts git or waits on the real disk.
// It is config's `memoryFs`, which the repository helpers of `@magicians/git-repository` take.
const memory = await vi.hoisted(async () =>
  (await import('@magicians/test-utils/memory-fs')).memoryFs(),
);
vi.mock('@magicians/filesystem/disk', () => ({ disk: memory.calls }));

const { fs, write, memoryRepo } = memoryRepos(memory);
// The signer is a program: each test that signs says what it gives back.
vi.mock('@magicians/git-repository/program', () => ({
  runProgram: vi.fn<typeof runProgram>(),
}));

const system = Object.getOwnPropertyDescriptor(process, 'platform')!;

/** The project's folder, from the repository's top. */
const PROJECT = 'docs/Notes.grimspec/Notes.scriv';
/** The files Apply Decided wrote and removed, by their paths inside the project. */
const APPLIED = ['Files/a.rtf', '../proposals/fix.patch', '../proposals/fix.marks.json'];
const MESSAGE = 'Apply proposed changes: Fix';
const IDENTITY = { 'user.name': TEST_AUTHOR.name, 'user.email': TEST_AUTHOR.email };

let repo: string;
let root: string;

let home: string;

beforeEach(async () => {
  home = memory.folder();
  vi.stubEnv('HOME', home);
  vi.stubEnv('XDG_CONFIG_HOME', join(home, '.config'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  for (const variable of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME']) {
    vi.stubEnv(variable, undefined);
  }
  vi.stubEnv('GIT_COMMITTER_EMAIL', undefined);
  vi.stubEnv('EMAIL', undefined);
  repo = await memoryRepo(
    {
      [`${PROJECT}/Files/a.rtf`]: 'old\n',
      [`${PROJECT}/Files/gone.rtf`]: 'gone\n',
      '.gitignore': '*.marks.json\n',
      'other.md': 'other\n',
    },
    IDENTITY,
  );
  root = join(repo, PROJECT);
});

afterEach(() => {
  Object.defineProperty(process, 'platform', system);
  vi.unstubAllEnvs();
});

/** The messages of the commits on the branch checked out, newest first. */
const messages = async () =>
  (await log({ fs, dir: repo })).map(({ commit }) => commit.message.trim());

/** The files of the last commit. */
const committed = () => listFiles({ fs, dir: repo, ref: 'HEAD' });

/** The text of `file` in the last commit. */
async function textOf(file: string): Promise<string> {
  const [last] = await log({ fs, dir: repo, depth: 1 });
  const oid = last!.oid;
  return new TextDecoder().decode((await readBlob({ fs, dir: repo, oid, filepath: file })).blob);
}

describe('the commit after Apply Decided', () => {
  it('commits the files it applied alone, those git knows, with the message', async () => {
    write(root, 'Files/a.rtf', 'new\n');
    write(root, '../proposals/fix.patch', 'patch\n');
    write(root, '../proposals/fix.marks.json', '{}\n');
    write(repo, 'other.md', 'edited, not applied\n');
    expect(await commitProject(disk, root, MESSAGE, APPLIED)).toBe('committed');
    expect(await messages()).toEqual([MESSAGE, 'one']);
    expect(await committed()).toEqual([
      '.gitignore',
      `${PROJECT}/Files/a.rtf`,
      `${PROJECT}/Files/gone.rtf`,
      'docs/Notes.grimspec/proposals/fix.patch',
      'other.md',
    ]);
    expect(await textOf(`${PROJECT}/Files/a.rtf`)).toBe('new\n');
    expect(await textOf('other.md')).toBe('other\n');
    const [last] = await log({ fs, dir: repo, depth: 1 });
    expect(last!.commit.author).toMatchObject({ name: TEST_AUTHOR.name, email: TEST_AUTHOR.email });
  });

  it("commits a file it removed, and leaves the person's own staged edits staged", async () => {
    write(repo, 'other.md', 'staged, not applied\n');
    await add({ fs, dir: repo, filepath: 'other.md' });
    await memory.calls.unlink(join(root, 'Files/gone.rtf'));
    expect(await commitProject(disk, root, MESSAGE, ['Files/gone.rtf'])).toBe('committed');
    expect(await committed()).not.toContain(`${PROJECT}/Files/gone.rtf`);
    expect(await textOf('other.md')).toBe('other\n');
    const [other] = await statusMatrix({ fs, dir: repo, filepaths: ['other.md'] });
    expect(other).toEqual(['other.md', 1, 2, 2]);
  });

  it('makes none when nothing of what it applied changed', async () => {
    expect(await commitProject(disk, root, MESSAGE, ['Files/a.rtf'])).toBe('nothing');
    expect(await messages()).toEqual(['one']);
  });

  it('makes none when git knows none of what it applied, as each is ignored or never was', async () => {
    write(root, '../proposals/fix.marks.json', '{}\n');
    const files = ['../proposals/fix.marks.json', 'Files/never.rtf'];
    expect(await commitProject(disk, root, MESSAGE, files)).toBe('nothing');
    expect(await messages()).toEqual(['one']);
  });

  it('makes none when it applied no file', async () => {
    expect(await commitProject(disk, root, MESSAGE, [])).toBe('nothing');
  });

  it('commits a project that is the whole repository, and one that empties it, and nothing outside it', async () => {
    const whole = await memoryRepo({ 'Notes.scrivx': '<x/>\n', 'Files/only.rtf': 'x\n' }, IDENTITY);
    write(whole, 'Notes.scrivx', '<y/>\n');
    await memory.calls.unlink(join(whole, 'Files/only.rtf'));
    const applied = ['Notes.scrivx', 'Files/only.rtf', '../proposals/out.patch'];
    expect(await commitProject(disk, whole, MESSAGE, applied)).toBe('committed');
    expect(await listFiles({ fs, dir: whole, ref: 'HEAD' })).toEqual(['Notes.scrivx']);
    await memory.calls.unlink(join(whole, 'Notes.scrivx'));
    expect(await commitProject(disk, whole, 'empties', ['Notes.scrivx'])).toBe('committed');
    expect(await listFiles({ fs, dir: whole, ref: 'HEAD' })).toEqual([]);
  });

  it('makes the first commit of a repository with none', async () => {
    const fresh = memory.folder();
    await init({ fs, dir: fresh, defaultBranch: 'main' });
    for (const [path, value] of Object.entries(IDENTITY)) {
      await setConfig({ fs, dir: fresh, path, value });
    }
    write(fresh, 'Notes.scrivx', '<x/>\n');
    expect(await commitProject(disk, fresh, MESSAGE, ['Notes.scrivx'])).toBe('committed');
    expect(await listFiles({ fs, dir: fresh, ref: 'HEAD' })).toEqual(['Notes.scrivx']);
  });

  it('says why it will not commit: no repository, or no one to commit as, and stages nothing', async () => {
    const outside = memory.folder();
    await expect(commitProject(disk, outside, MESSAGE, ['a.rtf'])).rejects.toThrow(
      `${outside.split('/').at(-1)} is in no git repository.`,
    );
    const nameless = await memoryRepo({ 'Notes.scrivx': '<x/>\n' });
    write(nameless, 'Notes.scrivx', '<y/>\n');
    await expect(commitProject(disk, nameless, MESSAGE, ['Notes.scrivx'])).rejects.toThrow(
      'git has no name and email to commit with.',
    );
    expect(await statusMatrix({ fs, dir: nameless })).toEqual([['Notes.scrivx', 1, 2, 1]]);
  });

  it('will not commit while a merge is in progress, and stages nothing', async () => {
    write(root, 'Files/a.rtf', 'new\n');
    const [last] = await log({ fs, dir: repo, depth: 1 });
    await writeRef({ fs, dir: repo, ref: 'MERGE_HEAD', value: last!.oid });
    await expect(commitProject(disk, root, MESSAGE, ['Files/a.rtf'])).rejects.toThrow(
      'Notes.scriv is in a repository with a merge in progress. Finish or abort the merge, then apply again.',
    );
    expect(await messages()).toEqual(['one']);
    const a = `${PROJECT}/Files/a.rtf`;
    expect((await statusMatrix({ fs, dir: repo, filepaths: [a] })).at(0)).toEqual([a, 1, 2, 1]);
  });

  it("leaves out a file that the person's own excludes file names, as git does", async () => {
    write(home, '.gitconfig', `[core]\n\texcludesFile = ${home}/my-ignore\n`);
    write(home, 'my-ignore', '*.local\n');
    write(root, 'Files/a.rtf', 'new\n');
    write(root, 'Files/notes.local', 'mine\n');
    expect(await commitProject(disk, root, MESSAGE, ['Files/a.rtf', 'Files/notes.local'])).toBe(
      'committed',
    );
    expect(await committed()).not.toContain(`${PROJECT}/Files/notes.local`);
  });

  it('signs the commit, as git does when commit.gpgsign is on, with the tools of a Mac', async () => {
    Object.defineProperty(process, 'platform', { ...system, value: 'darwin' });
    vi.stubEnv('PATH', '/usr/bin:/bin');
    write('/opt/homebrew/bin', 'gpg', '');
    const config =
      '[commit]\n\tgpgsign = true\n[gpg]\n\tformat = ssh\n[user]\n\tsigningkey = /key\n';
    write(home, '.gitconfig', config);
    vi.mocked(runProgram).mockResolvedValueOnce({ ok: true, out: 'SSH SIGNATURE', err: '' });
    write(root, 'Files/a.rtf', 'new\n');
    expect(await commitProject(disk, root, MESSAGE, ['Files/a.rtf'])).toBe('committed');
    const [last] = await log({ fs, dir: repo, depth: 1 });
    const { commit } = await readCommit({ fs, dir: repo, oid: last!.oid });
    expect(commit.gpgsig).toBe('SSH SIGNATURE');
    expect(vi.mocked(runProgram)).toHaveBeenCalledWith(
      'ssh-keygen',
      ['-Y', 'sign', '-n', 'git', '-f', '/key'],
      {
        input: expect.stringContaining(MESSAGE),
        // An app that starts from the Finder has no Homebrew in its own PATH.
        env: expect.objectContaining({ PATH: '/usr/bin:/bin:/opt/homebrew/bin' }),
      },
    );
  });
});
