/**
 * The write of a git patch of a project's files, as `git diff` writes one, so `git apply` and
 * grim-tools read it. Every byte goes through as it is, a character a byte.
 */
import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { latin1Bytes, matches, textBytes } from 'scriv-tools';
import { TOGETHER_HEADER } from './patch-types.ts';
import type { Patch, PatchFile, PatchHunk, PatchLine } from './patch-types.ts';
import { asBytes, linesOf, NO_NEWLINE, OCTAL_DIGITS } from './project-patch.ts';
import type { Lines } from './project-patch.ts';

/** The lines either side of a change that a written patch keeps, as git does. */
const CONTEXT = 3;

/** The first and the last ASCII character that git writes in a path as it is. */
const FIRST_PRINTABLE = ' ';
const LAST_PRINTABLE = '~';

/** The radix of octal digits. */
const OCTAL_RADIX = 8;

/** The hex digits of a blob's SHA-1, which an `index` line gives as all zeros for no file. */
const BLOB_ID_LENGTH = 40;

/**
 * The name git gives a file's bytes as a blob.
 *
 * @param bytes - The file's bytes.
 * @returns Its SHA-1 blob name, as an `index` line holds it.
 */
export function blobName(bytes: Uint8Array): string {
  const header = textBytes(`blob ${bytes.length}\0`);
  const whole = new Uint8Array(header.length + bytes.length);
  whole.set(header);
  whole.set(bytes, header.length);
  return bytesToHex(sha1(whole));
}

/** Whether a file's lines up to `end` end with a newline. Only a file's last line can lack one. */
const endsLine = (file: Lines, end: number) => end < file.lines.length || file.ended;

/** Each line of two files, in order, as kept, removed or added, with its place on each side. */
function sideBySide(was: Lines, now: Lines) {
  const runs = matches(was.lines, now.lines);
  // Two lines match only when both end alike.
  const last = runs.at(-1);
  if (last && endsLine(was, last.a + last.length) !== endsLine(now, last.b + last.length)) {
    last.length -= 1;
    if (last.length === 0) {
      runs.pop();
    }
  }
  const lines: (PatchLine & { a: number; b: number })[] = [];
  let [a, b] = [0, 0];
  for (const run of [...runs, { a: was.lines.length, b: now.lines.length, length: 0 }]) {
    for (; a < run.a; a += 1) {
      lines.push({ kind: 'removed', text: was.lines[a]!, a, b });
    }
    for (; b < run.b; b += 1) {
      lines.push({ kind: 'added', text: now.lines[b]!, a, b });
    }
    for (let at = 0; at < run.length; at += 1, a += 1, b += 1) {
      lines.push({ kind: 'same', text: was.lines[a]!, a, b });
    }
  }
  return lines;
}

/** The hunks that turn one file's lines into another's, each with up to `CONTEXT` lines around. */
function hunksBetween(was: Lines, now: Lines): PatchHunk[] {
  const lines = sideBySide(was, now);
  const stretches: [number, number][] = [];
  for (const [at, { kind }] of lines.entries()) {
    if (kind === 'same') {
      continue;
    }
    const [from, to] = [Math.max(0, at - CONTEXT), Math.min(lines.length, at + CONTEXT + 1)];
    const open = stretches.at(-1);
    if (open && from <= open[1]) {
      open[1] = to;
    } else {
      stretches.push([from, to]);
    }
  }
  return stretches.map(([from, to]) => {
    const held = lines.slice(from, to);
    const olds = held.filter(({ kind }) => kind !== 'added');
    const news = held.filter(({ kind }) => kind !== 'removed');
    return {
      oldStart: olds.length === 0 ? held[0]!.a : held[0]!.a + 1,
      newStart: news.length === 0 ? held[0]!.b : held[0]!.b + 1,
      lines: held.map(({ kind, text }) => ({ kind, text })),
      oldUnended: !was.ended && olds.at(-1)?.a === was.lines.length - 1,
      newUnended: !now.ended && news.at(-1)?.b === now.lines.length - 1,
    };
  });
}

/**
 * What a patch does to one file, to turn its bytes before into its bytes after.
 *
 * @param path - The file's path, from the repository's root.
 * @param was - Its bytes before, or nothing for a new file.
 * @param now - Its bytes after, or nothing for a file deleted.
 * @returns The file's part of a patch, with both blobs named. No hunks where the two are the same.
 */
export function patchFile(
  path: string,
  was: Uint8Array | undefined,
  now: Uint8Array | undefined,
): PatchFile {
  return {
    ...(was === undefined ? {} : { was: path, wasBlob: blobName(was) }),
    ...(now === undefined ? {} : { now: path, nowBlob: blobName(now) }),
    hunks: hunksBetween(linesOf(was), linesOf(now)),
  };
}

/** How git writes a character of a path it quotes, or nothing where git writes it as it is. */
function escapeOf(char: string): string | undefined {
  const code = char.charCodeAt(0);
  if (char === '"' || char === '\\') {
    return `\\${char}`;
  }
  if (char === '\n') {
    return '\\n';
  }
  if (char === '\t') {
    return '\\t';
  }
  if (char < FIRST_PRINTABLE || char > LAST_PRINTABLE) {
    return `\\${code.toString(OCTAL_RADIX).padStart(OCTAL_DIGITS, '0')}`;
  }
  return undefined;
}

/** A path as git writes one on a header line: quoted, as C quotes it, where it must be. */
function quotedPath(path: string): string {
  const chars = Array.from(asBytes(path));
  const escapes = chars.map(escapeOf);
  if (escapes.every((escape) => escape === undefined)) {
    return chars.join('');
  }
  return `"${chars.map((char, at) => escapes[at] ?? char).join('')}"`;
}

const sided = (prefix: 'a/' | 'b/', path: string | undefined) =>
  path === undefined ? '/dev/null' : quotedPath(`${prefix}${path}`);

const range = (start: number, count: number) => (count === 1 ? `${start}` : `${start},${count}`);

function hunkText(hunk: PatchHunk): string[] {
  const olds = hunk.lines.filter(({ kind }) => kind !== 'added').length;
  const news = hunk.lines.filter(({ kind }) => kind !== 'removed').length;
  const out = [`@@ -${range(hunk.oldStart, olds)} +${range(hunk.newStart, news)} @@`];
  const lastOld = hunk.lines.findLastIndex(({ kind }) => kind !== 'added');
  const lastNew = hunk.lines.findLastIndex(({ kind }) => kind !== 'removed');
  for (const [at, { kind, text }] of hunk.lines.entries()) {
    out.push(`${{ same: ' ', removed: '-', added: '+' }[kind]}${text}`);
    if ((at === lastOld && hunk.oldUnended) || (at === lastNew && hunk.newUnended)) {
      out.push(NO_NEWLINE);
    }
  }
  return out;
}

/**
 * A patch as git writes one, with `Date:` and `Subject:` headers where it has them, and one for its
 * changes that go in only together, so `git apply` and grim-tools read it. It
 * leaves out files whose two sides are the same.
 *
 * @param patch - The patch.
 * @returns Its bytes.
 */
export function writePatch(patch: Patch): Uint8Array {
  const headers = [
    ...(patch.date === undefined ? [] : [`Date: ${patch.date}`]),
    ...(patch.subject === undefined ? [] : [`Subject: ${asBytes(patch.subject)}`]),
    ...(patch.together === undefined || patch.together.length === 0
      ? []
      : [`${TOGETHER_HEADER}: ${patch.together.map((names) => names.join(' ')).join(', ')}`]),
  ];
  const out: string[] = headers.length === 0 ? [] : [...headers, ''];
  for (const file of patch.files) {
    if (file.hunks.length === 0 && file.was === file.now) {
      continue;
    }
    const named = (file.was ?? file.now)!;
    out.push(`diff --git ${sided('a/', named)} ${sided('b/', file.now ?? named)}`);
    if (file.was === undefined) {
      out.push('new file mode 100644');
    }
    if (file.now === undefined) {
      out.push('deleted file mode 100644');
    }
    if (file.was !== undefined && file.now !== undefined && file.was !== file.now) {
      out.push(`rename from ${quotedPath(file.was)}`, `rename to ${quotedPath(file.now)}`);
    }
    if (file.wasBlob !== undefined || file.nowBlob !== undefined) {
      const none = '0'.repeat(BLOB_ID_LENGTH);
      const mode = file.was !== undefined && file.now !== undefined ? ' 100644' : '';
      out.push(`index ${file.wasBlob ?? none}..${file.nowBlob ?? none}${mode}`);
    }
    if (file.hunks.length === 0) {
      continue;
    }
    out.push(`--- ${sided('a/', file.was)}`, `+++ ${sided('b/', file.now)}`);
    for (const hunk of file.hunks) {
      out.push(...hunkText(hunk));
    }
  }
  return latin1Bytes(out.length === 0 ? '' : `${out.join('\n')}\n`);
}
