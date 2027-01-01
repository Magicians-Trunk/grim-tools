/** The files of a project and of its copy, as `grimspec propose` compares them. */
import * as path from 'node:path';
import { UsageError } from '@magicians/command-line/errors';
import { disk } from '@magicians/filesystem/disk';
import { adaptiveTitleAsync, flatten, isSittingFile, projectDocuments } from 'scriv-tools';
import type { BinderItem, ReadProject } from 'scriv-tools';
import { ITEM_FILE } from '../proposal/proposal-reading.ts';

/** The lock Scrivener holds in a project while it has the project open: never part of a change. */
const PASSING = [/^Files\/user\.lock$/];

/**
 * Every file under a folder, by its path from it with `/` between parts.
 *
 * @param folder - The folder: a `.scriv`.
 * @param argument - The argument that names it, for the error.
 * @throws UsageError Where the folder holds a link, whose file a patch can't hold.
 */
export async function filesUnder(
  folder: string,
  argument: 'project' | 'copy',
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const entries = await disk.readdir(folder, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(entry.parentPath, entry.name);
    const inside = path.relative(folder, full).split(path.sep).join('/');
    if (entry.isDirectory() || PASSING.some((rule) => rule.test(inside))) {
      continue;
    }
    if (!entry.isFile()) {
      throw new UsageError(
        `${full} is a link, or no plain file, and a proposal holds only plain files. So the command wrote nothing. Put the file itself in its place, then run the command again.`,
        [argument],
      );
    }
    found.set(inside, full);
  }
  return found;
}

/** The time when the copy was made: that of its oldest file, by the last change of each on this disk. */
async function copiedAt(copy: ReadonlyMap<string, string>): Promise<number> {
  let oldest = Infinity;
  for (const file of copy.values()) {
    oldest = Math.min(oldest, (await disk.stat(file)).ctimeMs);
  }
  return oldest;
}

/**
 * The files that something wrote in the project after its copy was made. It leaves out those that
 * Scrivener keeps for one sitting, such as the window's layout.
 *
 * @param differing - The path in the project of each file that differs.
 */
export async function writtenSince(
  differing: readonly string[],
  project: ReadonlyMap<string, string>,
  copy: ReadonlyMap<string, string>,
): Promise<string[]> {
  const since = await copiedAt(copy);
  const written: string[] = [];
  for (const inside of differing.filter((file) => !isSittingFile(file))) {
    const file = project.get(inside);
    if (file !== undefined && (await disk.stat(file)).mtimeMs > since) {
      written.push(inside);
    }
  }
  return written;
}

/** What the binder says of each item, without the items in it, by the item's ID. */
const binderEntries = (items: readonly BinderItem[], parent = ''): [string, string][] =>
  items.flatMap((item) => [
    [item.id, JSON.stringify([parent, { ...item, children: [] }])],
    ...binderEntries(item.children, item.id),
  ]);

/** The items of a project whose title, place or metadata differs in the copy, or that it does not have. */
function differingItems(project: ReadProject, copy: ReadProject): BinderItem[] {
  const there = new Map(binderEntries(copy.binder));
  const here = new Map(binderEntries(project.binder));
  return flatten(project.binder).filter(({ id }) => here.get(id) !== there.get(id));
}

/**
 * What a command says where something wrote these files of the project after its copy was made. It names
 * each document once, by its title, and any other file by its path. A change of the binder is in one file
 * for all documents, so it names each that differs there.
 *
 * @param files - The files, by their paths in the project.
 */
export async function changedSinceLines(
  files: readonly string[],
  project: ReadProject,
  copy: ReadProject,
): Promise<string[]> {
  if (files.length === 0) {
    return [];
  }
  const items = new Map(flatten(project.binder).map((item) => [item.id, item]));
  const documents = projectDocuments(project.dir, project.files).promises;
  const nameOf = async (item: BinderItem) =>
    `"${await adaptiveTitleAsync(item, documents)}" [${item.id}]`;
  const names = new Set<string>();
  for (const file of files) {
    const item = items.get(ITEM_FILE.exec(file)?.[1] ?? '');
    names.add(item === undefined ? file : await nameOf(item));
  }
  const inBinder = files.some((file) => path.extname(file) === '.scrivx')
    ? await Promise.all(differingItems(project, copy).map(nameOf))
    : [];
  return [
    `The project changed after the copy was made, in ${[...names].join(', ')}. The proposal takes those changes back too. To keep them, make the edits in a new copy, or deny those changes in GrimSpec.`,
    ...(inBinder.length === 0
      ? []
      : [
          `The .scrivx holds the binder. The title, the place or the metadata of these documents differs there from the copy: ${inBinder.join(', ')}.`,
        ]),
  ];
}
