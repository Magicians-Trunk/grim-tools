/** What the command line and GrimSpec say of the files that no page writes any more, in the same words. */
import { shellQuoted } from '../graph/post-arguments.ts';
import * as path from 'pathe';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';
import type { PlainLink } from './plain-links.ts';

/** The question whether to remove these files, which the names of the files go with. */
export const leftQuestion = ({ length }: readonly string[]): string =>
  length === 1
    ? 'No page writes this file any more. Remove it?'
    : `No page writes these ${length} files any more. Remove them?`;

/** The files of the question, each with a line for each page that still links to it by an address. */
export const leftLines = (files: readonly string[], links: readonly PlainLink[]): string[] =>
  files.flatMap((file) => [
    file,
    ...links
      .filter((link) => link.file === file)
      .map((link) => `  ${link.page} still links to it: ${link.source}`),
  ]);

/** What a removal with no question says of a link that it broke. */
export const brokenLine = (link: PlainLink): string =>
  `${link.page}: the link ${link.source} goes to a file that the compile removed. Link the words to the item in the project, or change the address.`;

/** Why a file stays that no page writes any more, since someone changed it. */
export const changedLine = (file: string): string =>
  `${file}: no page writes this file any more. It stays, because it changed after the compile or the ingest that the project last had it from.`;

/** Why a file stays that should go, since the file system did not remove it. */
export const failedLine = (file: string, why: string): string =>
  `${file}: no page writes this file any more, and it is still there. The file system did not remove it: ${why}`;

/**
 * What a compile says of the files that no page writes any more, where git tracks the record that names them.
 *
 * @param files - The files.
 * @param place - The folder that keeps the record.
 */
export function trackedLine(files: readonly string[], { keeper }: { keeper: string }): string {
  const record = path.join(keeper, WRITTEN_FILES);
  return `No page writes these files any more, and they stay: ${files.join(', ')}. Git tracks the record that names them, so it can come from another computer. To have a compile remove them, take the record out of git with git rm --cached ${shellQuoted(record)}, and commit that.`;
}

/** What an ingest and an uncompile say where the record could not take in the files that came in. */
export const unkeptLine = (why: string): string =>
  `The project could not keep a record of the files that came in. The next compile can ask about one before it writes it, and offers to remove none that no page writes any more: ${why}`;

/** What a compile says where it failed, and then could not keep a record of what it wrote before. */
export const unkeptWrittenLine = (why: string): string =>
  `The project could not keep a record of the files that it wrote, so the next compile can ask about them: ${why}`;

/** A name that a shell takes as it stands. */
const PLAIN_NAME = /^[\w./@%+=:,][\w./@%+=:,-]*$/;

/** What a compile says of a file that something else changed, and that stays. */
export const keptLine = (file: string, name: string): string =>
  `${file}: something else changed this file since the project last wrote it or took it in, so the compile did not write it. Bring the change in with project uncompile or item ingest, or lose it with --replace ${PLAIN_NAME.test(name) ? name : shellQuoted(name)}.`;

/** What an ingest and an uncompile say of an old file that they do not take in. */
export const oldLine = (file: string): string =>
  `${file}: a compile found that no page writes this file any more, so it does not come in. Delete it. To take it in as a new page, give it another name.`;
