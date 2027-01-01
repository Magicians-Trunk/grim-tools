/**
 * What a convert proves before it takes anything away: that each file is one that it wrote, with the
 * bytes that it wrote. One that a person changed, added or took away means that the folder is
 * theirs, and it stays.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { isSpare, isTaken, pathsUnder } from './convert-files.ts';
import type { ConvertFiles } from './convert-files.ts';
import { asideName, CONVERT_MARK } from './run-names.ts';

/** Each file by its path in a folder, with a hash of its bytes, and each folder with none. */
export type Proof = Record<string, string>;

/** What a proof has for a folder. */
const FOLDER = '';

/** The path that a proof of one file has for the file itself. */
const ITSELF = '.';

/** The hash of a file's bytes. */
const hashOf = async ({ files }: ConvertFiles, file: string) =>
  bytesToHex(sha256(await files.readFile(file)));

/**
 * The proof of a file, or of a folder with all in it but the mark of a convert, and but `besides`, a
 * folder in it, where that is given.
 */
export async function proofOf(at: ConvertFiles, path: string, besides?: string): Promise<Proof> {
  if (!(await at.files.stat(path)).isDirectory()) {
    return { [ITSELF]: await hashOf(at, path) };
  }
  const proof: Proof = {};
  for (const { path: name, isFolder } of await pathsUnder(at, path)) {
    const isBesides = besides !== undefined && `${name}/`.startsWith(`${besides}/`);
    if (!name.endsWith(CONVERT_MARK) && !isBesides) {
      proof[name] = isFolder ? FOLDER : await hashOf(at, at.paths.join(path, name));
    }
  }
  return proof;
}

/** Whether what is at a path is what a proof says, and nothing else. What can't be read is not. */
export const isProven = (at: ConvertFiles, path: string, proof: Proof, besides?: string) =>
  proofOf(at, path, besides).then(
    (now) => JSON.stringify(now) === JSON.stringify(proof),
    () => false,
  );

/** The proof that the mark in a folder holds: none where it has no mark that reads. */
export async function markedProof(at: ConvertFiles, folder: string): Promise<Proof | undefined> {
  try {
    const mark = (await at.files.readdir(folder)).find((name) => name.endsWith(CONVERT_MARK));
    return JSON.parse(await at.files.readFile(at.paths.join(folder, mark!), 'utf8'));
  } catch {
    return undefined;
  }
}

/** The last number in the names that what was set aside can get. */
const LAST_NUMBER = 9;

/** The names that what was set aside can get back: its own, then one with a number, such as `Notes 2.grimspec`. */
export function namesBack({ paths }: Pick<ConvertFiles, 'paths'>, path: string): string[] {
  const ending = paths.extname(path);
  const start = path.slice(0, path.length - ending.length);
  const names = [path];
  for (let next = 2; next <= LAST_NUMBER; next += 1) {
    names.push(`${start} ${next}${ending}`);
  }
  return names;
}

/** Stops where something is at a path, which a rename of a file would replace. */
async function refuseThere(at: ConvertFiles, path: string) {
  if (await isTaken(at, path)) {
    throw new Error(`${path} is there already.`);
  }
}

/** Gives back its name to what was set aside, or the first free one where another program took it. */
async function putBackAside(at: ConvertFiles, aside: string, path: string) {
  let refused: unknown;
  for (const name of namesBack(at, path)) {
    try {
      await refuseThere(at, name);
      await at.files.rename(aside, name);
      return;
    } catch (failed) {
      refused = failed;
    }
  }
  throw refused;
}

/**
 * Takes away a file or a folder with all in it, where a check allows it. It first gives it a name of
 * this run's own, so no other program can put anything in it between the check and the removal. What
 * the check refuses gets its name back, and so does what the file system keeps.
 *
 * @param at - Where it is.
 * @param path - The file or folder.
 * @param run - The run that takes it away.
 * @param allows - The check, which gets the path that the file or folder has at the time.
 * @returns Whether it is gone.
 * @throws What the file system gave, where it refused a step.
 */
export async function takeAwayChecked(
  at: ConvertFiles,
  path: string,
  run: string,
  allows: (now: string) => Promise<boolean>,
): Promise<boolean> {
  const { files } = at;
  if (!(await allows(path))) {
    return false;
  }
  if (at.movesByCopy) {
    await files.rm(path, { recursive: true });
    return true;
  }
  const aside = asideName(path, run);
  await files.rename(path, aside);
  try {
    if (await allows(aside)) {
      await files.rm(aside, { recursive: true });
      return true;
    }
  } catch (failed) {
    await putBackAside(at, aside, path);
    throw failed;
  }
  await putBackAside(at, aside, path);
  return false;
}

/** What a run made, for a step back that takes it away. */
export interface Made {
  run: string;
  proof: Proof;
  /** What it is a copy of, if it is one. */
  from?: string | undefined;
  /** The name of the mark that this run has in it now, if it has one. */
  mark?: string | undefined;
}

/**
 * Takes away what this run made, where it is as this run made it. A copy goes only while what it
 * copies has all of it: another convert that found the copy there can have taken the other away. A
 * folder with no mark of this run, where it had one, is another convert's, and stays.
 *
 * @param at - Where it is.
 * @param path - What this run made.
 * @param made - What it holds.
 * @throws Error When it holds what the run did not put there.
 */
export async function takeAwayOwn(at: ConvertFiles, path: string, made: Made) {
  const { run, proof, from, mark } = made;
  const isOfRun = async (now: string) =>
    mark === undefined || (await isTaken(at, at.paths.join(now, mark)));
  if (!(await isTaken(at, path)) || !(await isOfRun(path))) {
    return;
  }
  const isOwn = async (now: string) =>
    (await isOfRun(now)) &&
    (await isProven(at, now, proof)) &&
    (from === undefined || (await isSpare(at, now, from)));
  if (!(await takeAwayChecked(at, path, run, isOwn)) && !(await isProven(at, path, proof))) {
    throw new Error(`${path} holds what the convert did not put there.`);
  }
}
