/**
 * The items that git changed together with a page since the record of the page, as a pull or a checkout
 * does. The record then has neither as it is now, so it proves nothing of the two.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { at, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { readBlob, resolveRef, TREE, walk } from 'isomorphic-git';
import type { WalkerEntry } from 'isomorphic-git';
import * as path from 'pathe';
import { markdownText, textRecord, utf8Text } from 'scriv-tools';
import type { TextRecord } from 'scriv-tools';
import { noneThere } from '../run/committed-file.ts';
import { movesOf } from './brought-pages.ts';
import type { HeadMove } from './brought-pages.ts';
import { ITEM_TEXT, ITEMS_FOLDER } from './item-times.ts';
import type { PageText, WrittenPlace } from './written-record.ts';

/** The last commit of the repository that holds a folder, or none outside git and before the first commit. */
export async function lastCommit(
  folder: string,
  fileSystem: FileCalls,
): Promise<string | undefined> {
  const repository = await openRepository(folder, fileSystem);
  return repository && (await headOf(repository));
}

const headOf = (repository: Repository) =>
  resolveRef({ ...at(repository), ref: 'HEAD' }).catch(noneThere);

/** The path of a file that two commits have otherwise, or null for what both have alike, which no walk goes into. */
async function changedAt(
  file: string,
  entries: readonly (WalkerEntry | null)[],
): Promise<string | null | undefined> {
  const [was, now] = await Promise.all(entries.map(async (entry) => entry?.oid()));
  if (was === now) {
    return null;
  }
  const types = await Promise.all(entries.map(async (entry) => entry?.type()));
  return types.includes('blob') ? file : undefined;
}

/** The files that two commits have otherwise, by their paths from the top of the repository. */
const changedBetween = (repository: Repository, { from, to }: HeadMove): Promise<string[]> =>
  walk({ ...at(repository), trees: [TREE({ ref: from }), TREE({ ref: to })], map: changedAt });

/** The moves of HEAD since a commit that no commit of the person made. */
function broughtSince(moves: readonly HeadMove[], commit: string, head: string): HeadMove[] {
  const last = moves.findIndex(({ to }) => to === commit);
  return last === -1
    ? [{ from: commit, to: head, isOwn: false }]
    : moves.slice(0, last).filter(({ isOwn }) => !isOwn);
}

/**
 * The items that the record of each page proves nothing of, since git changed them together with the page
 * and with no word to the record.
 *
 * @param place - The folder of the pages.
 * @param texts - What the record has of each page, by its path from the folder.
 * @returns The items of each such page, by ID. It is `all` where git no longer has the commit of the record.
 */
export async function pulledItems(
  { fileSystem, folder, scriv }: WrittenPlace,
  texts: ReadonlyMap<string, PageText>,
): Promise<Map<string, NonNullable<TextRecord['unsure']>>> {
  const pulled = new Map<string, NonNullable<TextRecord['unsure']>>();
  const repository = await openRepository(folder, fileSystem);
  const project = await openRepository(scriv, fileSystem);
  const head = repository && (await headOf(repository));
  if (repository === undefined || head === undefined || project?.gitdir !== repository.gitdir) {
    return pulled;
  }
  const moves = await movesOf(repository, fileSystem);
  const looked = new Map<string, Promise<string[] | undefined>>();
  const filesOf = (move: HeadMove) => {
    const key = `${move.from} ${move.to}`;
    const found = looked.get(key) ?? changedBetween(repository, move).catch(noneThere);
    looked.set(key, found);
    return found;
  };
  const items = path.join(project.inside, ITEMS_FOLDER);
  for (const [file, { text, commit }] of texts) {
    if (commit === undefined || commit === head) {
      continue;
    }
    const page = path.join(repository.inside, file);
    const changed = await Promise.all(broughtSince(moves, commit, head).map(filesOf));
    const unsure = changed.includes(undefined)
      ? 'all'
      : changed
          .filter((files) => files!.includes(page))
          .flatMap((files) => files!.filter((each) => each.startsWith(`${items}/`)))
          .filter((each) => path.basename(each) === ITEM_TEXT)
          .map((each) => path.basename(path.dirname(each)));
    if (unsure.length === 0) {
      continue;
    }
    // A pull can bring just what this computer compiled or took in.
    const last = await readBlob({ ...at(repository), oid: head, filepath: page }).catch(noneThere);
    const now = last && textRecord(file, markdownText(utf8Text(last.blob).text));
    if (now !== text) {
      pulled.set(file, unsure);
    }
  }
  return pulled;
}
