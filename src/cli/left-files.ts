/**
 * The files that no page writes any more, on the command line: the question of `project compile`
 * whether to remove them, and what `item ingest` and `project uncompile` leave out.
 */
import { askedYes, noInput, yes } from '@magicians/command-line/questions';
import { disk } from '@magicians/filesystem/disk';
import * as path from 'pathe';
import type { OrderReader } from 'scriv-tools/cli';
import { z } from 'zod';
import type { ChangedFiles } from './changed-files.ts';
import type { Told } from './tool-run.ts';
import { readGrimSpecGraph } from '../graph/grimspec-graph.ts';
import { leftFilesChoice } from '../left-files/left-choice.ts';
import { keepWritten, settleLeft } from '../left-files/left-files.ts';
import {
  brokenLine,
  changedLine,
  failedLine,
  leftLines,
  leftQuestion,
  oldLine,
  trackedLine,
} from '../left-files/left-words.ts';
import { namedFiles, takenFiles } from '../left-files/named-files.ts';
import { writtenPlace } from '../left-files/written-record.ts';
import type { PlainLink } from '../left-files/plain-links.ts';

/** The options of `project compile` for the files that no page writes any more. */
export const leftFilesArgs = {
  yes: {
    ...yes.yes,
    description:
      'Remove each file that no page writes any more, with no question. Only a file that a compile wrote or an ingest took in goes, and only with the bytes that it had then.',
  },
  'no-input': {
    ...noInput['no-input'],
    description:
      'Do not ask whether to remove the files that no page writes any more, also in a terminal. They stay, and the command names them.',
  },
} as const;

/** The input of the options in {@link leftFilesArgs}. */
export const leftFilesInput = {
  yes: z.boolean().optional(),
  'no-input': z.boolean().optional(),
};

/** What a command line says of the files that no page writes any more. */
interface LeftAsking {
  yes?: boolean | undefined;
  'no-input'?: boolean | undefined;
  json?: boolean | undefined;
}

/** What the help of `project compile` says of the files that no page writes any more. */
export const LEFT_FILES =
  'After a compile to many files, the command names each file that no page writes any more, and asks whether to remove them. ' +
  'With no terminal, or with --json, it asks nothing and they stay. ' +
  'The Write the files box of the compile graph can remove them with no question, or leave them.';

/** Asks the person whether these files go, after it names each one. */
async function asked(files: readonly string[], links: readonly PlainLink[]): Promise<boolean> {
  for (const line of leftLines(files, links)) {
    process.stderr.write(`${line}\n`);
  }
  return await askedYes(`${leftQuestion(files)} [y/N] `);
}

/** Whether somebody can see a question of the command, which goes to stderr, and answer it. */
const canAsk = (args: LeftAsking) =>
  args['no-input'] !== true && args.json !== true && process.stdin.isTTY && process.stderr.isTTY;

/** What the command says of a file that stays, since nobody could say whether it goes. */
const stayLine = (file: string) =>
  `${file}: no page writes this file any more. It stays. To remove it, run the command again with --yes.`;

/**
 * What `project compile` does once it wrote its files. It names each one that stayed, keeps a record of
 * the others, and settles the files that no page writes any more. A compile to one file has none of those.
 *
 * @param place - The `.scriv`, and the `.grimspec` that keeps the record.
 * @param args - The command's input.
 * @param changed - The files that stayed as something else changed them, and what the nodes left.
 */
export const afterCompile =
  (
    { scriv, grimspec }: { scriv: string; grimspec: string },
    args: LeftAsking,
    changed: ChangedFiles,
  ): NonNullable<OrderReader['afterWrite']> =>
  async (model, files, { output, toFolder, writesNothing, compiled, refused }, warn) => {
    changed.sayStayed(warn);
    const folder = toFolder ? output : path.dirname(output);
    const place = await writtenPlace({ scriv, grimspec }, folder, disk);
    const inFolder = (file: string) => path.relative(folder, path.resolve(file));
    const written = new Map(files.map(({ file, content }) => [inFolder(file), content]));
    const { known } = changed;
    const kept = [...changed.kept, ...refused.map(inFolder)];
    const named = await namedFiles(model.project, model.documents.promises);
    if (!toFolder) {
      if (!writesNothing) {
        await keepWritten(place, { written, known, named }, true);
      }
      return [];
    }
    const graph = await readGrimSpecGraph({ grimspec, files: { promises: disk } });
    const choice = args.yes === true ? 'remove' : leftFilesChoice(graph);
    const taken = await takenFiles(model, graph);
    const isAsking = choice === 'ask' && !writesNothing && canAsk(args);
    const full = (file: string) => path.join(output, file);
    const fullLink = (link: PlainLink) => ({
      ...link,
      page: full(link.page),
      file: full(link.file),
    });
    const settled = await settleLeft(
      { ...place, dryRun: writesNothing },
      { written, named, taken, compiled: compiled.map(inFolder), known, kept },
      async (left, links) =>
        isAsking ? await asked(left.map(full), links.map(fullLink)) : choice === 'remove',
    );
    if (choice !== 'leave') {
      settled.changed.forEach((file) => warn(changedLine(full(file))));
      if (settled.tracked.length > 0) {
        warn(trackedLine(settled.tracked.map(full), place));
      }
    }
    if (choice === 'ask' && !isAsking) {
      settled.stay.forEach((file) => warn(stayLine(full(file))));
    }
    if (!isAsking) {
      settled.broken.forEach((link) => warn(brokenLine(fullLink(link))));
    }
    if (settled.failed.length > 0) {
      throw new Error(
        settled.failed.map(({ file, why }) => failedLine(full(file), why)).join('\n'),
      );
    }
    return settled.removed.map(full);
  };

/** Says once of each old file that the command leaves it out. */
export const saysLeftOut = (told: Told) => (file: string) => told.warn(oldLine(file));
