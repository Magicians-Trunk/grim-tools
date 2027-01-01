import * as fs from 'node:fs';
import * as path from 'node:path';
import { disk } from '@magicians/filesystem/disk';
import { commitFiles, initRepo, stage } from '@magicians/test-utils/disk-repos';
import type { runProgram } from '@magicians/git-repository/program';
import {
  getConfig,
  hashBlob,
  listFiles,
  log,
  remove,
  setConfig,
  statusMatrix,
  writeRef,
} from 'isomorphic-git';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { newFolder, writeFiles } from '../../test/disk-project.ts';
import { newGit, runFake } from '../../test/fake-git.ts';
import type { FakeGit } from '../../test/fake-git.ts';
import { DISK, WORDS } from '../cli/convert.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import { MAC_GIT, noGitError, XCODE_SELECT } from './git-program.ts';
import {
  commitChanges,
  commitNeeds,
  gitMissing,
  installAppleTools,
  planGitSetup,
  setUpProjectGit,
  uncommittedChanges,
} from './project-git.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** What runs in the place of each program. */
const program = vi.hoisted(() => ({ run: vi.fn<typeof runProgram>() }));
vi.mock('@magicians/git-repository/program', () => ({ runProgram: program.run }));
// The folders of the computer's own tools are no part of a test.
vi.mock('@magicians/git-repository/tool-path', () => ({
  toolEnvironment: async (env = process.env) => env,
}));

const gitFs = { promises: { ...fs.promises } };
const ME = { name: 'Sam Writer', email: 'sam@example.com' };
const MOVE_WORDS = { ...WORDS, keptElsewhere: () => 'elsewhere' };

let git: FakeGit;
let where: string;
let place: ProjectPlace;
let system: PropertyDescriptor;

/** Makes the computer one of this system. */
const runsOn = (value: NodeJS.Platform) =>
  Object.defineProperty(process, 'platform', { ...system, value });

beforeEach(() => {
  system = Object.getOwnPropertyDescriptor(process, 'platform')!;
  runsOn('linux');
  const home = newFolder();
  vi.stubEnv('HOME', home);
  vi.stubEnv('XDG_CONFIG_HOME', path.join(home, '.config'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  for (const role of ['AUTHOR', 'COMMITTER']) {
    vi.stubEnv(`GIT_${role}_NAME`, undefined);
    vi.stubEnv(`GIT_${role}_EMAIL`, undefined);
  }
  vi.stubEnv('EMAIL', undefined);
  git = newGit();
  program.run.mockImplementation((...given) => runFake(gitFs, git, ...given));
  where = newFolder();
  place = { scriv: path.join(where, 'Notes.scriv'), grimspec: undefined };
  writeFiles([
    [path.join(place.scriv, 'Notes.scrivx'), 'binder'],
    [path.join(place.scriv, 'Files/a.rtf'), 'words'],
    [path.join(where, 'Taxes.txt'), 'not the project'],
  ]);
});

afterEach(() => {
  Object.defineProperty(process, 'platform', system);
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

/** Writes a file of the test's folder. */
const write = (file: string, text: string) => writeFiles([[path.join(where, file), text]]);

/** Puts the project in a repository, with a first commit that has it, and another file. */
async function inRepository() {
  await initRepo(where);
  await commitFiles(
    where,
    { 'Notes.scriv/Notes.scrivx': 'binder', 'Notes.scriv/Files/a.rtf': 'words', 'other.md': 'one' },
    'one',
  );
}

/** The files of the last commit, and its message. */
async function lastCommit(dir = where) {
  const [last] = await log({ fs: gitFs, dir, depth: 1 });
  return {
    message: last!.commit.message.trim(),
    files: await listFiles({ fs: gitFs, dir, ref: 'HEAD' }),
  };
}

const changed = async (of = place) => (await uncommittedChanges(disk, of))?.changes;

describe('the changes that no commit has', () => {
  it('are none for a project in no repository, or as the last commit has it', async () => {
    expect(await uncommittedChanges(disk, place)).toBeUndefined();
    await inRepository();
    expect(await uncommittedChanges(disk, place)).toEqual({
      top: where,
      changes: [],
      isIgnored: false,
      listsOwn: false,
    });
  });

  it("are the project's own, and no other file's", async () => {
    await inRepository();
    write('Notes.scriv/Files/a.rtf', 'new words');
    write('Notes.scriv/Files/b.rtf', 'more');
    fs.rmSync(path.join(place.scriv, 'Notes.scrivx'));
    write('Notes.scriv/Files/user.lock', '');
    write('Notes.scriv-old/a.rtf', 'old');
    write('other.md', 'two');
    expect(await changed()).toEqual([
      { path: 'Notes.scriv/Files/a.rtf', change: 'changed' },
      { path: 'Notes.scriv/Files/b.rtf', change: 'added' },
      { path: 'Notes.scriv/Notes.scrivx', change: 'removed' },
    ]);
  });

  it('take in the .grimspec beside the project', async () => {
    await inRepository();
    write('Notes.grimspec/proposals/fix.patch', 'patch');
    const grimspec = path.join(where, 'Notes.grimspec');
    expect(await changed({ ...place, grimspec })).toEqual([
      { path: 'Notes.grimspec/proposals/fix.patch', change: 'added' },
    ]);
  });

  it('leave out what a .grimspec keeps for one computer, and say that git lists it', async () => {
    await inRepository();
    const grimspec = path.join(where, 'Notes.grimspec');
    write('Notes.grimspec/proposals/fix.patch', 'patch');
    expect(await uncommittedChanges(disk, { ...place, grimspec })).toMatchObject({
      listsOwn: false,
    });
    write('Notes.grimspec/grimspec.tabs.json', '{}');
    write('Notes.grimspec/preview/README.md', 'preview');
    expect(await uncommittedChanges(disk, { ...place, grimspec })).toMatchObject({
      changes: [{ path: 'Notes.grimspec/proposals/fix.patch', change: 'added' }],
      listsOwn: true,
    });
  });

  it('leave out a .grimspec that is outside the repository', async () => {
    await inRepository();
    const grimspec = path.join(newFolder(), 'Docs.grimspec');
    writeFiles([[path.join(grimspec, 'proposals/fix.patch'), 'patch']]);
    expect(await changed({ ...place, grimspec })).toEqual([]);
  });

  it('leave out the other projects of a .grimspec, and what a save left', async () => {
    const grimspec = path.join(where, 'All.grimspec');
    writeFiles(
      [
        'Notes.scriv/a.rtf',
        'Other.scriv/b.rtf',
        'Notes.scriv.1.grimspec-saving.tmp/a.rtf',
        'x.json',
      ].map((file): [string, string] => [path.join(grimspec, file), file]),
    );
    await initRepo(grimspec);
    expect(await changed({ scriv: path.join(grimspec, 'Notes.scriv'), grimspec })).toEqual([
      { path: 'Notes.scriv/a.rtf', change: 'added' },
      { path: 'x.json', change: 'added' },
    ]);
  });

  it('are none for a file as the last commit has it, whatever the index holds', async () => {
    await inRepository();
    write('Notes.scriv/Files/a.rtf', 'staged words');
    await stage(where, 'Notes.scriv/Files/a.rtf');
    write('Notes.scriv/Files/a.rtf', 'words');
    await remove({ fs: gitFs, dir: where, filepath: 'Notes.scriv/Notes.scrivx' });
    write('Notes.scriv/Files/b.rtf', 'staged');
    await stage(where, 'Notes.scriv/Files/b.rtf');
    fs.rmSync(path.join(place.scriv, 'Files/b.rtf'));
    expect(await changed()).toEqual([]);
    write('Notes.scriv/Notes.scrivx', 'new binder');
    expect(await changed()).toEqual([{ path: 'Notes.scriv/Notes.scrivx', change: 'changed' }]);
  });

  it('are none for a file that the index leaves out and git ignores now', async () => {
    await inRepository();
    write('.gitignore', '*.rtf\n');
    await remove({ fs: gitFs, dir: where, filepath: 'Notes.scriv/Files/a.rtf' });
    write('Notes.scriv/new.txt', 'staged');
    await stage(where, 'Notes.scriv/new.txt');
    const added = { path: 'Notes.scriv/new.txt', change: 'added' };
    expect(await changed()).toEqual([added]);
    write('Notes.scriv/Files/a.rtf', 'new words');
    expect(await changed()).toEqual([
      { path: 'Notes.scriv/Files/a.rtf', change: 'changed' },
      added,
    ]);
  });

  it("are those that git's own filters leave", async () => {
    await inRepository();
    const row = `1 .M N... 100644 100644 100644 ${'a'.repeat(40)} ${'a'.repeat(40)} Notes.scriv/big one.png`;
    const conflict = `u UU N... 100644 100644 100644 100644 ${'a b c'.replaceAll(/\w/g, (each) => each.repeat(40))} Notes.scriv/c.rtf`;
    const endings = new TextEncoder().encode('words\r\n');
    const { oid } = await hashBlob({ object: endings });
    const same = `1 .M N... 100644 100644 100644 ${oid} ${oid} Notes.scriv/Files/a.rtf`;
    program.run.mockImplementation(async (name, args, options) =>
      args.includes('status')
        ? {
            ok: true,
            out: `# branch.oid x\0${same}\0${row}\0${conflict}\0? Notes.scriv/clone/\0`,
            err: '',
          }
        : runFake(gitFs, git, name, args, options),
    );
    write('Notes.scriv/Files/a.rtf', 'words\r\n');
    write('Notes.scriv/c.rtf', '<<<<<<<');
    write('Notes.scriv/big one.png', 'image');
    expect(await changed()).toEqual([
      { path: 'Notes.scriv/big one.png', change: 'changed' },
      { path: 'Notes.scriv/c.rtf', change: 'changed' },
    ]);
  });

  it('say that git ignores the project, and that nobody has git to look', async () => {
    await initRepo(where);
    write('.gitignore', '*.scriv\n');
    expect(await uncommittedChanges(disk, place)).toMatchObject({ changes: [], isIgnored: true });
    await stage(where, '.gitignore');
    git.git = false;
    expect(await uncommittedChanges(disk, place)).toEqual({
      top: where,
      changes: [],
      isIgnored: false,
      missing: 'noGit',
    });
  });

  it('say that git ignores a project by the folder that it is in', async () => {
    await initRepo(where);
    write('.gitignore', 'drafts\n');
    write('drafts/New.scriv/a.rtf', 'words');
    const draft = { scriv: path.join(where, 'drafts/New.scriv'), grimspec: undefined };
    expect(await uncommittedChanges(disk, draft)).toMatchObject({ changes: [], isIgnored: true });
    const alone = { scriv: path.join(newFolder(), 'Alone.scriv'), grimspec: undefined };
    writeFiles([[path.join(alone.scriv, '.gitignore'), '*\n']]);
    await initRepo(alone.scriv);
    expect(await uncommittedChanges(disk, alone)).toMatchObject({ isIgnored: true });
  });

  it('do not call a project ignored that git tracks', async () => {
    await inRepository();
    write('.gitignore', '*.scriv\n');
    write('Notes.scriv/Files/b.rtf', 'more');
    expect(await uncommittedChanges(disk, place)).toMatchObject({ isIgnored: false });
  });

  it('say why git can not read the repository', async () => {
    await inRepository();
    git.unread = 'fatal: detected dubious ownership';
    await expect(uncommittedChanges(disk, place)).rejects.toMatchObject({
      kind: 'unread',
      said: git.unread,
    });
  });
});

/** Commits the project's own changes, with who commits them. */
const commitAsMe = () => commitChanges(disk, place, { message: 'Two', identity: ME });

describe('the commit of a project', () => {
  it("commits the project's own changes, and leaves the rest as it was", async () => {
    await inRepository();
    write('Notes.scriv/Files/a.rtf', 'new words');
    write('Notes.scriv/Files/b.rtf', 'more');
    write('other.md', 'staged');
    await stage(where, 'other.md');
    const made = await commitChanges(disk, place, { message: 'Two', identity: ME });
    expect(made.map((each) => each.path)).toEqual([
      'Notes.scriv/Files/a.rtf',
      'Notes.scriv/Files/b.rtf',
    ]);
    expect((await lastCommit()).message).toBe('Two');
    expect((await lastCommit()).files).toContain('Notes.scriv/Files/b.rtf');
    const rows = await statusMatrix({ fs: gitFs, dir: where, filepaths: ['other.md'] });
    expect(rows).toEqual([['other.md', 1, 2, 2]]);
    expect(git.ran.flat()).not.toContain('--no-verify');
    expect(await getConfig({ fs: gitFs, dir: where, path: 'user.email' })).toBe(ME.email);
  });

  it('takes in a file that is already staged as removed', async () => {
    await inRepository();
    fs.rmSync(path.join(place.scriv, 'Files/a.rtf'));
    await remove({ fs: gitFs, dir: where, filepath: 'Notes.scriv/Files/a.rtf' });
    const made = await commitChanges(disk, place, { message: 'Two', identity: ME });
    expect(made).toEqual([{ path: 'Notes.scriv/Files/a.rtf', change: 'removed' }]);
    expect((await lastCommit()).files).toEqual(['Notes.scriv/Notes.scrivx', 'other.md']);
  });

  it('makes no commit where nothing changed', async () => {
    await inRepository();
    expect(await commitChanges(disk, place, { message: 'Two' })).toEqual([]);
    expect((await lastCommit()).message).toBe('one');
  });

  it('says that git ignores the project', async () => {
    await initRepo(where);
    write('.gitignore', '*.scriv\n');
    await expect(commitAsMe()).rejects.toMatchObject({ kind: 'ignored' });
  });

  it('commits names whose accents the disk writes as letters of their own', async () => {
    const [scriv, file] = ['Cafe\u0301.scriv', 'e\u0301.rtf'];
    write(`${scriv}/${file}`, 'one');
    await initRepo(where);
    await setConfig({ fs: gitFs, dir: where, path: 'core.precomposeunicode', value: true });
    const cafe = { scriv: path.join(where, scriv), grimspec: undefined };
    const asked = { message: 'One', identity: ME };
    const names = [`${scriv}/${file}`.normalize()];
    expect((await commitChanges(disk, cafe, asked)).map((each) => each.path)).toEqual(names);
    expect((await lastCommit()).files).toEqual(names);
    expect(await changed(cafe)).toEqual([]);
    write(`${scriv}/${file}`, 'two');
    expect(await changed(cafe)).toEqual([{ path: names[0], change: 'changed' }]);
  });

  it('keeps what the index had of a folder that is a file now, where a hook refuses', async () => {
    await inRepository();
    fs.rmSync(path.join(place.scriv, 'Files'), { recursive: true });
    write('Notes.scriv/Files', 'a file');
    fs.rmSync(path.join(place.scriv, 'Notes.scrivx'));
    await remove({ fs: gitFs, dir: where, filepath: 'Notes.scriv/Notes.scrivx' });
    const before = await listFiles({ fs: gitFs, dir: where });
    git.hookSays = 'no';
    await expect(commitAsMe()).rejects.toMatchObject({ kind: 'refused' });
    expect(await listFiles({ fs: gitFs, dir: where })).toEqual(before);
    git.hookSays = undefined;
    expect(await commitAsMe()).toHaveLength(3);
    expect((await lastCommit()).files).toContain('Notes.scriv/Files');
  });

  it.each([
    [false, 'one'],
    [true, 'Two'],
  ])('ends git at a stop, which a commit made by then outlives: %s', async (isMade, message) => {
    await inRepository();
    write('Notes.scriv/Files/b.rtf', 'more');
    const before = await listFiles({ fs: gitFs, dir: where });
    const stop = new AbortController();
    git.onHook = () => {
      stop.abort();
      return isMade;
    };
    const asked = { message: 'Two', identity: ME, signal: stop.signal };
    const kind = await commitChanges(disk, place, asked).then(
      () => 'made',
      (failed) => failed.kind,
    );
    expect(kind).toBe(isMade ? 'made' : 'stopped');
    expect((await lastCommit()).message).toBe(message);
    const added = isMade ? ['Notes.scriv/Files/b.rtf'] : [];
    expect(await listFiles({ fs: gitFs, dir: where })).toEqual([...before, ...added].toSorted());
  });

  it.each([[true], [false]])(
    'leaves the files and the index as they were where a hook refuses, with a new file: %s',
    async (isNew) => {
      await inRepository();
      write(isNew ? 'Notes.scriv/Files/b.rtf' : 'Notes.scriv/Files/a.rtf', 'more');
      const before = await statusMatrix({ fs: gitFs, dir: where });
      git.hookSays = 'too many words';
      await expect(
        commitChanges(disk, place, { message: 'Two', identity: ME }),
      ).rejects.toMatchObject({ kind: 'refused', said: 'too many words' });
      expect(await statusMatrix({ fs: gitFs, dir: where })).toEqual(before);
      expect((await lastCommit()).message).toBe('one');
    },
  );

  it('says why git took no new file, or did not keep who commits', async () => {
    await inRepository();
    write('Notes.scriv/Files/b.rtf', 'more');
    git.addRefused = true;
    git.ran = [];
    program.run.mockImplementation((name, args, options) =>
      args.includes('rm')
        ? Promise.resolve({ ok: true, out: '', err: '' })
        : runFake(gitFs, git, name, args, options),
    );
    await expect(commitAsMe()).rejects.toThrow('index.lock');
    git.lockedKey = 'user.email';
    await expect(commitAsMe()).rejects.toThrow('Git did not keep user.email');
  });

  it('stops outside a repository', async () => {
    await expect(commitAsMe()).rejects.toMatchObject({ kind: 'noRepository' });
    await expect(commitNeeds(disk, place.scriv)).rejects.toMatchObject({ kind: 'noRepository' });
  });

  it.each([
    ['MERGE_HEAD', 'merging', 'A merge is in progress'],
    ['rebase-merge/head-name', 'rebasing', 'A rebase'],
    ['rebase-apply/patch', 'rebasing', 'A rebase'],
    ['rebase-apply/applying', 'patching', 'A git am'],
    ['CHERRY_PICK_HEAD', 'cherryPicking', 'A cherry-pick'],
    ['REVERT_HEAD', 'reverting', 'A revert'],
    ['BISECT_LOG', 'bisecting', 'A bisect'],
    ['sequencer/todo', 'cherryPicking', 'A cherry-pick'],
  ])('makes no commit while git has a %s', async (file, kind, says) => {
    await inRepository();
    write('Notes.scriv/Files/a.rtf', 'new words');
    write(`.git/${file}`, 'pick 1234 words');
    await expect(commitAsMe()).rejects.toMatchObject({
      kind,
      message: expect.stringContaining(says),
    });
    expect((await lastCommit()).message).toBe('one');
  });

  it('makes no commit between the reverts of several commits, or with a conflict', async () => {
    await inRepository();
    write('Notes.scriv/Files/a.rtf', '<<<<<<< ours');
    write('.git/sequencer/todo', 'revert 1234 words');
    await expect(commitAsMe()).rejects.toMatchObject({ kind: 'reverting' });
    fs.rmSync(path.join(where, '.git/sequencer'), { recursive: true });
    git.conflicts = ['other.md'];
    await expect(commitAsMe()).rejects.toMatchObject({
      kind: 'conflicts',
      said: 'other.md',
      pages: [],
    });
  });

  it('names the pages with a conflict, and the side that their files hold', async () => {
    await inRepository();
    git.conflicts = ['Notes.scriv/Files/Data/A/content.rtf', 'other.md'];
    await expect(commitAsMe()).rejects.toMatchObject({
      kind: 'conflicts',
      pages: [{ change: 'both', titles: ['A'] }],
      message: expect.stringContaining(
        'Both sides changed these pages: A. Their files have no marks. They hold the side of the current branch, and git add keeps that side alone.',
      ),
    });
    write('.git/rebase-merge/done', '');
    await expect(commitAsMe()).rejects.toMatchObject({
      kind: 'rebasing',
      message: expect.stringContaining('the side of the branch that you rebase onto, and'),
    });
  });

  it('says which side deleted a file of a page, and whose changes the file holds', async () => {
    await inRepository();
    git.stages = {
      'Notes.scriv/Files/Data/A/content.rtf': [1, 2],
      'Notes.scriv/Files/Data/B/content.rtf': [1, 3],
      'Notes.scriv/Files/Data/C/content.rtf': [1],
      'Notes.scriv/Files/Data/D/content.rtf': [2],
    };
    git.conflicts = Object.keys(git.stages);
    const pages = [
      { change: 'otherDeleted', titles: ['A'] },
      { change: 'currentDeleted', titles: ['B'] },
    ];
    const keep = 'To keep a file, use git add. To delete it, use git rm.';
    const line = (page: string, deleter: string, changer: string) =>
      `One side deleted files of these pages: ${page}. It is ${deleter}. The files hold the changes of ${changer}. ${keep}`;
    await expect(commitAsMe()).rejects.toMatchObject({
      pages,
      message: expect.stringMatching(
        new RegExp(
          `content.rtf\n${line('A', 'the other side', 'the current branch')}\n${line('B', 'the current branch', 'the other side')}$`,
        ),
      ),
    });
    write('.git/rebase-merge/done', '');
    await expect(commitAsMe()).rejects.toMatchObject({
      pages,
      message: expect.stringMatching(
        new RegExp(
          `\n${line('A', 'your own commit', 'the branch that you rebase onto')}\n${line('B', 'the branch that you rebase onto', 'your own commit')}$`,
        ),
      ),
    });
  });

  it('needs git, a name and an email', async () => {
    await inRepository();
    write('Notes.scriv/Files/a.rtf', 'new words');
    expect(await commitNeeds(disk, place.scriv)).toEqual({
      missing: undefined,
      needsIdentity: true,
      isDetached: false,
    });
    const commit = () => commitChanges(disk, place, { message: 'Two' });
    await expect(commit()).rejects.toMatchObject({ kind: 'noIdentity' });
    git.git = false;
    await expect(commit()).rejects.toMatchObject({ kind: 'noGit' });
    vi.stubEnv('EMAIL', ME.email);
    writeFiles([[path.join(process.env.HOME!, '.gitconfig'), '[user]\n\tname = Sam\n']]);
    expect(await commitNeeds(disk, place.scriv)).toEqual({
      missing: 'noGit',
      needsIdentity: false,
      isDetached: false,
    });
    const value = (await log({ fs: gitFs, dir: where })).at(0)!.oid;
    await writeRef({ fs: gitFs, dir: where, ref: 'HEAD', value, force: true });
    expect(await commitNeeds(disk, place.scriv)).toMatchObject({ isDetached: true });
  });
});

/** A disk that holds these programs and nothing else. */
const macDisk = (...there: string[]) => ({
  access: async (file: unknown) => {
    if (!there.includes(String(file))) {
      throw new Error('ENOENT');
    }
  },
});

describe("the computer's git", () => {
  it("finds a Mac with no command line tools of Apple's, and never runs its git", async () => {
    runsOn('darwin');
    vi.stubEnv('PATH', '/opt/tools:/usr/bin');
    git.appleTools = false;
    expect(await gitMissing(macDisk(MAC_GIT))).toBe('noAppleTools');
    expect(git.ran).toEqual([[XCODE_SELECT, '-p']]);
    git.appleTools = true;
    expect(await gitMissing(macDisk(MAC_GIT))).toBeUndefined();
  });

  it.each([
    ['darwin', 'noAppleTools', 'run xcode-select --install.'],
    ['darwin', 'noGit', 'run xcode-select --install.'],
    ['win32', 'noGit', 'run winget install --id Git.Git -e, then open a new shell.'],
    ['linux', 'noGit', 'such as sudo apt install git or sudo dnf install git.'],
  ] as const)('says on %s how to install git, for %s', (on, missing, install) => {
    runsOn(on);
    expect(noGitError(missing).message).toContain(install);
  });

  it('takes a git of its own that comes first on the PATH of a Mac', async () => {
    runsOn('darwin');
    vi.stubEnv('PATH', '/opt/tools:/usr/bin');
    git.appleTools = false;
    git.ownGit = true;
    expect(await gitMissing(macDisk('/opt/tools/git', MAC_GIT))).toBeUndefined();
    vi.stubEnv('PATH', undefined);
    git.git = false;
    expect(await gitMissing(macDisk())).toBe('noGit');
  });

  it("opens Apple's install dialog, or says why not", async () => {
    await installAppleTools();
    expect(git.ran).toEqual([[XCODE_SELECT, '--install']]);
    git.installSays = 'Command line tools are already installed.';
    await expect(installAppleTools()).rejects.toThrow('already installed');
  });
});

/** What each Set Up Git here asks for, but for the move. */
const ASKED = { message: 'First', rulesMessage: 'Rules', identity: ME, words: MOVE_WORDS };

/** The files of the rules, which the first commit takes too. */
const RULES = ['.gitattributes', '.gitignore'];

/** Sets up git for the project, in a new folder where asked. */
const setUp = (move: boolean) => setUpProjectGit(DISK, place, { ...ASKED, move });

/** What a folder lacks that has none of the rules, and has a `.gitattributes` or not. */
const lacking = (isThere: boolean) => ({
  files: RULES.map((file) => ({ path: file, isThere: isThere && file === '.gitattributes' })),
  keys: expect.arrayContaining(['merge.scriv-page.driver', 'diff.scriv.textconv']),
  differs: [],
  replaces: [],
  links: [],
  isSetUp: false,
});

/** What Set Up Git can do for the project. */
const plan = () => planGitSetup(DISK, place, MOVE_WORDS);

describe('Set Up Git', () => {
  it('says where the repository would go, and what it needs', async () => {
    git.git = false;
    git.scrivTools = false;
    writeFiles([[path.join(where, '.gitattributes'), '*.png binary\n']]);
    expect(await planGitSetup(DISK, place, MOVE_WORDS)).toEqual({
      here: where,
      rules: lacking(true),
      move: { folder: path.join(where, 'Notes'), warnings: [], rules: lacking(false) },
      toolMissing: undefined,
      missing: 'noGit',
      needsIdentity: true,
      isDetached: false,
      isTop: false,
    });
    git.git = true;
    expect((await plan()).toolMissing).toEqual({
      kind: 'fails',
      reason: 'sh: scriv-tools: command not found',
    });
    git.scrivTools = path.join(process.env.HOME!, '.local/bin');
    expect((await plan()).toolMissing).toEqual({ kind: 'onlyLinked', folder: git.scrivTools });
    writeFiles([[path.join(where, 'Notes'), 'a file']]);
    expect(await planGitSetup(DISK, place, MOVE_WORDS)).toMatchObject({
      move: { refused: expect.stringContaining('is already there') },
    });
  });

  it('puts it in the .grimspec that holds the project', async () => {
    const grimspec = path.join(where, 'All.grimspec');
    const scriv = path.join(grimspec, 'Notes.scriv');
    writeFiles([[path.join(scriv, 'Notes.scrivx'), 'binder']]);
    expect((await planGitSetup(DISK, { scriv, grimspec }, MOVE_WORDS)).here).toBe(grimspec);
  });

  it('passes on what the system refuses', async () => {
    const files = Object.assign(Object.create(disk), {
      lstat: () => Promise.reject(new Error('EIO')),
    });
    await expect(planGitSetup({ ...DISK, files }, place, MOVE_WORDS)).rejects.toThrow('EIO');
  });

  it('commits the project and the rules alone where it is', async () => {
    const done = await setUp(false);
    expect(done).toMatchObject({ place, top: where, stopped: undefined });
    expect(await lastCommit()).toEqual({
      message: 'First',
      files: [...RULES, 'Notes.scriv/Files/a.rtf', 'Notes.scriv/Notes.scrivx'],
    });
    expect(done.rules).toMatchObject({ files: RULES, failed: [], leftOut: [] });
    expect(await getConfig({ fs: gitFs, dir: where, path: 'merge.scriv-page.driver' })).toMatch(
      /^scriv-tools version merge-page %O %A %B %P \|\| .* exit 129;;/,
    );
  });

  it('moves the project into a folder of its own first', async () => {
    const done = await setUp(true);
    const top = path.join(where, 'Notes');
    expect(done).toMatchObject({ place: { scriv: path.join(top, 'Notes.scriv') }, top });
    expect((await lastCommit(top)).files).toHaveLength(4);
    expect(fs.existsSync(path.join(where, '.git'))).toBe(false);
  });

  it('changes nothing where git is missing, or has no name', async () => {
    const asked = { ...ASKED, move: true, identity: undefined };
    await expect(setUpProjectGit(DISK, place, asked)).rejects.toMatchObject({ kind: 'noIdentity' });
    git.git = false;
    await expect(setUp(true)).rejects.toMatchObject({ kind: 'noGit' });
    expect(fs.readdirSync(where).toSorted()).toEqual(['Notes.scriv', 'Taxes.txt']);
  });

  it('keeps the move and the repository where the first commit is refused', async () => {
    git.hookSays = 'no';
    const done = await setUp(true);
    expect(done.stopped).toMatchObject({ kind: 'refused' });
    expect(done.top).toBe(path.join(where, 'Notes'));
    git.hookSays = undefined;
    expect(done.rules?.leftOut).toEqual(RULES);
    expect(await commitChanges(disk, done.place, { message: 'Again' })).toHaveLength(2);
  });

  it('leaves no half repository where the system refuses one', async () => {
    const renames = vi.fn<typeof disk.rename>(async (from, to) => {
      if (to.endsWith('.git')) {
        throw new Error('EIO');
      }
      await disk.rename(from, to);
    });
    const at = { ...DISK, files: Object.assign(Object.create(disk), { rename: renames }) };
    await expect(setUpProjectGit(at, place, { ...ASKED, move: false })).rejects.toThrow('EIO');
    expect(fs.readdirSync(where).toSorted()).toEqual(['Notes.scriv', 'Taxes.txt']);
    const moved = await setUpProjectGit(at, place, { ...ASKED, move: true });
    expect(moved).toMatchObject({ top: undefined, stopped: new Error('EIO') });
    expect(fs.readdirSync(path.join(where, 'Notes'))).toEqual(['Notes.scriv']);
  });
});

describe('Set Up Git in a repository', () => {
  it('says what the repository lacks, and gives it that in a commit of its own', async () => {
    await inRepository();
    write('Notes.scriv/Files/a.rtf', 'new words');
    expect(await plan()).toMatchObject({
      here: where,
      move: undefined,
      toolMissing: undefined,
      missing: undefined,
      needsIdentity: true,
      rules: { files: RULES.map((file) => ({ path: file, isThere: false })), isSetUp: false },
    });
    const done = await setUp(false);
    expect(done).toMatchObject({ place, top: where, stopped: undefined });
    expect(done.committed).toEqual(RULES.map((file) => ({ path: file, change: 'added' })));
    expect((await lastCommit()).message).toBe('Rules');
    expect(await changed()).toEqual([{ path: 'Notes.scriv/Files/a.rtf', change: 'changed' }]);
    expect(await plan()).toMatchObject({ needsIdentity: false, rules: { isSetUp: true } });
  });

  it('sets only the keys in a clone, whose rules are in its commits, and commits nothing', async () => {
    await inRepository();
    await setUp(false);
    const driver = 'merge.scriv-page.driver';
    await setConfig({ fs: gitFs, dir: where, path: driver, value: undefined });
    git.git = false;
    expect(await plan()).toMatchObject({
      missing: undefined,
      rules: { files: [], keys: [driver] },
    });
    const done = await setUpProjectGit(DISK, place, { ...ASKED, move: false, identity: undefined });
    expect(done).toMatchObject({ committed: [], rules: { files: [], keys: [driver] } });
  });

  it('replaces what differs only where the person asked', async () => {
    await inRepository();
    await setUp(false);
    const rules = () => fs.readFileSync(path.join(where, '.gitattributes'), 'utf8');
    const binary = rules().replace('merge=scriv-page', 'merge=binary');
    await commitFiles(where, { '.gitattributes': binary }, 'binary');
    await setUp(false);
    expect(rules()).toBe(binary);
    expect((await plan()).rules.differs).toHaveLength(1);
    const done = await setUpProjectGit(DISK, place, { ...ASKED, move: false, replace: true });
    expect(done.committed).toEqual([{ path: '.gitattributes', change: 'changed' }]);
    expect(rules()).toContain('merge=scriv-page');
  });

  it('leaves out of the commit a file that the person changed', async () => {
    await inRepository();
    write('.gitignore', 'drafts\n');
    const done = await setUp(false);
    expect(done.rules).toMatchObject({ files: RULES, leftOut: ['.gitignore'] });
    expect(done.committed).toEqual([{ path: '.gitattributes', change: 'added' }]);
    expect(fs.readFileSync(path.join(where, '.gitignore'), 'utf8')).toMatch(/^drafts\n#/);
  });

  it('changes nothing in the middle of a merge, and says why a hook refused the commit', async () => {
    await inRepository();
    write('.git/MERGE_HEAD', '');
    await expect(setUp(false)).rejects.toMatchObject({ kind: 'merging' });
    expect(fs.existsSync(path.join(where, '.gitattributes'))).toBe(false);
    fs.rmSync(path.join(where, '.git/MERGE_HEAD'));
    git.hookSays = 'no';
    expect(await setUp(false)).toMatchObject({
      committed: [],
      rules: { files: RULES, leftOut: RULES },
      stopped: { kind: 'refused' },
    });
  });

  it("runs no git at the plan on a Mac without Apple's tools", async () => {
    await inRepository();
    runsOn('darwin');
    vi.stubEnv('PATH', '/usr/bin');
    git.appleTools = false;
    git.ran = [];
    const files = Object.assign(Object.create(disk), { access: macDisk(MAC_GIT).access });
    expect(await planGitSetup({ ...DISK, files }, place, MOVE_WORDS)).toMatchObject({
      missing: 'noAppleTools',
      toolMissing: undefined,
    });
    expect(git.ran).toEqual([[XCODE_SELECT, '-p']]);
  });

  it("asks about the project's own paths", async () => {
    await inRepository();
    await setUp(false);
    write('docs/Deep.scriv/Deep.scrivx', 'binder');
    write('docs/.gitattributes', '*.rtf merge=union\n');
    write('docs/.gitignore', 'x\n');
    expect((await plan()).rules.isSetUp).toBe(true);
    place = { scriv: path.join(where, 'docs/Deep.scriv'), grimspec: undefined };
    expect((await plan()).rules).toMatchObject({
      isSetUp: false,
      differs: [{ where: 'docs/.gitattributes:1', was: '*.rtf merge=union' }],
    });
  });

  it('needs its own line for the temporary files where another folder is ignored', async () => {
    await inRepository();
    await commitFiles(where, { '.gitignore': 'docs/\n' }, 'ignore');
    await setUp(false);
    expect(fs.readFileSync(path.join(where, '.gitignore'), 'utf8')).toContain('grimspec-saving');
  });

  it('gives no rules to a project that is a repository itself', async () => {
    await initRepo(place.scriv);
    expect(await plan()).toMatchObject({ isTop: true, rules: { files: [], isSetUp: false } });
    await expect(setUp(false)).rejects.toMatchObject({ kind: 'projectIsTop' });
    expect(fs.existsSync(path.join(place.scriv, '.gitattributes'))).toBe(false);
  });

  it.each([[true], [false]])(
    'refuses a link for a file of the rules, in a repository: %s',
    async (isIn) => {
      if (isIn) {
        await inRepository();
      }
      const theirs = path.join(newFolder(), 'theirs');
      writeFiles([[theirs, 'mine\n']]);
      fs.symlinkSync(theirs, path.join(where, '.gitattributes'));
      await expect(setUp(false)).rejects.toMatchObject({
        kind: 'linkedRules',
        said: '.gitattributes',
      });
      expect(fs.readFileSync(theirs, 'utf8')).toBe('mine\n');
      expect(fs.existsSync(path.join(where, '.git'))).toBe(isIn);
    },
  );

  it('names a file that git ignores, which its commit lacks', async () => {
    await inRepository();
    await commitFiles(where, { '.gitignore': '.gitattributes\n' }, 'ignore');
    expect(await setUp(false)).toMatchObject({
      rules: { files: RULES, leftOut: ['.gitattributes'] },
      committed: [{ path: '.gitignore', change: 'changed' }],
    });
  });

  it('keeps a line that is only staged', async () => {
    await inRepository();
    await commitFiles(where, { '.gitattributes': '*.png binary\n' }, 'png');
    write('.gitattributes', '*.png binary\n*.pdf binary\n');
    await stage(where, '.gitattributes');
    write('.gitattributes', '*.png binary\n');
    const inIndex = () => statusMatrix({ fs: gitFs, dir: where, filepaths: ['.gitattributes'] });
    const done = await setUp(false);
    expect(done.rules?.leftOut).toEqual(['.gitattributes']);
    expect(await inIndex()).toEqual([['.gitattributes', 1, 2, 3]]);
  });

  it('says that the commit would be on no branch', async () => {
    await inRepository();
    expect((await plan()).isDetached).toBe(false);
    const [last] = await log({ fs: gitFs, dir: where, depth: 1 });
    await writeRef({ fs: gitFs, dir: where, ref: 'HEAD', value: last!.oid, force: true });
    expect((await plan()).isDetached).toBe(true);
  });

  it('says which key it could not set', async () => {
    await inRepository();
    const writeFile = disk.writeFile.bind(disk);
    const writes = vi.spyOn(disk, 'writeFile').mockImplementation(async (file, ...rest) => {
      if (file.endsWith('/config')) {
        throw new Error('EACCES');
      }
      await writeFile(file, ...rest);
    });
    const { rules } = await setUpProjectGit(DISK, place, { ...ASKED, move: false }).finally(() =>
      writes.mockRestore(),
    );
    expect(rules?.failed).toContainEqual({ key: 'merge.scriv-page.driver', reason: 'EACCES' });
  });
});
