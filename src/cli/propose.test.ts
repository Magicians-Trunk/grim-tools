import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { initRepo } from '@magicians/test-utils/disk-repos';
import { latin1Text } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { ran, refused, wrong } from '../../test/cli-streams.ts';
import { newFolder, outsideRepo, writeFiles, writeProject } from '../../test/disk-project.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';
import { patchedFiles, readPatch } from '../proposal/project-patch.ts';
import { FOUR_CHOICES } from './opened.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/**
 * A project in a `.grimspec` (in `docs`), the `.scriv` in it, and a copy of the project (in `copy`),
 * all in the folder `where`.
 */
function projectAndCopy(where: string) {
  const project = path.join(where, 'docs', 'Notes.grimspec');
  return {
    project,
    scriv: writeProject(path.join(project, 'Notes.scriv')),
    copy: writeProject(path.join(where, 'copy', 'Notes.scriv')),
  };
}

/** The page of the fixture project, by its path inside the project. */
const PAGE = 'Files/Data/INTRO/content.rtf';

/** Runs `grimspec propose`. */
const propose = (...rawArgs: string[]) => ran('grimspec', 'propose', ...rawArgs);

describe('propose', () => {
  it("writes the copy's edits as a patch from the repository's root, which makes the copy of the project", async () => {
    const repo = newFolder();
    await initRepo(repo);
    const { project, scriv, copy } = projectAndCopy(repo);
    fs.writeFileSync(
      path.join(copy, PAGE),
      fs.readFileSync(path.join(copy, PAGE), 'latin1').replace('world', 'moon'),
      'latin1',
    );
    fs.writeFileSync(path.join(copy, 'Files', 'new.txt'), 'new\n');
    fs.rmSync(path.join(copy, 'Files', 'styles.xml'));
    fs.writeFileSync(path.join(copy, 'Files', 'user.lock'), 'left out');

    const { stdout } = await propose(project, copy, '--name', 'reword-a', '--subject', 'Reword A');
    const written = path.join(project, 'proposals', 'reword-a.patch');
    expect(stdout).toBe(`${written}\n`);
    const patch = readPatch(fs.readFileSync(written));
    expect(patch.subject).toBe('Reword A');
    expect(patch.files.map(({ was, now }) => now ?? was)).toEqual([
      `docs/Notes.grimspec/Notes.scriv/${PAGE}`,
      'docs/Notes.grimspec/Notes.scriv/Files/new.txt',
      'docs/Notes.grimspec/Notes.scriv/Files/styles.xml',
    ]);
    expect(fs.existsSync(path.join(project, '.git'))).toBe(false);
    const made = patchedFiles(patch, 'Notes.scriv', (inside) => {
      const file = path.join(scriv, inside);
      return fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file)) : undefined;
    });
    expect(latin1Text(made.get(PAGE)!)).toBe(fs.readFileSync(path.join(copy, PAGE), 'latin1'));
    expect(made.get('Files/styles.xml')).toBeUndefined();
    expect(latin1Text(made.get('Files/new.txt')!)).toBe('new\n');
    expect(fs.readFileSync(path.join(scriv, PAGE), 'latin1')).toContain('world');
  });

  it("names the files from the .scriv's own folder outside a repository, and takes its name as its subject", async () => {
    const { project, copy } = projectAndCopy(outsideRepo());
    fs.writeFileSync(path.join(copy, PAGE), 'changed');
    await propose(project, copy, '--name', 'one');
    const patch = readPatch(fs.readFileSync(path.join(project, 'proposals', 'one.patch')));
    expect(patch.subject).toBe('one');
    expect(patch.files.map(({ now }) => now)).toEqual([`Notes.scriv/${PAGE}`]);
  });

  it('with --dry-run, prints the patch it would write, and writes nothing', async () => {
    const { project, copy } = projectAndCopy(outsideRepo());
    fs.writeFileSync(path.join(copy, PAGE), 'changed');
    const { stdout, stderr } = await propose(project, copy, '--name', 'one', '--dry-run');
    const target = path.join(project, 'proposals', 'one.patch');
    expect(stdout).toBe(`${target}\n`);
    expect(stderr).toBe('The command wrote nothing, because --dry-run was given.\n');
    expect(fs.existsSync(path.join(project, 'proposals'))).toBe(false);
  });

  it('with --json, prints the patch it wrote as JSON', async () => {
    const { project, copy } = projectAndCopy(outsideRepo());
    fs.writeFileSync(path.join(copy, PAGE), 'changed');
    const { stdout } = await propose(project, copy, '--name', 'one', '--json');
    const target = path.join(project, 'proposals', 'one.patch');
    expect(JSON.parse(stdout)).toEqual({
      dryRun: false,
      written: [target],
      removed: [],
      warnings: [],
    });
    expect(fs.existsSync(target)).toBe(true);
  });

  it('takes the .scriv in a .grimspec, and a copy in one', async () => {
    const where = outsideRepo();
    const { project, scriv } = projectAndCopy(where);
    const other = path.join(where, 'other', 'Notes.grimspec');
    fs.writeFileSync(path.join(writeProject(path.join(other, 'Notes.scriv')), PAGE), 'changed');
    const { stdout, exit } = await propose(scriv, other, '--name', 'one');
    expect(exit).toBe(EXIT.done);
    expect(stdout).toBe(`${path.join(project, 'proposals', 'one.patch')}\n`);
  });

  it('keeps the proposal of a .scriv in the .grimspec beside it, and writes nothing in the .scriv', async () => {
    const where = outsideRepo();
    const { copy } = projectAndCopy(where);
    fs.writeFileSync(path.join(copy, PAGE), 'changed');
    const bare = writeProject(path.join(where, 'Bare.scriv'));
    const beside = path.join(where, 'Bare.grimspec');
    const list = JSON.stringify({ scriv: [{ relative: '../Bare.scriv' }] });
    writeFiles([[path.join(beside, 'grimspec.scriv.json'), list]]);
    const before = fs.readdirSync(bare, { recursive: true });
    const { stdout } = await propose(bare, copy, '--name', 'one', '--grimspec', beside);
    expect(stdout).toBe(`${path.join(beside, 'proposals', 'one.patch')}\n`);
    expect(fs.readdirSync(bare, { recursive: true })).toEqual(before);
  });

  it.each([[false], [true]])(
    'says on stderr which documents the project changed since the copy, as JSON: %s',
    async (json) => {
      const { project, scriv, copy } = projectAndCopy(outsideRepo());
      const later = new Date(Date.now() + 60_000);
      const change = (dir: string, file: string) => {
        fs.writeFileSync(path.join(dir, file), 'changed');
        fs.utimesSync(path.join(dir, file), later, later);
      };
      change(copy, 'Files/new.txt');
      const edited = await propose(project, copy, '--name', 'one');
      expect(edited.stderr).toBe('');
      change(scriv, PAGE);
      change(scriv, 'Files/extra.txt');
      change(scriv, 'Files/user.lock');
      change(scriv, 'Settings/ui-common.xml');
      const line = [project, copy, '--name', 'two'];
      const { stdout, stderr, exit } = await propose(...line, ...(json ? ['--json'] : []));
      expect(exit).toBe(EXIT.done);
      const said = json ? JSON.parse(stdout).warnings.join('\n') : stderr;
      expect(said).toContain(
        'The project changed after the copy was made, in "Intro" [INTRO], Files/extra.txt. The proposal takes those changes back too.',
      );
    },
  );

  it('names each document whose title changed in the project since the copy', async () => {
    const { project, scriv, copy } = projectAndCopy(outsideRepo());
    const name = fs.readdirSync(scriv).find((file) => file.endsWith('.scrivx'))!;
    const file = path.join(scriv, name);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.replace('<Title>Intro</Title>', '<Title>Start</Title>'));
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(file, later, later);
    const { stderr } = await propose(project, copy, '--name', 'one');
    expect(stderr).toContain(`after the copy was made, in ${name}. The proposal takes`);
    expect(stderr).toContain('of these documents differs there from the copy: "Start" [INTRO].\n');
  });

  describe('refuses', () => {
    it.each(['copy', 'scriv'] as const)('a link in the %s, and names it', async (side) => {
      const made = projectAndCopy(outsideRepo());
      const page = path.join(made[side], PAGE);
      fs.rmSync(page);
      fs.symlinkSync(path.join(made.copy, 'Files', 'styles.xml'), page);
      const line = ['grimspec', 'propose', made.project, made.copy, '--name', 'one'];
      expect(await wrong(line)).toContain(`${page} is a link, or no plain file`);
      expect(fs.existsSync(path.join(made.project, 'proposals'))).toBe(false);
    });

    it('a .scriv with no .grimspec, with exit code 2, and names the four choices', async () => {
      const where = outsideRepo();
      const { copy } = projectAndCopy(where);
      fs.writeFileSync(path.join(copy, PAGE), 'changed');
      const bare = writeProject(path.join(where, 'Bare.scriv'));
      const before = fs.readdirSync(where, { recursive: true });
      const stderr = await wrong(['grimspec', 'propose', bare, copy, '--name', 'x']);
      expect(stderr).toContain(
        `${bare} is in no .grimspec, and a proposal needs one. Give --grimspec with the .grimspec beside the .scriv that tracks it. ${FOUR_CHOICES}`,
      );
      for (const choice of [
        'grim-tools project convert',
        'In a .grimspec Beside It',
        'In a .grimspec You Choose…',
        'For This Session Only',
      ]) {
        expect(FOUR_CHOICES).toContain(choice);
      }
      expect(fs.readdirSync(where, { recursive: true })).toEqual(before);
    });

    it('a name a file name would not keep, with exit code 2, before it opens the project', async () => {
      const missing = path.join(DISK_FOLDER, 'Missing.grimspec');
      expect(await wrong(['grimspec', 'propose', missing, missing, '--name', '../x'])).toBe(
        '--name is wrong: it takes only letters, digits, dots, dashes and underscores.\n\n' +
          '  --name  The name of the proposal: letters, digits, dots, dashes and underscores.\n\n' +
          'Run grim-tools grimspec propose --help to see its arguments and options.\n',
      );
    });

    it('more words than PROJECT and COPY, with exit code 2, before it opens the project', async () => {
      const missing = path.join(DISK_FOLDER, 'Missing.grimspec');
      const line = ['grimspec', 'propose', missing, missing, 'extra', '--name', 'x'];
      expect(await wrong(line)).toBe(
        'grim-tools grimspec propose takes only PROJECT and COPY, so it does not take extra. Leave out that word.\n\n' +
          '  PROJECT  The project: its .grimspec or .scriv folder, or the .scrivx file in the .scriv.\n' +
          '  COPY  The copy of the project that has the edits.\n\n' +
          'Run grim-tools grimspec propose --help to see its arguments and options.\n',
      );
    });

    it('another project', async () => {
      const { project, copy: other } = projectAndCopy(outsideRepo());
      const scrivx = path.join(
        other,
        fs.readdirSync(other).find((file) => file.endsWith('.scrivx'))!,
      );
      fs.writeFileSync(
        scrivx,
        fs.readFileSync(scrivx, 'utf8').replace(/Identifier="[^"]*"/, 'Identifier="OTHER"'),
      );
      expect(await wrong(['grimspec', 'propose', project, other, '--name', 'x'])).toContain(
        `${other} is a different project, not a copy of ${project}.`,
      );
    });

    it('a name already taken', async () => {
      const { project, copy } = projectAndCopy(outsideRepo());
      fs.writeFileSync(path.join(copy, PAGE), 'changed');
      await propose(project, copy, '--name', 'x');
      const taken = path.join(project, 'proposals', 'x.patch');
      expect(await refused(propose(project, copy, '--name', 'x'), EXIT.alreadyThere)).toContain(
        `There is already a proposal with the name x: ${taken}.`,
      );
    });

    it('a copy that changes nothing', async () => {
      const { project, copy } = projectAndCopy(outsideRepo());
      expect(await wrong(['grimspec', 'propose', project, copy, '--name', 'x'])).toContain(
        `${copy} has no changes to ${project}.`,
      );
      expect(fs.existsSync(path.join(project, 'proposals'))).toBe(false);
    });
  });
});
