import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashBlob } from 'isomorphic-git';
import { describe, expect, it, vi } from 'vite-plus/test';
import { latin1Bytes, latin1Text } from 'scriv-tools';
import { blobName, patchFile, writePatch } from './patch-write.ts';
import { PatchError } from './patch-types.ts';
import type { PatchFile, PatchTrouble } from './patch-types.ts';
import { applyPatchFile, inProject, patchedFiles, readPatch } from './project-patch.ts';

/**
 * A patch in the text `git format-patch` or `git diff` writes, made up as the fixtures are: a page
 * rewritten, a file added, one deleted and one moved. The live check `live/git-patches.live.ts`
 * reads what the real git writes.
 */
const gitWrote = (name: string) =>
  new Uint8Array(
    readFileSync(join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'patches', name)),
  );

const bytes = (text: string) => latin1Bytes(text);
const text = (made: Uint8Array | undefined) => (made === undefined ? undefined : latin1Text(made));

/** Pairs of a file's text before and after, every way its lines and its last newline can change. */
const PAIRS: [string | undefined, string | undefined][] = [
  ['one\ntwo\nthree\n', 'one\n2\nthree\n'],
  ['one\ntwo\n', 'one\ntwo'],
  ['one\ntwo', 'one\ntwo\n'],
  ['one\ntwo', 'one\nTWO'],
  ['one', 'one\n'],
  ['', 'one\n'],
  ['one\n', ''],
  [undefined, 'new\nfile\n'],
  ['gone\n', undefined],
  [undefined, ''],
  ['a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\nm\nn\n', 'A\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\nm\nN\n'],
  ['a\nb\nc\nd\ne\nf\ng\nh\n', 'a\nb\nc\nX\nd\ne\nf\nY\ng\nh\n'],
  ['{\\rtf1\\ansi caf\xe9\\par\r\n}', '{\\rtf1\\ansi caf\xe8\\par\r\n}'],
];

describe('a patch grim-tools writes', () => {
  it.each(PAIRS)('turns %j into %j when read and made again', (was, now) => {
    const written = writePatch({
      files: [
        patchFile(
          'Notes.scriv/x.rtf',
          was === undefined ? undefined : bytes(was),
          now === undefined ? undefined : bytes(now),
        ),
      ],
    });
    const [file] = readPatch(written).files;
    expect(text(applyPatchFile(file!, was === undefined ? undefined : bytes(was)))).toBe(now);
  });

  it('is empty for a file the same both ways, and leaves it out of a patch', () => {
    const same = patchFile('a.txt', bytes('one\n'), bytes('one\n'));
    expect(same.hunks).toEqual([]);
    expect(writePatch({ files: [same] })).toEqual(new Uint8Array());
  });

  it('writes its subject, with a path git must quote, and a rename', () => {
    const written = writePatch({
      subject: 'Fix the café page',
      files: [
        { ...patchFile('Notes.scriv/é "x".txt', bytes('a\n'), bytes('b\n')) },
        { was: 'old\tname', now: 'new\nname', hunks: [] },
      ],
    });
    const read = readPatch(written);
    expect(read.subject).toBe('Fix the café page');
    expect(read.files.map(({ was, now }) => [was, now])).toEqual([
      ['Notes.scriv/é "x".txt', 'Notes.scriv/é "x".txt'],
      ['old\tname', 'new\nname'],
    ]);
  });

  it('writes the date a patch it read has, before its subject, as git format-patch does', () => {
    const date = 'Thu, 19 Nov 2026 00:50:18 -0500';
    const written = writePatch({
      date,
      subject: 'Fix the page',
      files: [patchFile('a.txt', bytes('a\n'), bytes('b\n'))],
    });
    expect(latin1Text(written).split('\n').slice(0, 2)).toEqual([
      `Date: ${date}`,
      'Subject: Fix the page',
    ]);
    expect(readPatch(written)).toMatchObject({ date, subject: 'Fix the page' });
  });

  it('names each blob as git does', async () => {
    const held = bytes('caf\xe9\n');
    expect(blobName(held)).toBe((await hashBlob({ object: held })).oid);
  });
});

/** Each file the patch names, made from its bytes before the change, from `before`. */
function madeFrom(before: Readonly<Record<string, string>>, files: PatchFile[]) {
  return files.map((file) => {
    const was = file.was === undefined ? undefined : bytes(before[file.was]!);
    return [file.now ?? file.was, text(applyPatchFile(file, was))];
  });
}

describe('readPatch reads what git writes', () => {
  const before = {
    'Notes.scriv/page.rtf': 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n',
    'Notes.scriv/gone.txt': 'gone\n',
    'Notes.scriv/moved.txt': 'kept\nlines\nhere\nand\nmore\n',
  };

  it('from git format-patch, with its subject and signature', () => {
    const patch = readPatch(gitWrote('format-patch.patch'));
    expect(patch.subject).toBe('Rewrite the café pages, and move one across');
    expect(Object.fromEntries(patch.files.map(({ was, now }) => [now ?? was, was]))).toEqual({
      'Notes.scriv/gone.txt': 'Notes.scriv/gone.txt',
      'Notes.scriv/moved-to.txt': 'Notes.scriv/moved.txt',
      'Notes.scriv/new café.txt': undefined,
      'Notes.scriv/page.rtf': 'Notes.scriv/page.rtf',
    });
    expect(Object.fromEntries(madeFrom(before, patch.files))).toEqual({
      'Notes.scriv/gone.txt': undefined,
      'Notes.scriv/moved-to.txt': 'kept\nlines\nhere\nand\nmore\n',
      'Notes.scriv/new café.txt': 'new\n',
      'Notes.scriv/page.rtf': 'ONE\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nTEN\n',
    });
    const page = patch.files.find(({ now }) => now === 'Notes.scriv/page.rtf')!;
    expect(page.hunks).toHaveLength(2);
    expect(page.wasBlob).toMatch(/^[0-9a-f]{7,}$/);
  });

  it('from git diff, with git quoting the non-ASCII path', () => {
    const out = gitWrote('diff-quoted-path.patch');
    expect(latin1Text(out)).toContain('"b/Notes.scriv/new caf\\303\\251.txt"');
    expect(readPatch(out).files.map(({ now }) => now)).toContain('Notes.scriv/new café.txt');
  });

  it("without git's a/ and b/", () => {
    const out = gitWrote('diff-no-prefix.patch');
    expect(readPatch(out).files.map(({ was, now }) => [was, now])).toEqual([
      ['Notes.scriv/page.rtf', 'Notes.scriv/page.rtf'],
    ]);
  });

  it('as a mode change alone, with no hunks', () => {
    const read = readPatch(bytes('diff --git a/x.sh b/x.sh\nold mode 100644\nnew mode 100755\n'));
    expect(read.files).toEqual([{ was: 'x.sh', now: 'x.sh', hunks: [] }]);
  });

  it('as a mode change of a quoted path', () => {
    const read = readPatch(
      bytes('diff --git "a/x \\"y\\"" "b/x \\"y\\""\nold mode 100644\nnew mode 100755\n'),
    );
    expect(read.files.map(({ was }) => was)).toEqual(['x "y"']);
  });
});

describe('readPatch reads a patch made by hand', () => {
  it('with only --- and +++ lines, and counts left out', () => {
    const read = readPatch(
      bytes('notes first\n--- a/x.txt\n+++ b/x.txt\n@@ -1 +1 @@\n-one\n+two\n'),
    );
    expect(text(applyPatchFile(read.files[0]!, bytes('one\n')))).toBe('two\n');
  });

  it('with a blank line standing for a line both keep, as some editors leave it', () => {
    const read = readPatch(bytes('--- x.txt\n+++ x.txt\n@@ -1,3 +1,3 @@\n a\n\n-b\n+c\n'));
    expect(text(applyPatchFile(read.files[0]!, bytes('a\n\nb\n')))).toBe('a\n\nc\n');
  });

  it('with dates after the paths', () => {
    const read = readPatch(
      bytes('--- x.txt\t2026-11-18 10:00\n+++ x.txt\t2026-11-18 10:01\n@@ -1 +1 @@\n-a\n+b\n'),
    );
    expect(read.files[0]!.now).toBe('x.txt');
  });

  it.each([
    ['Subject: [PATCH 2/3] Fix\n the page\n\n', 'Fix the page'],
    ['Subject: =?UTF-8?q?Fix_the_caf=C3=A9?=\n\n', 'Fix the café'],
    ['Subject: =?utf-8?B?Q2Fmw6k=?=\n\n', 'Café'],
  ])('with the subject %j', (headers, subject) => {
    expect(readPatch(bytes(`${headers}--- x\n+++ x\n@@ -1 +1 @@\n-a\n+b\n`)).subject).toBe(subject);
  });

  it('with nothing in it', () => {
    expect(readPatch(bytes(''))).toEqual({ files: [] });
  });
});

describe('readPatch refuses', () => {
  it.each<[string, string, PatchTrouble?]>([
    [
      'diff --git a/p.png b/p.png\nindex 1..2 100644\nGIT binary patch\nliteral 3\n',
      'The patch changes p.png as binary, and grim-tools reads only a change to text.',
      { kind: 'binary', file: 'p.png' },
    ],
    [
      'diff --git a/p.png b/p.png\nBinary files a/p.png and b/p.png differ\n',
      'The patch changes p.png as binary, and grim-tools reads only a change to text.',
      { kind: 'binary', file: 'p.png' },
    ],
    ['--- x\n+++ x\n@@ -1,2 +1,2 @@\n a\n', 'A hunk at line 3 of the patch ends early.'],
    [
      '--- x\n+++ x\n@@ -1 +1 @@\n\\ No newline at end of file\n-a\n+b\n',
      'Line 4 of the patch follows no line.',
    ],
    ['--- x\n+++ x\n@@ -1 +1 @@\n*a\n', 'Line 4 of the patch is not part of its hunk.'],
    [
      '--- x\n+++ x\n@@ -1 +1,0 @@\n+a\n-b\n',
      'The hunk at line 3 of the patch has more lines than it says.',
    ],
    ['--- /dev/null\n+++ /dev/null\n', 'Line 1 of the patch names no file.'],
    [
      'diff --git a/x b/y\nBinary files a/x and b/y differ\n',
      'The patch changes a file as binary, and grim-tools reads only a change to text.',
      { kind: 'binary', file: '' },
    ],
    [
      'diff --git "a/x b/x\nBinary files differ\n',
      'The patch changes a file as binary, and grim-tools reads only a change to text.',
      { kind: 'binary', file: '' },
    ],
  ])('%j', (patch, reason, trouble) => {
    expect(() => readPatch(bytes(patch))).toThrow(new PatchError(reason, trouble));
  });
});

/** The first file of a patch. */
const file = (patch: string) => readPatch(bytes(patch)).files[0]!;

describe('applyPatchFile', () => {
  it('places a hunk where its lines are, when the file has moved them', () => {
    const made = applyPatchFile(
      file('--- x\n+++ x\n@@ -2,2 +2,2 @@\n b\n-c\n+C\n@@ -5 +5 @@\n-e\n+E\n'),
      bytes('new\nnew\na\nb\nc\nd\ne\n'),
    );
    expect(text(made)).toBe('new\nnew\na\nb\nC\nd\nE\n');
  });

  it('places a hunk where its lines are, when the file has lost lines before them', () => {
    const made = applyPatchFile(
      file('--- x\n+++ x\n@@ -4,2 +4,2 @@\n c\n-d\n+D'),
      bytes('c\nd\ne\nf\n'),
    );
    expect(text(made)).toBe('c\nD\ne\nf\n');
  });

  it('places a hunk with no old lines where it says', () => {
    expect(text(applyPatchFile(file('--- x\n+++ x\n@@ -1,0 +2 @@\n+b\n'), bytes('a\nc\n')))).toBe(
      'a\nb\nc\n',
    );
  });

  it.each<[string, string, string, PatchTrouble]>([
    [
      '--- x\n+++ x\n@@ -1 +1 @@\n-z\n+b\n',
      'a\n',
      "x has changed since the patch: its lines at 1 aren't as the patch expects.",
      { kind: 'changed', file: 'x' },
    ],
    [
      '--- x\n+++ x\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n',
      'a\n',
      "x has changed since the patch: its lines at 1 aren't as the patch expects.",
      { kind: 'changed', file: 'x' },
    ],
    [
      '--- x\n+++ x\n@@ -1 +1 @@\n-a\n+b\n',
      'a',
      "x has changed since the patch: its lines at 1 aren't as the patch expects.",
      { kind: 'changed', file: 'x' },
    ],
    [
      '--- x\n+++ x\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n',
      'a\nmore',
      "x has changed since the patch: its lines at 1 aren't as the patch expects.",
      { kind: 'changed', file: 'x' },
    ],
    [
      '--- /dev/null\n+++ x\n@@ -0,0 +1 @@\n+a\n',
      'a\n',
      'The patch adds x, which is already there.',
      { kind: 'there', file: 'x' },
    ],
  ])('refuses %j on %j', (patch, was, reason, trouble) => {
    expect(() => applyPatchFile(file(patch), bytes(was))).toThrow(new PatchError(reason, trouble));
  });

  it('refuses to change a file that is not there', () => {
    expect(() => applyPatchFile(file('--- x\n+++ x\n@@ -1 +1 @@\n-a\n+b\n'), undefined)).toThrow(
      new PatchError("The patch changes x, which isn't there.", { kind: 'missing', file: 'x' }),
    );
  });
});

describe('a patch of a project', () => {
  const patch = readPatch(
    bytes(
      [
        'diff --git a/docs/Notes.scriv/a.txt b/docs/Notes.scriv/a.txt',
        '--- a/docs/Notes.scriv/a.txt',
        '+++ b/docs/Notes.scriv/a.txt',
        '@@ -1 +1 @@',
        '-one',
        '+two',
        'diff --git a/docs/Notes.scriv/a.txt b/docs/Notes.scriv/a.txt',
        '--- a/docs/Notes.scriv/a.txt',
        '+++ b/docs/Notes.scriv/a.txt',
        '@@ -1 +1 @@',
        '-two',
        '+three',
        'diff --git a/docs/Notes.scriv/old.txt b/docs/Notes.scriv/new.txt',
        'rename from docs/Notes.scriv/old.txt',
        'rename to docs/Notes.scriv/new.txt',
        'diff --git a/docs/Notes.scriv/gone.txt b/docs/Notes.scriv/gone.txt',
        'deleted file mode 100644',
        '--- a/docs/Notes.scriv/gone.txt',
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-gone',
        '--- /dev/null',
        '+++ b/docs/Notes.scriv/born.txt',
        '@@ -0,0 +1 @@',
        '+born',
        '',
      ].join('\n'),
    ),
  );
  const files: Record<string, string> = {
    'a.txt': 'one\n',
    'old.txt': 'moved\n',
    'gone.txt': 'gone\n',
  };
  const read = (path: string) => (path in files ? bytes(files[path]!) : undefined);

  it('makes each file, a file the patch changes twice from its first change', () => {
    const made = patchedFiles(patch, 'Notes.scriv', read);
    expect(Object.fromEntries([...made].map(([path, held]) => [path, text(held)]))).toEqual({
      'a.txt': 'three\n',
      'old.txt': undefined,
      'new.txt': 'moved\n',
      'gone.txt': undefined,
      'born.txt': 'born\n',
    });
  });

  it.each([
    '--- a/Notes.scriv/../x\n+++ b/Notes.scriv/../x',
    String.raw`--- "a/Notes.scriv/\056\056/x"
+++ "b/Notes.scriv/\056\056/x"`,
  ])('refuses a path that leaves the project, as %j', (named) => {
    const leaves = readPatch(bytes(`${named}\n@@ -1 +1 @@\n-one\n+two\n`));
    const asked = vi.fn<typeof read>();
    expect(() => patchedFiles(leaves, 'Notes.scriv', asked)).toThrow(
      'The patch changes Notes.scriv/../x, which is outside Notes.scriv.',
    );
    expect(asked).not.toHaveBeenCalled();
  });

  it('refuses a file outside the project', () => {
    expect(() => patchedFiles(patch, 'Other.scriv', read)).toThrow(
      new PatchError('The patch changes docs/Notes.scriv/a.txt, which is outside Other.scriv.', {
        kind: 'outside',
        file: 'docs/Notes.scriv/a.txt',
      }),
    );
  });

  it.each([
    ['Notes.scriv/Files/x.rtf', 'Files/x.rtf'],
    ['docs/Notes.scriv/Notes.scriv/x', 'x'],
    ['docs/Notes.scriv', undefined],
    ['docs/Other.scriv/x', undefined],
    ['Notes.scriv/Files/Data/a/a..b…c 100%.png', 'Files/Data/a/a..b…c 100%.png'],
    ['Notes.scriv/../x', undefined],
    ['Notes.scriv/Files/../../x', undefined],
    ['../Notes.scriv/x', undefined],
    ['Notes.scriv/./x', undefined],
    ['/etc/Notes.scriv/x', undefined],
    ['Notes.scriv//etc/x', undefined],
    ['C:/work/Notes.scriv/x', undefined],
    ['Notes.scriv/C:/x', undefined],
    ['Notes.scriv/..\\x', undefined],
    ['Notes.scriv/\\etc\\x', undefined],
    ['Notes.scriv/.. /x', undefined],
    ['Notes.scriv/%2e%2E/x', undefined],
    ['Notes.scriv/%2e%2e%2fx', undefined],
    ['Notes.scriv/..%5Cx', undefined],
    ['Notes.scriv/%252e%252e/x', undefined],
    ['Notes.scriv/\uFF0E\uFF0E/x', undefined],
    ['Notes.scriv/\u2025/x', undefined],
    ['Notes.scriv/..\uFF0Fx', undefined],
    ['Notes.scriv/.\u200B./x', undefined],
  ])('finds %j in the project as %j', (path, inside) => {
    expect(inProject(path, 'Notes.scriv')).toBe(inside);
  });
});
