/**
 * The real git sets up a project's repository and commits its own changes, as Set Up Git and Commit
 * ask of it. The tests run a fake git over isomorphic-git, so only this check shows that git takes
 * the commands, that a hook of the repository runs, and that nothing else of the person's goes in. It
 * shows too that the changes and the commit stand up to what git does on this disk: a conflict, an
 * accent, a link, a filter, a submodule and a stop.
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { checkFolder, ENDS_IN_TIME, endAfterCheck } from '@magicians/config/vitest/live-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { DISK, WORDS } from '../src/cli/convert.ts';
import type { ProjectPlace } from '../src/grimspec/project-place.ts';
import {
  commitChanges,
  commitNeeds,
  setUpProjectGit,
  uncommittedChanges,
} from '../src/git/project-git.ts';

const ME = { name: 'Sam Writer', email: 'sam@example.com' };
const MOVE_WORDS = { ...WORDS, keptElsewhere: () => 'elsewhere' };

let where: string;
let place: ProjectPlace;

/** What the real git writes to stdout in a folder. It throws where git fails. */
function git(folder: string, ...args: string[]): string {
  const ran = spawnSync('git', args, { ...ENDS_IN_TIME, cwd: folder, encoding: 'utf8' });
  if (ran.status !== 0) {
    throw new Error(`Command failed: git ${args.join(' ')}\n${ran.stderr}`);
  }
  return ran.stdout.trim();
}

beforeEach(() => {
  where = checkFolder('project-git-live-');
  // No config of the computer's own, so git has no name, no email and no hooks but the check's.
  vi.stubEnv('HOME', where);
  vi.stubEnv('XDG_CONFIG_HOME', join(where, '.config'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  // A folder in a repository, as the scratch folder of this one is, counts as outside it.
  vi.stubEnv('GIT_CEILING_DIRECTORIES', where);
  const scriv = join(where, 'work', 'No*tes.scriv');
  mkdirSync(join(scriv, 'Files'), { recursive: true });
  writeFileSync(join(scriv, 'Notes.scrivx'), 'binder');
  writeFileSync(join(scriv, 'Files', 'a.rtf'), 'words');
  writeFileSync(join(where, 'work', 'Taxes.txt'), 'not the project');
  place = { scriv, grimspec: undefined };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a project's git, with the real git", () => {
  it('moves the project, commits it alone, and then commits only its own changes', async () => {
    const made = await setUpProjectGit(DISK, place, {
      move: true,
      message: 'Add the project',
      rulesMessage: 'Add the rules',
      identity: ME,
      words: MOVE_WORDS,
    });
    expect(made.stopped).toBeUndefined();
    const { top } = made;
    expect(existsSync(place.scriv)).toBe(false);
    expect(existsSync(join(where, 'work', 'Taxes.txt'))).toBe(true);
    expect(git(top!, 'ls-files').split('\n')).toEqual([
      '.gitattributes',
      '.gitignore',
      'No*tes.scriv/Files/a.rtf',
      'No*tes.scriv/Notes.scrivx',
    ]);
    expect(git(top!, 'log', '-1', '--format=%an <%ae> %s')).toBe(
      'Sam Writer <sam@example.com> Add the project',
    );
    const { scriv } = made.place;
    writeFileSync(join(scriv, 'Files', 'a.rtf'), 'new words');
    writeFileSync(join(scriv, 'Files', 'b.rtf'), 'more');
    rmSync(join(scriv, 'Notes.scrivx'));
    writeFileSync(join(top!, 'Other.txt'), 'staged by the person');
    git(top!, 'add', 'Other.txt');
    expect(await commitNeeds(DISK.files, scriv)).toEqual({
      missing: undefined,
      needsIdentity: false,
      isDetached: false,
    });
    await commitChanges(DISK.files, made.place, { message: 'Change it' });
    expect(git(top!, 'show', '--name-status', '--format=').split('\n')).toEqual([
      'M\tNo*tes.scriv/Files/a.rtf',
      'A\tNo*tes.scriv/Files/b.rtf',
      'D\tNo*tes.scriv/Notes.scrivx',
    ]);
    expect(git(top!, 'status', '--porcelain')).toBe('A  Other.txt');
    expect((await uncommittedChanges(DISK.files, made.place))?.changes).toEqual([]);
  });

  it('runs the hook, and leaves the files and the index as they were where it refuses', async () => {
    const { top } = await setUpProjectGit(DISK, place, {
      move: false,
      message: 'Add the project',
      rulesMessage: 'Add the rules',
      identity: ME,
      words: MOVE_WORDS,
    });
    const hook = join(top!, '.git', 'hooks', 'pre-commit');
    mkdirSync(join(hook, '..'), { recursive: true });
    writeFileSync(hook, '#!/bin/sh\necho "lint: 2 errors" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    writeFileSync(join(place.scriv, 'Files', 'b.rtf'), 'more');
    const before = git(top!, 'status', '--porcelain');
    await expect(commitChanges(DISK.files, place, { message: 'No' })).rejects.toMatchObject({
      kind: 'refused',
      said: expect.stringContaining('lint: 2 errors'),
    });
    expect(git(top!, 'status', '--porcelain')).toBe(before);
    expect(git(top!, 'rev-list', '--count', 'HEAD')).toBe('1');
  });
});

const FILE = 'No*tes.scriv/Files/a.rtf';
const WHO = ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com'];

/** Makes a repository of the folder that the project is in, with a commit of it, by git alone. */
function repository(folder = join(where, 'work')) {
  git(folder, 'init', '--quiet', '--initial-branch=main');
  git(folder, 'add', '--', '.');
  git(folder, ...WHO, 'commit', '--quiet', '-m', 'one');
  return folder;
}

/** Writes the document of the project. */
const write = (text: string) => writeFileSync(join(place.scriv, 'Files', 'a.rtf'), text);

const changes = async (of = place) =>
  (await uncommittedChanges(DISK.files, of))?.changes.map((each) => `${each.change} ${each.path}`);

const commit = (of = place, signal?: AbortSignal) =>
  commitChanges(DISK.files, of, { message: 'Mine', identity: ME, signal });

/** Runs a command of git that ends in a conflict. */
const conflicting = (folder: string, ...args: string[]) =>
  expect(() => git(folder, ...WHO, ...args)).toThrow('Command failed');

/** Puts another text of the document on a branch, and a third on main. */
function twoTexts(top: string) {
  git(top, 'switch', '--quiet', '-c', 'other');
  write('theirs');
  git(top, ...WHO, 'commit', '--quiet', '-am', 'theirs');
  git(top, 'switch', '--quiet', 'main');
  write('ours');
  git(top, ...WHO, 'commit', '--quiet', '-am', 'ours');
}

describe('a commit while the real git is in the middle of something', () => {
  it.each([
    ['merging', ['merge', 'other']],
    ['rebasing', ['rebase', 'other']],
    ['cherryPicking', ['cherry-pick', 'other']],
    ['reverting', ['revert', '--no-edit', 'HEAD~1']],
  ])('is refused while git is %s, and the conflict stays', async (kind, args) => {
    const top = repository();
    twoTexts(top);
    conflicting(top, ...args);
    const before = git(top, 'ls-files', '--stage');
    await expect(commit()).rejects.toMatchObject({ kind });
    expect(git(top, 'ls-files', '--stage')).toBe(before);
  });

  it('is refused with the conflict of a stash, and during a bisect', async () => {
    const top = repository();
    write('stashed');
    git(top, ...WHO, 'stash', '--quiet');
    write('ours');
    git(top, ...WHO, 'commit', '--quiet', '-am', 'ours');
    conflicting(top, 'stash', 'pop');
    await expect(commit()).rejects.toMatchObject({ kind: 'conflicts', said: FILE });
    git(top, 'reset', '--quiet', '--hard');
    git(top, 'bisect', 'start');
    write('mine');
    await expect(commit()).rejects.toMatchObject({ kind: 'bisecting' });
  });
});

describe('the changes of a project, as the real git finds them', () => {
  it('has each name with an accent once, and a link as a link', async () => {
    const scriv = join(where, 'accents', 'Cafe\u0301.scriv');
    mkdirSync(scriv, { recursive: true });
    writeFileSync(join(scriv, 'e\u0301.rtf'), 'one');
    symlinkSync('e\u0301.rtf', join(scriv, 'link'));
    const asked = {
      move: false,
      message: 'One',
      rulesMessage: 'Rules',
      identity: ME,
      words: MOVE_WORDS,
    };
    const made = await setUpProjectGit(DISK, { scriv, grimspec: undefined }, asked);
    expect(made.stopped).toBeUndefined();
    const top = made.top!;
    expect(git(top, 'ls-files', '-z').split('\0').filter(Boolean)).toHaveLength(4);
    expect(git(top, 'status', '--porcelain')).toBe('');
    writeFileSync(join(scriv, 'e\u0301.rtf'), 'two');
    writeFileSync(join(scriv, 'u\u0308.rtf'), 'new');
    expect(await commit(made.place)).toHaveLength(2);
    expect(git(top, 'ls-files', '-z').split('\0').filter(Boolean)).toHaveLength(5);
    expect(await changes(made.place)).toEqual([]);
    rmSync(join(scriv, 'link'));
    git(top, 'checkout', '--', '.');
    expect(lstatSync(join(scriv, 'link')).isSymbolicLink()).toBe(true);
    const own = git(top, 'config', '--local', '--list')
      .split('\n')
      .filter((line) => line.startsWith('core.'));
    const plain = join(where, 'plain');
    mkdirSync(plain);
    git(plain, 'init', '--quiet');
    const gits = git(plain, 'config', '--local', '--list').split('\n');
    expect(own.toSorted()).toEqual(gits.filter((line) => line.startsWith('core.')).toSorted());
  });

  it('has none where git writes the same bytes, by its line endings', async () => {
    const top = repository();
    writeFileSync(join(top, '.gitattributes'), '* text=auto\n');
    write('one\n');
    await commit();
    write('one\r\n');
    expect(await changes()).toEqual([]);
    write('two\r\n');
    expect(await changes()).toEqual([`changed ${FILE}`]);
    await commit();
    expect(await changes()).toEqual([]);
  });

  it('has none where the index alone differs, or git ignores the project', async () => {
    const top = repository();
    write('staged');
    git(top, 'add', '--', '.');
    write('words');
    expect(await changes()).toEqual([]);
    const drafts = join(where, 'drafts');
    mkdirSync(join(drafts, 'in', 'New.scriv'), { recursive: true });
    writeFileSync(join(drafts, 'in', 'New.scriv', 'a.rtf'), 'words');
    writeFileSync(join(drafts, '.gitignore'), 'in/\n');
    repository(drafts);
    const ignored = { scriv: join(drafts, 'in', 'New.scriv'), grimspec: undefined };
    expect(await uncommittedChanges(DISK.files, ignored)).toMatchObject({ isIgnored: true });
    await expect(commit(ignored)).rejects.toMatchObject({ kind: 'ignored' });
  });

  it('commits a project of a submodule there, and none of the repository around it', async () => {
    const top = repository();
    const outer = join(where, 'outer');
    mkdirSync(outer);
    writeFileSync(join(outer, 'read.me'), 'outer');
    repository(outer);
    git(outer, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', top, 'sub');
    const inside = { scriv: join(outer, 'sub', 'No*tes.scriv'), grimspec: undefined };
    writeFileSync(join(inside.scriv, 'Files', 'a.rtf'), 'in the submodule');
    expect(await changes(inside)).toEqual([`changed ${FILE}`]);
    await commit(inside);
    expect(git(join(outer, 'sub'), 'log', '-1', '--format=%s')).toBe('Mine');
    expect(git(outer, 'rev-list', '--count', 'HEAD')).toBe('1');
  });

  it('says why a bare repository can not take a commit', async () => {
    const top = repository();
    git(top, 'config', 'core.bare', 'true');
    write('mine');
    await expect(changes()).rejects.toMatchObject({
      kind: 'unread',
      said: expect.stringContaining('work tree'),
    });
  });
});

/** Gives the repository a hook that runs before each commit. */
function giveHook(top: string, name: string, ...lines: string[]) {
  const file = join(top, '.git', 'hooks', name);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, ['#!/bin/sh', ...lines, ''].join('\n'));
  chmodSync(file, 0o755);
}

describe('a commit that the real git does not make', () => {
  it('leaves the index of a folder that is a file now', async () => {
    const top = repository();
    rmSync(join(place.scriv, 'Files'), { recursive: true });
    writeFileSync(join(place.scriv, 'Files'), 'a file');
    giveHook(top, 'pre-commit', 'exit 1');
    const before = [git(top, 'ls-files', '--stage'), git(top, 'status', '--porcelain')];
    await expect(commit()).rejects.toMatchObject({ kind: 'refused' });
    expect([git(top, 'ls-files', '--stage'), git(top, 'status', '--porcelain')]).toEqual(before);
    rmSync(join(top, '.git', 'hooks', 'pre-commit'));
    expect(await commit()).toHaveLength(2);
    expect(git(top, 'status', '--porcelain')).toBe('');
  });

  it.each([
    ['pre-commit', 'stopped', '1'],
    ['post-commit', 'made', '2'],
  ])('ends a %s hook that hangs, with what it runs', async (name, end, count) => {
    const top = repository();
    writeFileSync(join(place.scriv, 'Files', 'b.rtf'), 'new');
    // The hook takes no notice of the first signal, and says that it runs.
    giveHook(top, name, "trap '' TERM", `echo $$ > '${join(where, 'runs')}'`, 'sleep 60');
    const before = git(top, 'ls-files', '--stage');
    const stop = new AbortController();
    const looks = setInterval(() => existsSync(join(where, 'runs')) && stop.abort(), 50);
    endAfterCheck(() => clearInterval(looks));
    const ended = await commit(place, stop.signal).then(
      () => 'made',
      (failed) => failed.kind,
    );
    expect(ended).toBe(end);
    expect(git(top, 'rev-list', '--count', 'HEAD')).toBe(count);
    const pid = Number(readFileSync(join(where, 'runs'), 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow('ESRCH');
    expect(existsSync(join(top, '.git', 'index.lock'))).toBe(false);
    const isKept = git(top, 'ls-files', '--stage') === before;
    expect(isKept).toBe(end === 'stopped');
  });
});

/** The document of the project, with its colour table, one paragraph of its own, and a last one. */
const page = (colours: string, red: number, second: string, last: string) =>
  `{\\rtf1\\ansi\n{\\colortbl;${colours}}\n\\pard ${second}\\\n\\pard Third.\\\n\\pard {\\cf${red} Red words.}\\\n\\pard Fifth.\\\n\\pard Sixth.\\\n\\pard ${last}}`;
const RED = '\\red255\\green0\\blue0;';
const BLUE = '\\red0\\green0\\blue255;';
const PAGE = join('Notes.scriv', 'Files', 'Data', 'A', 'content.rtf');

/** Sets up git for the project where it is. */
const setUpHere = () =>
  setUpProjectGit(DISK, place, {
    move: false,
    message: 'Add the project',
    rulesMessage: 'Add the rules',
    identity: ME,
    words: MOVE_WORDS,
  });

/** What the page has once both edits are in it, with each red word still red. */
function expectBoth(text: string) {
  expect(text).toContain('Here is the whole second line now.');
  expect(text).not.toContain('<<<<<<<');
  expect(text).toContain('{\\colortbl;\\red255\\green0\\blue0;}');
  expect(text).toMatch(/\\cf1 Red words\.[^]*\\cf1 red\b/);
}

describe('a merge of two edits of one page, after Set Up Git', () => {
  let work: string;

  beforeEach(() => {
    work = join(where, 'pages');
    const scriv = join(work, 'Notes.scriv');
    mkdirSync(join(work, PAGE, '..'), { recursive: true });
    writeFileSync(
      join(scriv, 'Notes.scrivx'),
      '<ScrivenerProject Version="2.0"><Binder/></ScrivenerProject>\n',
    );
    writeFileSync(join(work, PAGE), page(RED, 1, 'Here is the second line.', 'Last.'));
    place = { scriv, grimspec: undefined };
    // The scriv-tools that this package installs stands on the PATH, before any that the computer has.
    const bin = join(import.meta.dirname, '..', 'node_modules', '.bin');
    vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
  });

  /** Changes the page on two branches, one of which gives its colours other numbers. */
  function changeBoth() {
    const ours = git(work, 'symbolic-ref', '--short', 'HEAD');
    git(work, 'checkout', '--quiet', '-b', 'theirs');
    writeFileSync(join(work, PAGE), page(BLUE + RED, 2, 'Here is the whole second line.', 'Last.'));
    git(work, ...WHO, 'commit', '--quiet', '-am', 'theirs');
    git(work, 'checkout', '--quiet', ours);
    writeFileSync(
      join(work, PAGE),
      page(RED, 1, 'Here is the second line now.', 'Last, with {\\cf1 red}.'),
    );
    git(work, ...WHO, 'commit', '--quiet', '-am', 'ours');
  }

  /** Merges two edits of the page, and gives the page after. */
  function merged() {
    changeBoth();
    git(work, ...WHO, 'merge', '--quiet', '-m', 'both', 'theirs');
    return readFileSync(join(work, PAGE), 'utf8');
  }

  it('keeps both edits and the colours in a new repository, and diffs the page as text', async () => {
    expect(await setUpHere()).toMatchObject({ stopped: undefined, rules: { failed: [] } });
    expectBoth(merged());
    expect(git(work, 'show', 'theirs', '--', PAGE)).toMatch(/^\+Here is the whole second line\.$/m);
  });

  it('stops before it changes the page where scriv-tools is not there, and a rebase drops no commit', async () => {
    await setUpHere();
    changeBoth();
    const ours = readFileSync(join(work, PAGE), 'utf8');
    vi.stubEnv('PATH', '/usr/bin:/bin');
    expect(() => git(work, ...WHO, 'merge', '-m', 'both', 'theirs')).toThrow('Command failed');
    expect(git(work, 'status', '--porcelain')).toBe('');
    expect(readFileSync(join(work, PAGE), 'utf8')).toBe(ours);
    expect(() => git(work, ...WHO, 'rebase', 'theirs')).toThrow('Command failed');
    git(work, 'add', '-A');
    expect(() => git(work, ...WHO, 'rebase', '--continue')).toThrow('Command failed');
    git(work, 'rebase', '--abort');
    expect(readFileSync(join(work, PAGE), 'utf8')).toBe(ours);
  });

  it('keeps them in a repository that was there before', async () => {
    repository(work);
    expect(await setUpHere()).toMatchObject({ stopped: undefined, committed: [{}, {}] });
    expectBoth(merged());
  });
});
