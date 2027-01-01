import { describe, expect, it } from 'vite-plus/test';
import { holdsLoaded, holdsName, isGrimSpecs, isInterpreter, wordsOf } from './file-names.ts';

describe('isInterpreter', () => {
  it('knows a program by its name, with a version or an ending', () => {
    const run = '/usr/bin/nodejs /bin/bash /opt/python3.12 /c/Ruby.EXE /usr/bin/Rscript /bin/make';
    expect(run.split(' ').every(isInterpreter)).toBe(true);
    expect(['/bin/pandoc', '/bin/cat', '/bin/shfmt'].some(isInterpreter)).toBe(false);
  });
});

describe('isGrimSpecs', () => {
  it.each([
    '.gitignore',
    'grimspec.compile.json',
    'grimspec.save-journal.unreadable-1.json',
    'proposals/fix.patch',
    'preview/p.md',
    'views/p/grimspec.layout.json',
    'post-output/a.txt',
    'uncompile/1/project/p.scriv/p.scrivx',
  ])('takes %s as a file that GrimSpec writes', (file) => {
    expect(isGrimSpecs(file)).toBe(true);
  });

  it.each([
    'package.json',
    'proposals/run.sh',
    'preview/__main__.py',
    'scripts/notes.md',
    'other/grimspec.compile.json',
  ])('takes %s as a file that counts', (file) => {
    expect(isGrimSpecs(file)).toBe(false);
  });
});

describe('holdsLoaded', () => {
  it('finds a name with no ending as a whole word, for a file that a program loads by it', () => {
    expect(holdsLoaded('-m t.build', 'build', '/t/build.py')).toBe(true);
    expect(holdsLoaded('-mbuild', 'build', '/t/build.py')).toBe(true);
    expect(holdsLoaded('prebuild rebuild build', 'build', '/t/build.py')).toBe(true);
    for (const text of ['builds', 'my-build', 'build_all', '']) {
      expect(holdsLoaded(text, 'build', '/t/build.py')).toBe(false);
    }
    expect(holdsLoaded('content', 'content', '/t/content.rtf')).toBe(false);
  });
});

describe('wordsOf', () => {
  it('gives the text, what it quotes, and each word, with no mark before a path', () => {
    expect(wordsOf(`. "a b" 'c d' -I/x @list`)).toEqual(
      expect.arrayContaining(['a b', 'c d', '/x', 'list']),
    );
    expect(wordsOf('cd x && .')).not.toContain('.');
    expect(wordsOf('.')).toEqual(['.']);
  });
});

describe('holdsName', () => {
  it("finds a file's name anywhere in a text, but not at the start of a longer one", () => {
    expect(holdsName("'/p'/scripts/run | cat", 'scripts/run')).toBe(true);
    expect(holdsName('scripts/run.old scripts/run', 'scripts/run')).toBe(true);
    expect(holdsName('scripts/run.old scripts/runs', 'scripts/run')).toBe(false);
  });
});
