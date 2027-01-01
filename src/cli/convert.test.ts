import * as fs from 'node:fs';
import * as path from 'node:path';
import { disk } from '@magicians/filesystem/disk';
import { EXIT } from '@magicians/command-line/exit-codes';
import { initRepo } from '@magicians/test-utils/disk-repos';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { answered, ran, refused, wrong } from '../../test/cli-streams.ts';
import { newFolder, writeProject } from '../../test/disk-project.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';
import { convertScriv } from '../convert/convert-scriv.ts';
import type { ConvertWords } from '../convert/convert-words.ts';
import { CONVERT_MARK, STAGED } from '../convert/run-names.ts';
import { ownFilesIgnored } from '../grimspec/kept-files.ts';
import { SCRIV_LIST } from '../grimspec/scriv-list.ts';
import { DISK } from './convert.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** The project of the tests, and the `.grimspec` that a convert makes for it, in a folder of their own. */
function start() {
  const where = newFolder();
  const grimspec = path.join(where, 'Notes.grimspec');
  return {
    where,
    root: writeProject(path.join(where, 'Notes.scriv')),
    grimspec,
    inside: path.join(grimspec, 'Notes.scriv'),
  };
}

/** Each file under a folder, by its path in it, with its bytes. */
const filesIn = (folder: string) =>
  new Map(
    fs
      .readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter((name) => !fs.statSync(path.join(folder, name)).isDirectory())
      .toSorted()
      .map((name) => [name, fs.readFileSync(path.join(folder, name), 'latin1')]),
  );

/** Runs `project convert`. */
const convert = (...rawArgs: string[]) => ran('project', 'convert', ...rawArgs);

/** Runs `project export`. */
const exportTo = (...rawArgs: string[]) => ran('project', 'export', ...rawArgs);

beforeEach(() => {
  vi.stubEnv('HOME', path.join(DISK_FOLDER, 'home'));
  vi.stubEnv('XDG_CONFIG_HOME', path.join(DISK_FOLDER, 'home', '.config'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const refusal = () => 'refused';

/** Words for a convert that nothing refuses. */
const REFUSALS: ConvertWords = {
  alreadyThere: refusal,
  inOne: refusal,
  isLink: refusal,
  scrivenerHolds: refusal,
  tracksOthers: refusal,
  intoItself: refusal,
  intoGrimspec: refusal,
  holdsProject: refusal,
  holdsLink: refusal,
  linkLeaves: refusal,
  notBack: refusal,
  linkBreaks: refusal,
  staysBehind: refusal,
  leftBehind: refusal,
};

/** A `.grimspec` beside the project that tracks it, with one proposal. */
function tracking(where: string) {
  const beside = path.join(where, 'Docs.grimspec');
  fs.mkdirSync(path.join(beside, 'proposals'), { recursive: true });
  fs.writeFileSync(path.join(beside, 'proposals/fix.patch'), 'patch');
  fs.writeFileSync(
    path.join(beside, SCRIV_LIST),
    JSON.stringify({ scriv: [{ relative: '../Notes.scriv' }] }),
  );
  return beside;
}

describe('project convert', () => {
  it('moves the .scriv into a .grimspec with --yes, and says where it is', async () => {
    const { root, grimspec, inside } = start();
    const project = filesIn(root);
    const { stdout, stderr, exit } = await convert(root, '--yes');
    expect(exit).toBe(EXIT.done);
    expect(stdout).toBe(`${inside}\nremoved ${root}\n`);
    expect(stderr).toBe(`${grimspec} has a git repository of its own.\n`);
    expect(filesIn(inside)).toEqual(project);
    expect(fs.existsSync(root)).toBe(false);
  });

  it('asks at a terminal, with both paths and the new place, and takes a yes', async () => {
    const { root, grimspec, inside } = start();
    const { stderr, exit } = await answered('y', 'project', 'convert', root);
    expect(stderr).toContain(
      `Move ${root} into ${grimspec}? Its new place is then ${inside}. [y/N]`,
    );
    expect(exit).toBe(EXIT.done);
    expect(fs.existsSync(inside)).toBe(true);
  });

  it('changes nothing on a no, with --no-input, or with no terminal', async () => {
    const { where, root } = start();
    const before = filesIn(where);
    expect(await refused(answered('n', 'project', 'convert', root))).toContain('the answer was no');
    expect(await refused(convert(root, '--no-input'))).toContain('--no-input turns off');
    expect(await refused(convert(root))).toContain('there is no terminal');
    expect(filesIn(where)).toEqual(before);
  });

  it('puts a copy in the .grimspec with --copy, and asks nothing', async () => {
    const { root, inside } = start();
    const { stdout, exit } = await convert(root, '--copy');
    expect(exit).toBe(EXIT.done);
    expect(stdout).toBe(`${inside}\n`);
    expect(filesIn(inside)).toEqual(filesIn(root));
  });

  it('says what it would do with --dry-run, and writes nothing', async () => {
    const { where, root, grimspec, inside } = start();
    const before = filesIn(where);
    const { stdout, stderr } = await convert(root, '--dry-run');
    expect(stdout).toBe(`${inside}\nremoved ${root}\n`);
    expect(stderr).toBe(
      `${grimspec} would get a git repository of its own.\nThe command wrote nothing, because --dry-run was given.\n`,
    );
    expect(filesIn(where)).toEqual(before);
    expect(fs.existsSync(grimspec)).toBe(false);
  });

  it.each([['wrap', '--yes'] as const, ['copy', '--copy'] as const])(
    'makes the same files as the call that GrimSpec makes: %s',
    async (way, option) => {
      const [one, other] = [start(), start()];
      await convert(one.root, option);
      await convertScriv(DISK, { root: other.root, way, words: REFUSALS });
      const made = filesIn(one.where);
      expect(made.has('Notes.grimspec/.git/HEAD')).toBe(true);
      expect(made).toEqual(filesIn(other.where));
    },
  );

  it('gives JSON, and makes no repository in another one', async () => {
    const { where, root, grimspec, inside } = start();
    await initRepo(where);
    const { stdout, stderr } = await convert(root, '--yes', '--json');
    expect(JSON.parse(stdout)).toEqual({
      grimspec,
      git: false,
      dryRun: false,
      written: [inside],
      removed: [root],
      warnings: [],
    });
    expect(stderr).toBe('');
  });

  it('takes in the files of the .grimspec that --grimspec gives', async () => {
    const { where, root, grimspec } = start();
    const beside = path.join(where, 'Docs.grimspec');
    fs.mkdirSync(path.join(beside, 'proposals'), { recursive: true });
    fs.writeFileSync(path.join(beside, 'proposals', 'fix.patch'), 'patch');
    const list = { scriv: [{ relative: '../Notes.scriv' }, { relative: '../Other.scriv' }] };
    fs.writeFileSync(path.join(beside, SCRIV_LIST), JSON.stringify(list));
    expect((await convert(root, '--copy', '--grimspec', beside)).exit).toBe(EXIT.done);
    expect(fs.readFileSync(path.join(grimspec, 'proposals', 'fix.patch'), 'utf8')).toBe('patch');
    expect(fs.existsSync(path.join(beside, '.gitignore'))).toBe(false);
    expect(fs.readFileSync(path.join(beside, SCRIV_LIST), 'utf8')).not.toContain('Notes');
  });

  it('refuses with a code for each reason, and changes nothing', async () => {
    const { where, root, grimspec, inside } = start();
    fs.mkdirSync(grimspec);
    expect(await wrong(['project', 'convert', root, '--yes'], EXIT.alreadyThere)).toContain(
      `${grimspec} is already there, and the command replaces nothing.`,
    );
    writeProject(inside);
    expect(await wrong(['project', 'convert', grimspec, '--yes'])).toContain(
      `${inside} is in a .grimspec already.`,
    );
    fs.writeFileSync(path.join(root, 'Files', 'user.lock'), 'lock');
    expect(await refused(convert(root, '--yes'))).toContain(
      `Scrivener has ${root} open, so the command can't move it.`,
    );
    const shared = path.join(where, 'Notes2.grimspec');
    const other = writeProject(path.join(where, 'Notes2.scriv'));
    fs.mkdirSync(shared);
    const list = { scriv: [{ relative: '../Notes2.scriv' }, { relative: '../Notes.scriv' }] };
    fs.writeFileSync(path.join(shared, SCRIV_LIST), JSON.stringify(list));
    expect(await wrong(['project', 'convert', other, '--yes', '--grimspec', shared])).toContain(
      `${shared} tracks other projects too (${root}), so it can't hold Notes2.scriv.`,
    );
  });

  it('refuses to move a link, and says where it leads', async () => {
    const { where, root } = start();
    const link = path.join(where, 'Link.scriv');
    fs.symlinkSync('Notes.scriv', link);
    expect(await wrong(['project', 'convert', link, '--yes'])).toContain(
      `${link} is a link to ${root}, so a move would take only the link.`,
    );
    expect(fs.existsSync(path.join(where, 'Link.grimspec'))).toBe(false);
  });

  it('takes its changes back where the disk is full, or its list will not read', async () => {
    const { where, root } = start();
    const before = filesIn(where);
    const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    vi.spyOn(disk, 'copyFile').mockRejectedValueOnce(full);
    expect(await refused(convert(root, '--copy'))).toContain('no space left on device');
    expect(filesIn(where)).toEqual(before);
    const beside = path.join(where, 'Docs.grimspec');
    fs.mkdirSync(beside);
    const list = path.join(beside, SCRIV_LIST);
    fs.writeFileSync(list, JSON.stringify({ scriv: [{ relative: '../Notes.scriv' }] }));
    const rm = disk.rm.bind(disk);
    vi.spyOn(disk, 'rm').mockImplementation(async (at, options) => {
      if (at === list) {
        throw Object.assign(new Error('EACCES: permission denied'), {
          code: 'EACCES',
          syscall: 'rm',
          path: list,
        });
      }
      await rm(at, options);
    });
    const denied = await refused(convert(root, '--yes', '--grimspec', beside), EXIT.denied);
    expect(denied).toContain(`You do not have permission to use ${list}.`);
    expect(fs.existsSync(root)).toBe(true);
  });

  it('takes in what a .grimspec elsewhere keeps for the project', async () => {
    const { where, root, grimspec, inside } = start();
    const beside = path.join(where, 'Docs.grimspec');
    fs.mkdirSync(path.join(beside, 'proposals'), { recursive: true });
    fs.writeFileSync(path.join(beside, 'proposals/fix.patch'), 'patch');
    fs.writeFileSync(
      path.join(beside, SCRIV_LIST),
      JSON.stringify({ scriv: [{ relative: '../Notes.scriv' }] }),
    );
    fs.mkdirSync(path.join(beside, 'views/Notes'), { recursive: true });
    for (const folder of ['.', 'views/Notes']) {
      fs.writeFileSync(path.join(beside, folder, '.gitignore'), '/mine\n');
    }
    const { stdout } = await convert(root, '--yes', '--grimspec', beside);
    expect(stdout).toContain(inside);
    expect(fs.readFileSync(path.join(grimspec, '.gitignore'), 'utf8')).toBe(
      ownFilesIgnored('/mine\n'),
    );
    expect(fs.readFileSync(path.join(grimspec, 'proposals/fix.patch'), 'utf8')).toBe('patch');
    expect(fs.existsSync(path.join(beside, 'proposals'))).toBe(false);
  });

  it('names what leaves the other .grimspec, in the question, --dry-run and --json', async () => {
    const { where, root, inside } = start();
    const beside = tracking(where);
    const going = path.join(beside, 'proposals');
    const given = ['project', 'convert', root, '--grimspec', beside];
    expect((await ran(...given, '--dry-run')).stdout).toBe(
      `${inside}\nremoved ${root}\nremoved ${going}\n`,
    );
    expect(await refused(answered('n', ...given))).toContain(
      `These go into the new .grimspec too:\n${going}\nMove ${root}`,
    );
    const { stdout } = await ran(...given, '--yes', '--json');
    expect(JSON.parse(stdout)).toMatchObject({ removed: [root, going], warnings: [] });
  });

  it('warns of a .grimspec beside it that keeps files for the project, and goes on with --yes', async () => {
    const { where, root, inside } = start();
    const beside = tracking(where);
    const said = `${beside} keeps files for ${root}, and this convert leaves them there. To take them along, give --grimspec ${beside}.`;
    expect((await convert(root, '--dry-run')).stderr).toContain(said);
    expect(await refused(answered('n', 'project', 'convert', root))).toContain(`${said}\nMove`);
    const { stdout, stderr } = await convert(root, '--yes');
    expect(stdout).toContain(inside);
    expect(stderr).toContain(said);
    expect(fs.existsSync(path.join(beside, 'proposals/fix.patch'))).toBe(true);
  });

  it('says what it could not do, in words', async () => {
    const { where, root, grimspec, inside } = start();
    const beside = tracking(where);
    fs.symlinkSync('../Docs.grimspec', path.join(root, 'Folder'));
    expect(await refused(convert(root, '--copy'))).toContain(
      `${path.join(root, 'Folder')} is a link to ../Docs.grimspec, which is no file`,
    );
    fs.rmSync(path.join(root, 'Folder'));
    const secret = path.join(where, 'secret.txt');
    fs.writeFileSync(secret, 'secret');
    fs.symlinkSync('../secret.txt', path.join(root, 'notes.txt'));
    expect(await refused(convert(root, '--copy'))).toContain(
      `${path.join(root, 'notes.txt')} is a link that leads out of ${root}, to ${fs.realpathSync(secret)}`,
    );
    fs.rmSync(path.join(root, 'notes.txt'));
    fs.symlinkSync('../Docs.grimspec', path.join(root, 'Folder'));
    fs.mkdirSync(path.join(beside, 'Own.scriv'));
    expect(await wrong(['project', 'convert', root, '--yes', '--grimspec', beside])).toContain(
      `${beside} holds a project of its own (Own.scriv)`,
    );
    fs.rmdirSync(path.join(beside, 'Own.scriv'));
    const left = `${grimspec}.a-run${STAGED}`;
    fs.mkdirSync(left);
    const rm = disk.rm.bind(disk);
    vi.spyOn(disk, 'rm').mockImplementation(async (at, options) => {
      if (at.includes('proposals')) {
        throw new Error('locked');
      }
      await rm(at, options);
    });
    const { stderr } = await convert(root, '--yes', '--grimspec', beside);
    expect(stderr).toContain(
      `${path.join(root, 'Folder')} is a link to ../Docs.grimspec, by a path that the move breaks. Make the link again after.`,
    );
    expect(stderr).toContain(`could not remove ${path.join(beside, 'proposals')}.`);
    expect(stderr).toContain(`${left} is from another convert`);
    expect(fs.existsSync(inside)).toBe(true);
  });

  it.each([new Error('The drive went.'), 'The drive went.'])(
    'says where the .scriv is, where it can not go back',
    async (thrown) => {
      const { root, inside } = start();
      const rename = disk.rename.bind(disk);
      vi.spyOn(disk, 'rename').mockImplementation(async (from, to) => {
        if (to === root) {
          throw new Error('It does not go back.');
        }
        await rename(from, to);
      });
      const rm = disk.rm.bind(disk);
      vi.spyOn(disk, 'rm').mockImplementation(async (at, options) => {
        if (at.endsWith(CONVERT_MARK)) {
          throw thrown;
        }
        await rm(at, options);
      });
      expect(await refused(convert(root, '--yes'))).toContain(
        `The drive went.\nThe command could not take back each change that it made. The .scriv is at ${inside} now.`,
      );
    },
  );

  it('writes over no .gitignore that it can not read', async () => {
    const { where, root, grimspec } = start();
    fs.mkdirSync(path.join(grimspec, 'views/Notes'), { recursive: true });
    fs.writeFileSync(path.join(grimspec, 'views/Notes/.gitignore'), '/tabs\n');
    const ignores = path.join(grimspec, '.gitignore');
    fs.writeFileSync(ignores, '/mine\n');
    fs.writeFileSync(
      path.join(grimspec, SCRIV_LIST),
      JSON.stringify({ scriv: [{ relative: '../Notes.scriv' }] }),
    );
    const before = filesIn(where);
    const readFile = disk.readFile.bind(disk);
    let reads = 0;
    vi.spyOn(disk, 'readFile').mockImplementation(async (...given: Parameters<typeof readFile>) => {
      reads += Number(given[0] === ignores);
      if (given[0] === ignores && reads === 2) {
        throw Object.assign(new Error('EACCES'), {
          code: 'EACCES',
          syscall: 'open',
          path: ignores,
        });
      }
      return await readFile(...given);
    });
    await refused(convert(root, '--yes', '--grimspec', grimspec), EXIT.denied);
    expect(filesIn(where)).toEqual(before);
  });

  it('takes its changes back on Ctrl+C', async () => {
    const { where, root } = start();
    const before = filesIn(where);
    const copyFile = disk.copyFile.bind(disk);
    vi.spyOn(disk, 'copyFile').mockImplementationOnce(async (...given) => {
      process.listeners('SIGINT').at(-1)!('SIGINT');
      await copyFile(...given);
    });
    expect(await refused(convert(root, '--copy'))).toContain('You stopped the command.');
    expect(filesIn(where)).toEqual(before);
  });
});

describe('project export', () => {
  it("refuses a place in the project's own .grimspec", async () => {
    const { root, grimspec } = start();
    await convert(root, '--yes');
    const to = path.join(grimspec, 'Shared.scriv');
    expect(await wrong(['project', 'export', grimspec, '-o', to])).toContain(
      `${to} is in ${grimspec}, and a .grimspec holds one project.`,
    );
    expect(fs.existsSync(to)).toBe(false);
  });

  it('writes the .scriv of a .grimspec alone, and says where', async () => {
    const { where, root, grimspec, inside } = start();
    await convert(root, '--yes');
    const before = filesIn(grimspec);
    const { stdout, exit } = await exportTo(grimspec, '-o', path.join(where, 'Shared'));
    const copy = path.join(where, 'Shared.scriv');
    expect(exit).toBe(EXIT.done);
    expect(stdout).toBe(`${copy}\n`);
    expect(filesIn(copy)).toEqual(filesIn(inside));
    expect(filesIn(grimspec)).toEqual(before);
  });

  it('writes nothing with --dry-run, and gives JSON', async () => {
    const { where, root } = start();
    const copy = path.join(where, 'Shared.scriv');
    const { stdout } = await exportTo(root, '-o', copy, '--dry-run', '--json');
    expect(JSON.parse(stdout)).toEqual({
      dryRun: true,
      written: [copy],
      removed: [],
      warnings: [],
    });
    expect(fs.existsSync(copy)).toBe(false);
  });

  it('refuses a place in the project, and one that is there', async () => {
    const { root } = start();
    expect(await wrong(['project', 'export', root, '-o', path.join(root, 'Copy')])).toContain(
      `Copy.scriv is in ${root}, the project that it copies.`,
    );
    const { root: taken } = start();
    expect(await wrong(['project', 'export', root, '-o', taken], EXIT.alreadyThere)).toContain(
      `${taken} is already there`,
    );
  });
});
