import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { disk } from '@magicians/filesystem/disk';
import type { runProgram } from '@magicians/git-repository/program';
import { initRepo } from '@magicians/test-utils/disk-repos';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ran, refused, stdout, wrong } from '../../test/cli-streams.ts';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { newGit, runFake } from '../../test/fake-git.ts';
import type { FakeGit } from '../../test/fake-git.ts';
import { writeScrivList } from '../grimspec/track-scriv.ts';
import { DISK } from './convert.ts';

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
const ME = ['--name', 'Sam Writer', '--email', 'sam@example.com'];

let git: FakeGit;
let where: string;
let root: string;
let system: PropertyDescriptor;

beforeEach(() => {
  // No test depends on whether the computer that runs it is a Mac, which can have Apple's own git.
  system = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...system, value: 'linux' });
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
  root = writeProject(path.join(where, 'Notes.scriv'));
});

afterEach(() => {
  Object.defineProperty(process, 'platform', system);
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

/** Starts the repository where the project is. */
const init = (...more: string[]) => ran('git', 'init', root, ...ME, ...more);

/** What `git init` makes in a folder: the repository, and the files of its rules. */
const madeIn = (folder: string) =>
  ['.git', '.gitattributes', '.gitignore'].map((name) => path.join(folder, name));

/** Changes a file of the project. */
const edit = () => writeFiles([[path.join(root, 'Files/new.txt'), 'new']]);

/** Why a project can't move into a new folder. */
const moving = (project: string, ...more: string[]) =>
  wrong(['git', 'init', project, '--new-folder', ...more]);

describe('git init', () => {
  it('starts a repository where the project is, with a first commit', async () => {
    const { exit, stdout: told, stderr } = await init();
    expect([exit, told]).toEqual([EXIT.done, `${madeIn(where).join('\n')}\n`]);
    expect(stderr).toContain(`The project is at ${root}.`);
    expect(await stdout('git', 'changes', root)).toBe('');
  });

  it('moves the project first with --new-folder, once it has a yes', async () => {
    const folder = path.join(where, 'Notes');
    const moved = path.join(folder, 'Notes.scriv');
    const planned = await stdout('git', 'init', root, '--new-folder', '--dry-run', '--json');
    expect(JSON.parse(planned)).toEqual({
      project: moved,
      dryRun: true,
      written: madeIn(folder),
      removed: [],
      warnings: [],
    });
    expect(await refused(init('--new-folder'))).toContain('--yes');
    expect(fs.existsSync(root)).toBe(true);
    const done = JSON.parse((await init('--new-folder', '--yes', '--json')).stdout);
    expect(done).toMatchObject({ project: moved, written: madeIn(folder) });
    expect(fs.existsSync(root)).toBe(false);
  });

  it('says where the repository would go with --dry-run', async () => {
    const planned = JSON.parse(await stdout('git', 'init', root, '--dry-run', '--json'));
    expect(planned).toMatchObject({ project: root, written: madeIn(where) });
    expect(fs.existsSync(path.join(where, '.git'))).toBe(false);
  });

  it('asks for the name and the email that git has not', async () => {
    expect(await wrong(['git', 'init', root])).toContain('Give --name and --email.');
    expect(await wrong(['git', 'init', root, '--name', 'Sam'])).toContain(
      'both a name and an email',
    );
    git.git = false;
    expect(await refused(init())).toContain('This computer has no git.');
  });

  it('says where a repository gets its rules, and where scriv-tools does not run', async () => {
    git.scrivTools = false;
    const { stderr } = await init();
    expect(stderr).toContain(
      'scriv-tools does not run: sh: scriv-tools: command not found\nUntil it runs,',
    );
    expect(stderr).toContain('run npm install scriv-tools, then npx scriv-tools link.');
    expect(await refused(init())).toContain('run grim-tools git setup there');
  });

  it('says where only the folder of scriv-tools link has scriv-tools', async () => {
    git.scrivTools = path.join(process.env.HOME!, '.local/bin');
    expect((await init()).stderr).toContain(`Only ${git.scrivTools} has scriv-tools.`);
  });

  it('adds lines to a file that is there only with a yes', async () => {
    const file = path.join(where, '.gitattributes');
    writeFiles([[file, '*.png binary\n']]);
    expect(await refused(init())).toContain('--yes');
    expect(fs.existsSync(path.join(where, '.git'))).toBe(false);
    expect((await init('--yes')).exit).toBe(EXIT.done);
    expect(fs.readFileSync(file, 'utf8')).toMatch(
      /^\*\.png binary\n#.*\n\*\.scrivx merge=scrivx\n/,
    );
  });

  it('says which key it could not set', async () => {
    const write = disk.writeFile.bind(disk);
    vi.spyOn(disk, 'writeFile').mockImplementation(async (file, ...rest) => {
      if (String(rest[0]).includes('[merge')) {
        throw new Error('EACCES');
      }
      await write(file, ...rest);
    });
    expect((await init()).stderr).toContain('Could not set merge.scrivx.name: EACCES');
  });

  it('says why the project can not move', async () => {
    const inside = writeProject(path.join(where, 'All.grimspec', 'Notes.scriv'));
    expect(await moving(inside)).toContain('is its project folder already');
    fs.symlinkSync(root, path.join(where, 'Link.scriv'));
    expect(await moving(path.join(where, 'Link.scriv'))).toContain(`Give ${root}.`);
    const other = writeProject(path.join(where, 'Other.scriv'));
    const beside = path.join(where, 'Kept.grimspec');
    fs.mkdirSync(beside);
    await writeScrivList(DISK, beside, [root, other]);
    expect(await moving(root, '--grimspec', beside)).toContain('for other projects too');
    const far = path.join(newFolder(), 'Far.grimspec');
    fs.mkdirSync(far);
    await writeScrivList(DISK, far, [root]);
    expect(await moving(root, '--grimspec', far)).toContain('from another folder');
    writeFiles([[path.join(where, 'Notes'), 'a file']]);
    expect(await moving(root)).toContain('replaces nothing');
    fs.rmSync(path.join(where, 'Notes'));
    writeFiles([[path.join(root, 'Files/user.lock'), '']]);
    expect(await moving(root)).toContain('Close the project in Scrivener first.');
  });

  it('says where the project is, and why, where it stopped part way', async () => {
    git.hookSays = 'too many words';
    const { exit, stdout: told, stderr } = await init('--new-folder', '--yes');
    expect(exit).toBe(EXIT.failed);
    expect(told).toBe(`${madeIn(path.join(where, 'Notes')).join('\n')}\n`);
    expect(stderr).toContain('too many words');
    expect(stderr).toContain('No commit has .gitattributes. Commit it with git.');
  });

  it('names no repository where the move is all that it did', async () => {
    const rename = disk.rename.bind(disk);
    vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
      if (to.endsWith('.git')) {
        throw new Error('EIO');
      }
      await rename(from, to);
    });
    const { exit, stdout: told, stderr } = await init('--new-folder', '--yes');
    expect([exit, told]).toEqual([EXIT.failed, '']);
    expect(stderr).toContain(`The project is at ${path.join(where, 'Notes', 'Notes.scriv')}.`);
    expect(stderr).toContain('EIO');
  });
});

describe('git commit and git changes', () => {
  it('commits what git changes prints, and nothing with --dry-run', async () => {
    await init();
    edit();
    const line = 'added    Notes.scriv/Files/new.txt\n';
    expect(await stdout('git', 'changes', root)).toBe(line);
    expect(JSON.parse(await stdout('git', 'changes', root, '--json'))).toEqual({
      top: where,
      changes: [{ path: 'Notes.scriv/Files/new.txt', change: 'added' }],
      isIgnored: false,
      listsOwn: false,
    });
    const planned = await ran('git', 'commit', root, '-m', 'Two', '--dry-run');
    expect(planned.stdout).toBe(line);
    expect(planned.stderr).toContain('The command made no commit');
    expect(await stdout('git', 'commit', root, '-m', 'Two')).toBe(line);
    const again = await ran('git', 'commit', root, '-m', 'Three');
    expect(again).toMatchObject({ exit: EXIT.done, stdout: '' });
    expect(again.stderr).toContain('no changes to commit');
    expect(JSON.parse(await stdout('git', 'commit', root, '-m', 'Three', '--json'))).toEqual({
      dryRun: false,
      top: where,
      committed: [],
    });
    expect((await ran('git', 'changes', root)).stderr).toContain('has a commit');
  });

  it('says that git ignores the project, or that the computer has no git', async () => {
    writeFiles([[path.join(where, '.gitignore'), '*.scriv\n']]);
    await initRepo(where);
    const ignored = 'Git ignores';
    expect((await ran('git', 'changes', root)).stderr).toContain(ignored);
    const planned = await ran('git', 'commit', root, '-m', 'Two', ...ME, '--dry-run');
    expect(planned.stderr).toContain(ignored);
    expect(await refused(ran('git', 'commit', root, '-m', 'Two', ...ME))).toContain(ignored);
    git.git = false;
    expect(await refused(ran('git', 'changes', root))).toContain('This computer has no git.');
  });

  it('says how to start a repository, and why git refused', async () => {
    expect(await refused(ran('git', 'changes', root))).toContain('grim-tools git init starts one.');
    await init();
    edit();
    git.hookSays = 'too many words';
    expect(await refused(ran('git', 'commit', root, '-m', 'Two'))).toContain('too many words');
  });
});
