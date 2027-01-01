/**
 * The mail headers of a patch, before its first file: its subject, its date, and its changes that go
 * in only together.
 */
import { latin1Bytes } from 'scriv-tools';
import { TOGETHER_HEADER } from './patch-types.ts';
import type { Patch } from './patch-types.ts';

const ENCODED_WORD = /=\?([^?]+)\?([bq])\?([^?]*)\?=/gi;
const PATCH_TAG = /^\[[^\]]*PATCH[^\]]*\]\s*/i;

const utf8 = new TextDecoder('utf-8', { fatal: false });

/** Latin-1 text, a character a byte, read as the UTF-8 it holds: a path or a subject. */
export const asUtf8 = (bytes: string) => utf8.decode(latin1Bytes(bytes));

/** The text of a mail's encoded word, from base64 or quoted-printable. */
function decodedWord(_word: string, _charset: string, how: string, data: string) {
  if (how.toLowerCase() === 'b') {
    return atob(data);
  }
  return data
    .replaceAll('_', ' ')
    .replaceAll(/=([0-9a-f]{2})/gi, (_hex, code: string) =>
      String.fromCharCode(Number.parseInt(code, 16)),
    );
}

/** A `Subject:` as written in mail, its encoded words decoded and its `[PATCH]` left off. */
function subjectOf(written: string): string {
  // Space between two encoded words is no part of the text (RFC 2047).
  const joined = written.replaceAll(/\?=\s+=\?/g, '?==?');
  const decoded = joined.replaceAll(ENCODED_WORD, decodedWord);
  return asUtf8(decoded).replace(PATCH_TAG, '').trim();
}

/** A mail header of the patch, such as `Subject`, its folded lines joined. */
function readHeader(lines: string[], name: string): string | undefined {
  const at = lines.findIndex((line) => line.startsWith(`${name}: `));
  if (at < 0) {
    return undefined;
  }
  let written = lines[at]!.slice(name.length + 2);
  for (let next = at + 1; next < lines.length && /^[ \t]/.test(lines[next]!); next += 1) {
    written += lines[next];
  }
  return written;
}

/** The sets of names that the header of the changes that go in only together gives. */
const togetherOf = (written: string): string[][] =>
  written
    .split(',')
    .map((names) => names.split(' ').filter((name) => name !== ''))
    .filter((names) => names.length > 0);

/**
 * What the headers of a patch say, where it has them.
 *
 * @param lines - The patch's lines before its first file.
 */
export function patchHeaders(lines: string[]): Omit<Patch, 'files'> {
  const subject = readHeader(lines, 'Subject');
  const date = readHeader(lines, 'Date')?.trim();
  const together = readHeader(lines, TOGETHER_HEADER);
  return {
    ...(subject === undefined ? {} : { subject: subjectOf(subject) }),
    ...(date ? { date } : {}),
    ...(together === undefined ? {} : { together: togetherOf(together) }),
  };
}
