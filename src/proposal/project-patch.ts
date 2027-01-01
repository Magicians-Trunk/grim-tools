/**
 * A git patch of a project's files, as git defines it: a unified diff of each file, line by line,
 * with the headers `git diff` and `git format-patch` write. Git's format is text by definition, so
 * this edge works with lines. Every byte goes through as it is: the library reads the patch and
 * the files as Latin-1, a character a byte, so RTF, XML and any other file keep their bytes.
 */
import { latin1Bytes, latin1Text, textBytes } from 'scriv-tools';
import { asUtf8, patchHeaders } from './patch-headers.ts';
import { PatchError } from './patch-types.ts';
import type { Patch, PatchFile, PatchHunk } from './patch-types.ts';

export const NO_NEWLINE = '\\ No newline at end of file';
const HUNK_HEAD = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const INDEX_LINE = /^index ([0-9a-f]+)\.\.([0-9a-f]+)/;
const OCTAL = /^[0-7]{3}/;

/** The octal digits of one escaped byte in a quoted path, as in `\303`. */
export const OCTAL_DIGITS = 3;

/** What starts the line of a file's path before the change. */
const OLD_PATH_LINE = '--- ';

/** What starts the line of a file's path after the change. */
const NEW_PATH_LINE = '+++ ';

const ESCAPES: Record<string, string> = {
  a: '\x07',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
};

/** UTF-8 text as Latin-1, a character a byte, as a patch holds it. */
export const asBytes = (text: string) => latin1Text(textBytes(text));

/** A path as git quotes one with what C quotes in a string, or as it is when not quoted. */
function unquoted(path: string): string {
  if (!path.startsWith('"') || !path.endsWith('"') || path.length < 2) {
    return path;
  }
  let out = '';
  const inner = path.slice(1, -1);
  for (let at = 0; at < inner.length; at += 1) {
    const char = inner[at]!;
    if (char !== '\\') {
      out += char;
      continue;
    }
    const octal = OCTAL.exec(inner.slice(at + 1));
    if (octal) {
      out += String.fromCharCode(Number.parseInt(octal[0], 8));
      at += OCTAL_DIGITS;
      continue;
    }
    const next = inner.charAt(at + 1);
    out += ESCAPES[next] ?? next;
    at += 1;
  }
  return out;
}

/** A path on a `---` or `+++` line: missing for `/dev/null`, and without git's `a/` or `b/`. */
function sidePath(written: string, prefix: 'a/' | 'b/'): string | undefined {
  const [named = ''] = written.split('\t');
  const path = unquoted(named.trimEnd());
  if (path === '/dev/null') {
    return undefined;
  }
  return asUtf8(path.startsWith(prefix) ? path.slice(prefix.length) : path);
}

/** Reads one hunk's lines from `at`, the line after its `@@` header. */
function readHunk(lines: string[], at: number, head: RegExpExecArray) {
  const [, oldStart, oldCount = '1', newStart, newCount = '1'] = head;
  const hunk: PatchHunk = {
    oldStart: Number(oldStart),
    newStart: Number(newStart),
    lines: [],
    oldUnended: false,
    newUnended: false,
  };
  let olds = Number(oldCount);
  let news = Number(newCount);
  let next = at;
  while (olds > 0 || news > 0 || lines[next] === NO_NEWLINE) {
    const line = lines[next];
    if (line === undefined) {
      throw new PatchError(`A hunk at line ${at} of the patch ends early.`);
    }
    next += 1;
    if (line === NO_NEWLINE) {
      const last = hunk.lines.at(-1);
      if (!last) {
        throw new PatchError(`Line ${next} of the patch follows no line.`);
      }
      if (last.kind !== 'added') {
        hunk.oldUnended = true;
      }
      if (last.kind !== 'removed') {
        hunk.newUnended = true;
      }
      continue;
    }
    const sign = line[0] ?? ' ';
    const text = line.slice(1);
    if (sign === ' ' || line === '') {
      hunk.lines.push({ kind: 'same', text });
      olds -= 1;
      news -= 1;
    } else if (sign === '-') {
      hunk.lines.push({ kind: 'removed', text });
      olds -= 1;
    } else if (sign === '+') {
      hunk.lines.push({ kind: 'added', text });
      news -= 1;
    } else {
      throw new PatchError(`Line ${next} of the patch is not part of its hunk.`);
    }
    if (olds < 0 || news < 0) {
      throw new PatchError(`The hunk at line ${at} of the patch has more lines than it says.`);
    }
  }
  return { hunk, next };
}

/** Whether a line starts what a patch says of another file. */
const startsFile = (lines: string[], at: number) =>
  lines[at]!.startsWith('diff --git ') ||
  (lines[at]!.startsWith(OLD_PATH_LINE) && lines[at + 1]?.startsWith(NEW_PATH_LINE) === true);

/** The paths `diff --git a/<path> b/<path>` names, when they are one path, as for a mode change. */
function gitLinePaths(line: string): string | undefined {
  const rest = line.slice('diff --git '.length);
  if (rest.startsWith('"')) {
    const end = rest.indexOf('" ', 1);
    return end < 0 ? undefined : sidePath(rest.slice(0, end + 1), 'a/');
  }
  const half = (rest.length - 1) / 2;
  const [was, now] = [rest.slice(0, half), rest.slice(half + 1)];
  return was.slice(2) === now.slice(2) ? sidePath(was, 'a/') : undefined;
}

/** Reads one file's part of the patch, from the line that starts it. */
function readFile(lines: string[], start: number) {
  const file: PatchFile = { hunks: [] };
  let was: string | undefined;
  let now: string | undefined;
  let created = false;
  let deleted = false;
  let at = start;
  if (lines[at]!.startsWith('diff --git ')) {
    was = now = gitLinePaths(lines[at]!);
    at += 1;
  }
  for (; at < lines.length && !lines[at]!.startsWith('@@ '); at += 1) {
    const line = lines[at]!;
    if (at > start && startsFile(lines, at) && !line.startsWith(OLD_PATH_LINE)) {
      break;
    }
    if (line.startsWith('GIT binary patch') || line.startsWith('Binary files ')) {
      throw new PatchError(
        `The patch changes ${now ?? 'a file'} as binary, and grim-tools reads only a change to text.`,
        { kind: 'binary', file: now ?? '' },
      );
    }
    const index = INDEX_LINE.exec(line);
    if (index) {
      [, file.wasBlob, file.nowBlob] = index;
    }
    if (line.startsWith('new file mode')) {
      created = true;
    }
    if (line.startsWith('deleted file mode')) {
      deleted = true;
    }
    if (line.startsWith('rename from ') || line.startsWith('copy from ')) {
      was = asUtf8(unquoted(line.replace(/^\w+ from /, '')));
    }
    if (line.startsWith('rename to ') || line.startsWith('copy to ')) {
      now = asUtf8(unquoted(line.replace(/^\w+ to /, '')));
    }
    if (line.startsWith(OLD_PATH_LINE)) {
      was = sidePath(line.slice(OLD_PATH_LINE.length), 'a/');
    }
    if (line.startsWith(NEW_PATH_LINE)) {
      now = sidePath(line.slice(NEW_PATH_LINE.length), 'b/');
      at += 1;
      break;
    }
  }
  while (at < lines.length) {
    const head = HUNK_HEAD.exec(lines[at]!);
    if (!head) {
      break;
    }
    const read = readHunk(lines, at + 1, head);
    file.hunks.push(read.hunk);
    at = read.next;
  }
  if (was !== undefined && !created) {
    file.was = was;
  }
  if (now !== undefined && !deleted) {
    file.now = now;
  }
  if (file.was === undefined && file.now === undefined) {
    throw new PatchError(`Line ${start + 1} of the patch names no file.`);
  }
  return { file, next: at };
}

/**
 * Reads a git patch, as `git diff`, `git format-patch` or grim-tools writes one, or one made by
 * hand. It passes over what comes before the first file, such as mail headers, and after the
 * last, such as a signature, as `git apply` does.
 *
 * @param bytes - The patch's bytes.
 * @returns Its subject, its date and its changes that go in only together, where it has them, and what it does to each file.
 * @throws {@link PatchError} Where it changes a file as binary, or a hunk isn't as git writes one.
 */
export function readPatch(bytes: Uint8Array): Patch {
  const lines = latin1Text(bytes).split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  const files: PatchFile[] = [];
  let first: number | undefined;
  for (let at = 0; at < lines.length;) {
    if (!startsFile(lines, at)) {
      at += 1;
      continue;
    }
    first ??= at;
    const read = readFile(lines, at);
    files.push(read.file);
    at = Math.max(read.next, at + 1);
  }
  return { ...patchHeaders(lines.slice(0, first ?? lines.length)), files };
}

/** A file's lines, and whether its last line ends with a newline. */
export interface Lines {
  lines: string[];
  ended: boolean;
}

export function linesOf(bytes: Uint8Array | undefined): Lines {
  if (bytes === undefined || bytes.length === 0) {
    return { lines: [], ended: true };
  }
  const lines = latin1Text(bytes).split('\n');
  const ended = lines.at(-1) === '';
  if (ended) {
    lines.pop();
  }
  return { lines, ended };
}

function bytesOf({ lines, ended }: Lines): Uint8Array {
  const text = lines.join('\n');
  return latin1Bytes(lines.length > 0 && ended ? `${text}\n` : text);
}

/** Where a run of lines stands in a file at or after `from`, the nearest to `near` first. */
function findLines(lines: string[], run: string[], from: number, near: number): number | undefined {
  const fits = (at: number) => run.every((line, offset) => lines[at + offset] === line);
  const last = lines.length - run.length;
  const start = Math.min(Math.max(near, from), Math.max(last, from));
  for (let away = 0; start - away >= from || start + away <= last; away += 1) {
    if (start + away <= last && fits(start + away)) {
      return start + away;
    }
    if (away > 0 && start - away >= from && fits(start - away)) {
      return start - away;
    }
  }
  return undefined;
}

/**
 * A file with one file's part of a patch made on it. Each hunk goes where its lines are, the
 * nearest to where it says, as `git apply` places it.
 *
 * @param file - The patch's part for the file.
 * @param was - The file's bytes, or nothing where it isn't there.
 * @returns Its bytes after, or nothing where the patch deletes it.
 * @throws {@link PatchError} Where the file isn't as a hunk expects it.
 */
export function applyPatchFile(
  file: PatchFile,
  was: Uint8Array | undefined,
): Uint8Array | undefined {
  const name = file.now ?? file.was!;
  if (file.was === undefined && was !== undefined) {
    throw new PatchError(`The patch adds ${name}, which is already there.`, {
      kind: 'there',
      file: name,
    });
  }
  if (file.was !== undefined && was === undefined) {
    throw new PatchError(`The patch changes ${file.was}, which isn't there.`, {
      kind: 'missing',
      file: file.was,
    });
  }
  const result = linesOf(was);
  let from = 0;
  let shift = 0;
  for (const hunk of file.hunks) {
    const old = hunk.lines.filter(({ kind }) => kind !== 'added').map(({ text }) => text);
    const made = hunk.lines.filter(({ kind }) => kind !== 'removed').map(({ text }) => text);
    const stated = Math.max(hunk.oldStart - 1, 0) + shift;
    const at =
      old.length === 0
        ? Math.min(hunk.oldStart + shift, result.lines.length)
        : findLines(result.lines, old, from, stated);
    const reachesEnd = at !== undefined && at + old.length === result.lines.length;
    const endsAsSaid = !reachesEnd || old.length === 0 || hunk.oldUnended === !result.ended;
    if (at === undefined || (hunk.oldUnended && !reachesEnd) || !endsAsSaid) {
      throw new PatchError(
        `${name} has changed since the patch: its lines at ${hunk.oldStart} aren't as the patch expects.`,
        { kind: 'changed', file: name },
      );
    }
    result.lines.splice(at, old.length, ...made);
    if (reachesEnd && (hunk.oldUnended || hunk.newUnended || old.length > 0 || made.length > 0)) {
      result.ended = !hunk.newUnended;
    }
    from = at + made.length;
    shift += made.length - old.length + (at - stated);
  }
  return file.now === undefined ? undefined : bytesOf(result);
}

/** A dot, a slash or a backslash as a URL encodes it, also where its `%` is encoded again. */
const ENCODED_MARK = /%(?:25)*(2e|2f|5c)/gi;

/** The characters that show nothing, which some file systems leave out of a name. */
const UNSEEN = /\p{Default_Ignorable_Code_Point}/gu;

/**
 * A part of a path that is no name of a file or folder: none, as at the start of a full path, the drive
 * of one on Windows, or only dots and spaces. Windows reads `.. ` as `..`.
 */
const NO_NAME = /^(?:[a-z]:|[. ]*)$/i;

/**
 * Whether a path goes only down, from folder to folder, as git writes each path of a patch. A full path
 * does not, and neither does one with `..`, in any form that a system or a program can read as those.
 */
const goesDown = (path: string) =>
  path
    .replaceAll(ENCODED_MARK, (_, code) => String.fromCharCode(Number.parseInt(code, 16)))
    .replaceAll(UNSEEN, '')
    .normalize('NFKC')
    .split(/[\\/]/)
    .every((part) => !NO_NAME.test(part));

/**
 * Where a path a patch names is in a project: the rest of it after the project's own folder, where
 * the path goes through that folder. A full path and a path with `..` are outside each project.
 *
 * @param path - The path, from wherever the patch came from, such as the repository's root.
 * @param project - The project's folder name, such as `Notes.scriv`.
 * @returns The path inside the project, or nothing where it is outside it.
 */
export function inProject(path: string, project: string): string | undefined {
  const parts = path.split('/');
  const at = parts.lastIndexOf(project);
  return at < 0 || at === parts.length - 1 || !goesDown(path)
    ? undefined
    : parts.slice(at + 1).join('/');
}

/**
 * What a patch makes of a project's files, each by its path inside the project: its bytes after, or
 * nothing for a file it deletes. It writes nothing.
 *
 * @param patch - The patch.
 * @param project - The project's folder name, such as `Notes.scriv`.
 * @param read - A file's bytes as they stand, by its path inside the project, or nothing where it isn't there.
 * @returns Each file the patch changes, as it makes it.
 * @throws {@link PatchError} Where the patch changes a file outside the project, or a file isn't as it expects.
 */
export function patchedFiles(
  patch: Patch,
  project: string,
  read: (file: string) => Uint8Array | undefined,
): Map<string, Uint8Array | undefined> {
  const made = new Map<string, Uint8Array | undefined>();
  const placed = (path: string | undefined) => {
    if (path === undefined) {
      return undefined;
    }
    const inside = inProject(path, project);
    if (inside === undefined) {
      throw new PatchError(`The patch changes ${path}, which is outside ${project}.`, {
        kind: 'outside',
        file: path,
      });
    }
    return inside;
  };
  for (const file of patch.files) {
    const [was, now] = [placed(file.was), placed(file.now)];
    const current = (path: string) => (made.has(path) ? made.get(path) : read(path));
    const after = applyPatchFile(file, was === undefined ? undefined : current(was));
    if (was !== undefined && was !== now) {
      made.set(was, undefined);
    }
    if (now !== undefined) {
      made.set(now, after);
    }
  }
  return made;
}
