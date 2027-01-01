/**
 * The files Apply Decided writes for a proposal: those a change to the open project wrote or removed,
 * the patch of what remains of the proposal, and the files the person saved as they typed over it.
 */
import {
  applyProjectEdits,
  bytesIfThere,
  CHECKSUMS,
  flatten,
  mergeProjects,
  saveProject,
} from 'scriv-tools';
import type { BinderItem, ProjectEdit, ProjectVersion } from 'scriv-tools';
import type { Patch } from './patch-types.ts';
import { placesIn, rearranged } from './binder-places.ts';
import { itemsOf } from './proposal-changes.ts';
import { folderOf, ITEM_FILE, versionWith } from './proposal-reading.ts';
import type { OpenProject } from './open-project.ts';
import { insideProject } from '../grimspec/kept-files.ts';
import { patchFile } from './patch-write.ts';
import { inProject } from './project-patch.ts';

/** The folders a patch's paths go through up to the project's own, such as `docs/Notes.scriv/`. */
function prefixOf(open: OpenProject, patch: Patch) {
  const folder = folderOf(open);
  const [named] = patch.files
    .flatMap(({ was, now }) => [was, now])
    .filter((path) => path !== undefined);
  return named!.slice(0, named!.lastIndexOf(`${folder}/`) + folder.length + 1);
}

/**
 * The files whose bytes changed between two looks at their stamps, with those that came and went. A
 * first read keeps a file's stamp, so a file that was only read is not among them.
 */
const changedStamps = (was: ReadonlyMap<string, number>, now: ReadonlyMap<string, number>) =>
  [...new Set([...was.keys(), ...now.keys()])].filter((file) => was.get(file) !== now.get(file));

/**
 * What a change to the open project gave, and the files it wrote or removed, by their paths inside the
 * project.
 */
export async function filesChangedBy<Made>(open: OpenProject, change: () => Made) {
  const { files } = open;
  const { dir } = open.project;
  const was = new Map(files.stamps());
  const made = await change();
  const changed = changedStamps(was, files.stamps());
  return { made, files: changed.map((file) => insideProject(dir, file)) };
}

/**
 * The new items that the project has already, and that what remains is in or goes in, where the proposal
 * starts from a project with none of them. The patch of what remains adds each one again.
 */
function addedAgain(
  open: OpenProject,
  started: BinderItem[],
  unmarked: ProjectEdit[],
): Set<string> {
  const before = new Set(flatten(started).map(({ id }) => id));
  const places = placesIn(open.project.binder);
  const again = new Set<string>();
  for (const id of unmarked.flatMap(itemsOf)) {
    let at = id;
    while (at !== undefined && places.has(at) && !before.has(at)) {
      again.add(at);
      at = places.get(at)!.parent;
    }
  }
  return again;
}

/** The project as it stands, without these items, so that the other changes have their place in it. */
async function versionWithout(
  open: OpenProject,
  items: ReadonlySet<string>,
): Promise<ProjectVersion> {
  const { dir } = open.project;
  const own = [...open.files.stamps().keys()]
    .map((file) => insideProject(dir, file))
    .filter((file) => items.has(ITEM_FILE.exec(file)?.[1] ?? ''));
  const { version } = await versionWith(open, new Map(own.map((file) => [file, undefined])));
  rearranged(version.project, items, []);
  return version;
}

/**
 * The patch of what remains. It takes the files that the proposal starts from to what the unmarked
 * changes make of them. It names the same starting blobs as the proposal, never the project as it
 * now stands, whose files git may not have. The unmarked changes apply to the project as it
 * stands. A merge by their structure lays them over the files that the proposal starts from.
 *
 * @param unmarked - The unmarked changes.
 * @param withDecided - The unmarked changes with those approved of some items. The patch adds such an
 * item again, so it holds the item as the person approved it.
 */
export async function leftPatch(
  open: OpenProject,
  patch: Patch,
  base: ReadonlyMap<string, Uint8Array | undefined>,
  unmarked: ProjectEdit[],
  withDecided: (items: ReadonlySet<string>) => ProjectEdit[],
): Promise<Patch> {
  const { dir } = open.project;
  const prefix = prefixOf(open, patch);
  // The project can have a file already that the proposal adds, which it still starts without.
  const added = patch.files.flatMap(({ was, now }) => (was === undefined ? [now!] : []));
  const none = added.map((path) => [inProject(path, folderOf(open))!, undefined] as const);
  const made = await versionWith(open, new Map([...none, ...base]));
  const start = made.files.copy();
  const again = addedAgain(open, made.version.project.binder, unmarked);
  const { version: taken } = await versionWith(open, new Map());
  const images = open.proposals.linkedImages(open);
  const applied = await applyProjectEdits(taken, withDecided(again));
  await saveProject(taken.project, { ...applied, ...images });
  const ours = await versionWithout(open, again);
  const merged = await mergeProjects(ours, made.version, taken, { choose: () => 'both' });
  await saveProject(merged.project, { ...merged.changes, ...images });
  const changed = changedStamps(start.stamps(), made.files.stamps())
    .filter((file) => file.startsWith(`${dir}/`))
    .toSorted();
  const files: Patch['files'] = [];
  for (const file of changed) {
    const path = `${prefix}${file.slice(dir.length + 1)}`;
    const was = await bytesIfThere(start.promises, file);
    const now = await bytesIfThere(made.files.promises, file);
    files.push(patchFile(path, was, now));
  }
  return {
    ...(patch.subject === undefined ? {} : { subject: patch.subject }),
    ...(patch.date === undefined ? {} : { date: patch.date }),
    ...(patch.together === undefined ? {} : { together: patch.together }),
    files,
  };
}

/**
 * The files of the items whose changes the person typed over, that the patch changes. The person's
 * edits saved them before Apply Decided, and they are as much the proposal's as what it writes.
 */
export function typedFiles(open: OpenProject, patch: Patch, items: Set<string>) {
  if (items.size === 0) {
    return [];
  }
  const folder = folderOf(open);
  const named = patch.files.flatMap(({ was, now }) => [was, now]);
  const inside = new Set(
    named.filter((path) => path !== undefined).map((path) => inProject(path, folder)!),
  );
  return [...inside].filter(
    (file) => items.has(ITEM_FILE.exec(file)?.[1] ?? '') || file === CHECKSUMS,
  );
}
