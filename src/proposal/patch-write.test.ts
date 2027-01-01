import { describe, expect, it } from 'vite-plus/test';
import { latin1Bytes, latin1Text } from 'scriv-tools';
import { patchFile, writePatch } from './patch-write.ts';
import { readPatch } from './project-patch.ts';

/** A patch's text, from the line after its file header. */
const hunksOf = (was: string, now: string) =>
  latin1Text(
    writePatch({ files: [patchFile('x.txt', latin1Bytes(was), latin1Bytes(now))] }),
  ).replace(/^[^@]*/, '');

/** A file of `count` numbered lines, as a long .scrivx holds. */
const numbered = (count: number) => Array.from({ length: count }, (_, at) => `<line ${at}/>`);

describe('a file patch grim-tools writes', () => {
  it('holds only the lines that change in a long file, with three lines around each', () => {
    const was = numbered(4900);
    const now = was.with(1000, '<changed/>').with(3000, '<changed too/>');
    const file = patchFile(
      'Notes.scriv/Notes.scrivx',
      latin1Bytes(`${was.join('\n')}\n`),
      latin1Bytes(`${now.join('\n')}\n`),
    );
    expect(file.hunks.map(({ oldStart, lines }) => [oldStart, lines.length])).toEqual([
      [998, 8],
      [2998, 8],
    ]);
  });

  it('removes and adds only the lines that change, when they change throughout a long file', () => {
    const was = numbered(4900);
    const now = was.map((line, at) => (at % 2 === 0 ? '<changed/>' : line));
    const file = patchFile(
      'Notes.scriv/Notes.scrivx',
      latin1Bytes(`${was.join('\n')}\n`),
      latin1Bytes(`${now.join('\n')}\n`),
    );
    const changed = file.hunks.flatMap(({ lines }) => lines).filter(({ kind }) => kind !== 'same');
    expect(changed).toHaveLength(2 * 2450);
  });

  // git apply joins a line it adds to a kept line with no newline, as docs.checksum's lines were.
  it('changes a last line with no newline, as git diff does, when a line goes after it', () => {
    expect(hunksOf('one\ntwo', 'one\ntwo\nthree')).toBe(
      '@@ -1,2 +1,3 @@\n one\n-two\n\\ No newline at end of file\n+two\n+three\n\\ No newline at end of file\n',
    );
  });

  it('changes the line that becomes the last with no newline, as git diff does', () => {
    expect(hunksOf('one\ntwo\nthree', 'one\ntwo')).toBe(
      '@@ -1,3 +1,2 @@\n one\n-two\n-three\n\\ No newline at end of file\n+two\n\\ No newline at end of file\n',
    );
  });
});

describe('the changes of a patch that go in only together', () => {
  const file = patchFile('a.txt', latin1Bytes('One\n'), latin1Bytes('Two\n'));

  it('are read again as written, with no line for none', () => {
    const together = [
      ['one-0', 'two-0'],
      ['three-1', 'four-0', 'five-0'],
    ];
    const bytes = writePatch({ subject: 'Moves', together, files: [file] });
    expect(latin1Text(bytes)).toContain('X-Changes-Together: one-0 two-0, three-1 four-0 five-0\n');
    expect(readPatch(bytes)).toMatchObject({ subject: 'Moves', together });
    expect(latin1Text(writePatch({ together: [], files: [file] }))).toMatch(/^diff --git/);
    expect(readPatch(writePatch({ files: [file] })).together).toBeUndefined();
  });
});
