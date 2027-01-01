/**
 * The real git takes the patches grim-tools writes, and grim-tools reads the patches the real git
 * writes. The tests read made-up patch text in git's form (`test/fixtures/patches/`), so only this
 * check shows that git itself agrees.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checkFolder, ENDS_IN_TIME } from '@magicians/config/vitest/live-check';
import { latin1Bytes, latin1Text } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { blobName, patchFile, writePatch } from '../src/proposal/patch-write.ts';
import { readPatch } from '../src/proposal/project-patch.ts';

/** What the real git writes to stdout in a folder, as a test identity. It throws where git fails. */
function git(folder: string, ...args: string[]): string {
  const ran = spawnSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
    { ...ENDS_IN_TIME, cwd: folder, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } },
  );
  if (ran.status !== 0) {
    throw new Error(`Command failed: git ${args.join(' ')}\n${ran.stderr}`);
  }
  return ran.stdout.trim();
}

/** A new repository of the real git, which goes after the check. */
function newRepo(): string {
  const repo = checkFolder('patch-live-');
  git(repo, 'init', '-q', '--template=');
  return repo;
}

/** Writes text to a file, and makes its folders. Latin-1 text holds a file's bytes, a byte a character. */
function write(where: string, file: string, text: string, form: 'utf8' | 'latin1' = 'utf8') {
  mkdirSync(dirname(join(where, file)), { recursive: true });
  writeFileSync(join(where, file), text, form);
}

const bytes = (text: string | undefined) => (text === undefined ? undefined : latin1Bytes(text));

/** Pairs of a file's text before and after, every way its lines and its last newline can change. */
const PAIRS: [string | undefined, string | undefined][] = [
  ['one\ntwo\nthree\n', 'one\n2\nthree\n'],
  ['one\ntwo\n', 'one\ntwo'],
  ['one\ntwo', 'one\ntwo\n'],
  ['one', 'one\n'],
  ['', 'one\n'],
  ['one\n', ''],
  [undefined, 'new\nfile\n'],
  ['gone\n', undefined],
  [undefined, ''],
  ['a\nb\nc\nd\ne\nf\ng\nh\n', 'a\nb\nc\nX\nd\ne\nf\nY\ng\nh\n'],
  ['{\\rtf1\\ansi caf\xe9\\par\r\n}', '{\\rtf1\\ansi caf\xe8\\par\r\n}'],
];

describe('the real git and the patches of grim-tools', () => {
  it.each(PAIRS)('git apply turns %j into %j', (was, now) => {
    const folder = newRepo();
    const path = 'Notes.scriv/Files/Data/A/content.rtf';
    if (was !== undefined) {
      write(folder, path, was, 'latin1');
    }
    const patch = writePatch({ files: [patchFile(path, bytes(was), bytes(now))] });
    write(folder, 'p.patch', latin1Text(patch), 'latin1');
    if (latin1Text(patch) !== '') {
      git(folder, 'apply', 'p.patch');
    }
    const after = join(folder, path);
    expect(existsSync(after) ? readFileSync(after, 'latin1') : undefined).toBe(now);
  });

  it('names a blob as git hash-object does', () => {
    const folder = newRepo();
    write(folder, 'a.txt', 'caf\xe9\n');
    expect(blobName(readFileSync(join(folder, 'a.txt')))).toBe(git(folder, 'hash-object', 'a.txt'));
  });

  it('reads what git format-patch writes, with a rename, a new file and a deleted one', () => {
    const folder = newRepo();
    write(folder, 'Notes.scriv/page.rtf', 'one\ntwo\nthree\n');
    write(folder, 'Notes.scriv/gone.txt', 'gone\n');
    write(folder, 'Notes.scriv/moved.txt', 'kept\nlines\nhere\nand\nmore\n');
    git(folder, 'add', '.');
    git(folder, 'commit', '-q', '-m', 'one');
    write(folder, 'Notes.scriv/page.rtf', 'ONE\ntwo\nthree\n');
    write(folder, 'Notes.scriv/new café.txt', 'new\n');
    rmSync(join(folder, 'Notes.scriv/gone.txt'));
    renameSync(join(folder, 'Notes.scriv/moved.txt'), join(folder, 'Notes.scriv/moved-to.txt'));
    git(folder, 'add', '-A');
    git(folder, 'commit', '-q', '-m', 'Rewrite the café pages');
    const patch = readPatch(
      new TextEncoder().encode(`${git(folder, 'format-patch', '-1', '--stdout', '-M')}\n`),
    );
    expect(patch.subject).toBe('Rewrite the café pages');
    expect(Object.fromEntries(patch.files.map(({ was, now }) => [now ?? was, was]))).toEqual({
      'Notes.scriv/gone.txt': 'Notes.scriv/gone.txt',
      'Notes.scriv/moved-to.txt': 'Notes.scriv/moved.txt',
      'Notes.scriv/new café.txt': undefined,
      'Notes.scriv/page.rtf': 'Notes.scriv/page.rtf',
    });
  });
});
