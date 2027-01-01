/**
 * How the last commit got a page: by a commit of the person's own, or by a move of the branch that
 * brought a page with its project, as a pull does. git's log of HEAD says so, with no compile.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { at, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { readBlob } from 'isomorphic-git';
import * as path from 'pathe';
import { bytesIfThere, utf8Text } from 'scriv-tools';
import { noneThere } from '../run/committed-file.ts';
import { hashOf } from '../run/hash-of.ts';

/** A move of HEAD from one commit to another. */
export interface HeadMove {
  from: string;
  to: string;
  /** Whether the person made the commit here. A pull that puts their commits on top makes them again. */
  isOwn: boolean;
}

/** A line of git's log of HEAD: both commits, who moved it and when, and what git says of the move. */
const MOVE = /^(\S+) (\S+) [^\t]*\t(.*)$/;

/** What git says of a commit made here, and of one that it puts on top of other commits. */
const OWN =
  /^commit(?: \((?:amend|initial)\))?:|^(?:pull|rebase)\b[^:]*\((?:pick|reword|edit|squash|fixup|continue)\):/;

/** The move that a line of the log gives, or none for its empty last line. */
function moveIn(line: string): HeadMove[] {
  const found = MOVE.exec(line);
  if (found === null) {
    return [];
  }
  const [, from = '', to = '', said = ''] = found;
  return [{ from, to, isOwn: OWN.test(said) }];
}

/** The moves of HEAD that the log of the repository has, the last one first. */
export async function movesOf({ gitdir }: Repository, fileSystem: FileCalls): Promise<HeadMove[]> {
  const log = await bytesIfThere(fileSystem, path.join(gitdir, 'logs/HEAD'));
  const lines = log === undefined ? [] : utf8Text(log).text.split('\n');
  return lines.flatMap(moveIn).toReversed();
}

/** A page through git's log of HEAD: the moves, the last one first, and the page at each commit. */
interface PageLog {
  moves: HeadMove[];
  /** The page at a commit, or none where the commit does not have it. */
  pageAt: (oid: string) => Promise<{ oid: string; blob: Uint8Array } | undefined>;
}

/** A committed page through the log of the repository that holds it. */
async function pageLog(file: string, fileSystem: FileCalls): Promise<PageLog> {
  const repository = (await openRepository(path.dirname(file), fileSystem))!;
  const filepath = path.join(repository.inside, path.basename(file));
  return {
    moves: await movesOf(repository, fileSystem),
    pageAt: (oid) => readBlob({ ...at(repository), oid, filepath }).catch(noneThere),
  };
}

/**
 * The move that gave the last commit a page as it has it.
 *
 * @param file - The full path of the page, which the last commit has.
 * @returns None where the log does not go back to that move, or where there is no log.
 */
export async function moveThatBrought(
  file: string,
  fileSystem: FileCalls,
): Promise<HeadMove | undefined> {
  const { moves, pageAt } = await pageLog(file, fileSystem);
  const now = moves[0] && (await pageAt(moves[0].to))?.oid;
  for (const move of moves) {
    if ((await pageAt(move.from))?.oid !== now) {
      return move;
    }
  }
  return undefined;
}

/**
 * Whether the person's own commits made a page of the one that was written, on any branch. It follows
 * the page from its last version back through the commits that made each one.
 *
 * @param file - The full path of the page, which the last commit has.
 * @param written - The hash of the page as a compile wrote it or an ingest took it in.
 */
export async function isOwnSince(
  file: string,
  written: string,
  fileSystem: FileCalls,
): Promise<boolean> {
  const { moves, pageAt } = await pageLog(file, fileSystem);
  let version = (await pageAt(moves[0]!.to))?.oid;
  for (const { from, to } of moves.filter(({ isOwn }) => isOwn)) {
    const [before, after] = [await pageAt(from), await pageAt(to)];
    if (after?.oid === version && before?.oid !== version) {
      if (before !== undefined && (await hashOf(before.blob)) === written) {
        return true;
      }
      version = before?.oid;
    }
  }
  return false;
}
