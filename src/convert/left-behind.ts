/** The folders that a run which was killed left, or that another run still works in. */
import { isSpare, isTaken } from './convert-files.ts';
import type { ConvertFiles } from './convert-files.ts';
import { isProven, markedProof } from './proof.ts';
import { STAGED } from './run-names.ts';

/** Each folder that a run made or set aside for a path beside it, and in it, by path. */
async function leftFor(at: ConvertFiles, path: string): Promise<string[]> {
  const { files, paths } = at;
  const folder = paths.dirname(path);
  const start = `${paths.basename(path)}.`;
  const beside = (await files.readdir(folder)).filter((name) => name.startsWith(start));
  const within = (await isTaken(at, path)) ? await files.readdir(path) : [];
  return [
    ...beside.map((name) => paths.join(folder, name)),
    ...within.map((name) => paths.join(path, name)),
  ].filter((left) => left.endsWith(STAGED));
}

/**
 * Whether a folder has the mark of a convert, and only what the mark says. A move by copy that
 * stopped can have put a part of the `.scriv` in it too, which counts while the `.scriv` has all of it.
 */
export async function isProvenLeft(at: ConvertFiles, folder: string, root: string) {
  const proof = await markedProof(at, folder);
  if (proof === undefined) {
    return false;
  }
  const name = at.paths.basename(root);
  const part = at.paths.join(folder, name);
  if (!at.movesByCopy || name in proof || !(await isTaken(at, part))) {
    return await isProven(at, folder, proof);
  }
  return (await isSpare(at, part, root)) && (await isProven(at, folder, proof, name));
}

/** Each folder that a run left for a path, and nothing changed since. */
export async function provenLeft(at: ConvertFiles, path: string, root: string): Promise<string[]> {
  const found: string[] = [];
  for (const left of await leftFor(at, path)) {
    if (await isProvenLeft(at, left, root)) {
      found.push(left);
    }
  }
  return found;
}

/** Each folder that a run left for a path, and nothing proves which files the run wrote. */
export async function unprovenLeft(at: ConvertFiles, path: string, root: string) {
  const proven = new Set(await provenLeft(at, path, root));
  return (await leftFor(at, path)).filter((left) => !proven.has(left));
}
