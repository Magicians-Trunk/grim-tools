/**
 * `project convert` and `project export`: a `.scriv` put in a `.grimspec` of its own, and a copy of
 * the `.scriv` alone, by the calls that GrimSpec makes for its two menu items.
 */
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import { goAhead, noInput, yes } from '@magicians/command-line/questions';
import { disk } from '@magicians/filesystem/disk';
import * as path from 'pathe';
import { syncFolderAsync } from 'scriv-tools';
import {
  defineInputCommand,
  pathInput,
  previewing,
  previewingInput,
  projectAt,
  tell,
  writeOnDisk,
} from 'scriv-tools/cli';
import { z } from 'zod';
import type { ConvertFiles } from '../convert/convert-files.ts';
import { checkConvert } from '../convert/check-convert.ts';
import type { ConvertAsked, ConvertPlan } from '../convert/check-convert.ts';
import { convertScriv } from '../convert/convert-scriv.ts';
import type { Converted } from '../convert/convert-scriv.ts';
import { ConvertError } from '../convert/convert-words.ts';
import type { ConvertWords } from '../convert/convert-words.ts';
import { checkExport, exportScriv } from '../convert/export-scriv.ts';
import { trackersBeside } from '../convert/tracked-beside.ts';
import { grimspecAround, isGrimSpecFolder } from '../grimspec/grimspec-format.ts';
import { ScrivListFileError } from '../grimspec/track-scriv.ts';
import { besideInput, placeAt, projectArgs } from './opened.ts';
import { personStop } from './person-stop.ts';

/** The text of a file that is not there: none. Any other failure of a read stops the command. */
function noTextIfMissing(failed: unknown): string {
  if (Reflect.get(Object(failed), 'code') === 'ENOENT') {
    return '';
  }
  throw failed;
}

/** The disk, as a convert and an export work on it. */
export const DISK: ConvertFiles = {
  files: disk,
  paths: path,
  async changeWhole(file, change) {
    const changed = change(await disk.readFile(file, 'utf8').catch(noTextIfMissing));
    if (changed !== undefined) {
      await writeOnDisk(file, changed);
    }
  },
  fullPaths: true,
  sync: (file) => syncFolderAsync(disk, file),
  movesByCopy: false,
};

/** What the commands say of what stops them. */
export const WORDS: ConvertWords = {
  alreadyThere: ({ name, path: there }) =>
    `${there} is already there, and the command replaces nothing.${
      isGrimSpecFolder(name)
        ? ' If it is a .grimspec that tracks the .scriv, give it with --grimspec.'
        : ''
    }`,
  inOne: (given) => `${given.path} is in a .grimspec already.`,
  isLink: (given) =>
    `${given.path} is a link to ${given.to}, so a move would take only the link. Convert ${given.to}, or give --copy.`,
  scrivenerHolds: (given) =>
    `Scrivener has ${given.path} open, so the command can't move it. Close the project in Scrivener first, or give --copy.`,
  tracksOthers: ({ grimspec, others, name }) =>
    `${grimspec} tracks other projects too (${others.join(', ')}), so it can't hold ${name}.`,
  intoItself: ({ copy, path: root }) =>
    `${copy} is in ${root}, the project that it copies. Give a different --output.`,
  intoGrimspec: ({ copy, grimspec }) =>
    `${copy} is in ${grimspec}, and a .grimspec holds one project. Give a different --output.`,
  holdsProject: ({ grimspec, projects }) =>
    `${grimspec} holds a project of its own (${projects.join(', ')}), so its files belong to that project. Give a .grimspec that holds no .scriv.`,
  holdsLink: ({ path: link, to }) =>
    `${link} is a link to ${to}, which is no file, and a copy takes only files. Put what the link leads to in its place.`,
  linkLeaves: ({ path: link, to, folder }) =>
    `${link} is a link that leads out of ${folder}, to ${to}, so the command copied nothing. Remove the link, or put the file itself in its place.`,
  notBack: ({ failed, path: now }) =>
    `${failed instanceof Error ? failed.message : String(failed)}\nThe command could not take back each change that it made. The .scriv is at ${now} now.`,
  linkBreaks: ({ path: link, to }) =>
    `${link} is a link to ${to}, by a path that the move breaks. Make the link again after.`,
  staysBehind: ({ path: old }) =>
    `The command could not remove ${old}. The new .grimspec has a copy of it. Delete the old one if you do not need it.`,
  leftBehind: ({ path: left }) =>
    `${left} is from another convert, which stopped or still runs. If none runs, look at what is in it, then delete it.`,
};

/** The option that each reason is about, for those that a different command line corrects. */
const ABOUT: Partial<Record<ConvertError['kind'], string>> = {
  inOne: 'project',
  isLink: 'project',
  tracksOthers: 'grimspec',
  holdsProject: 'grimspec',
  intoGrimspec: 'output',
  intoItself: 'output',
};

/** Runs a call, and tells what stops it as the command line tells its errors. */
async function told<Made>(call: () => Promise<Made>, takes: string): Promise<Made> {
  try {
    return await call();
  } catch (failed) {
    if (failed instanceof ScrivListFileError) {
      throw failed.cause;
    }
    if (failed instanceof ConvertError) {
      const about = ABOUT[failed.kind];
      if (failed.kind === 'alreadyThere') {
        throw new UsageError(failed.message, [takes], EXIT.alreadyThere);
      }
      if (about !== undefined) {
        throw new UsageError(failed.message, [about]);
      }
    }
    throw failed;
  }
}

/** Runs a call that a person's Ctrl+C stops between two files, once it took its changes back. */
async function stoppable<Made>(call: (stop: AbortSignal) => Promise<Made>): Promise<Made> {
  const person = personStop();
  person.listen();
  try {
    return await call(person.stop);
  } catch (failed) {
    if (person.stop.aborted && failed === person.stop.reason) {
      throw new ConvertError(
        'stopped',
        'You stopped the command. It took back each change that it made.',
      );
    }
    throw failed;
  } finally {
    person.leave();
  }
}

/** The arguments of `project convert`. */
const convertArgs = {
  ...projectArgs,
  copy: {
    type: 'boolean',
    description:
      'Put a copy of the .scriv in the .grimspec, and leave the .scriv where it is. The command then asks nothing.',
  },
  ...previewing,
  ...yes,
  ...noInput,
} satisfies ArgsDef;

/** The input of `project convert`. */
const convertInput = z.object({
  project: z.string(),
  ...besideInput,
  copy: z.boolean().optional(),
  ...previewingInput,
  yes: z.boolean().optional(),
  'no-input': z.boolean().optional(),
});

/** What the command says of a convert besides its paths. */
const convertNotes = ({ grimspec, git }: ConvertPlan, dryRun: boolean) =>
  git ? [`${grimspec} ${dryRun ? 'would get' : 'has'} a git repository of its own.`] : [];

/** The question before a move: what to know of first, then what goes with the `.scriv`. */
function moveQuestion(root: string, { grimspec, inside, leaves }: ConvertPlan, warnings: string[]) {
  const along = leaves.filter((left) => left !== root);
  return [
    ...warnings,
    ...(along.length > 0 ? ['These go into the new .grimspec too:', ...along] : []),
    `Move ${root} into ${grimspec}? Its new place is then ${inside}.`,
  ].join('\n');
}

/** Runs `project convert` on its input. */
async function runConvert(
  _context: CommandContext<typeof convertArgs>,
  input: z.infer<typeof convertInput>,
) {
  const place = await placeAt(input);
  const { dir: root } = await projectAt(place.scriv);
  // The .grimspec around the .scriv is no .grimspec beside it, and stops the convert.
  const beside = grimspecAround([root]) === undefined ? place.grimspec : undefined;
  const way = input.copy === true ? 'copy' : 'wrap';
  const asked: ConvertAsked = { root, way, beside, words: WORDS };
  const plan = await told(() => checkConvert(DISK, asked), 'project');
  const untaken = (beside === undefined ? await trackersBeside(DISK, root) : []).map(
    (tracker) =>
      `${tracker} keeps files for ${root}, and this convert leaves them there. To take them along, give --grimspec ${tracker}.`,
  );
  const dryRun = input['dry-run'] === true;
  let done: Converted = { inside: plan.inside, removed: plan.leaves, warnings: plan.warnings };
  if (!dryRun) {
    if (way === 'wrap') {
      await goAhead(moveQuestion(root, plan, [...untaken, ...plan.warnings]), input);
    }
    done = await stoppable((stop) => told(() => convertScriv(DISK, { ...asked, stop }), 'project'));
  }
  const { inside, removed, warnings } = done;
  tell({ written: [inside], removed, warnings: [...untaken, ...warnings] }, input, {
    more: { grimspec: plan.grimspec, git: plan.git },
    notes: convertNotes(plan, dryRun),
  });
}

/** The arguments of `project export`. */
const exportArgs = {
  ...projectArgs,
  output: {
    type: 'string',
    alias: 'o',
    valueHint: 'path',
    description:
      'The new .scriv folder for the copy. A name with no .scriv gets it. Nothing can be there yet.',
    required: true,
  },
  ...previewing,
} satisfies ArgsDef;

/** The input of `project export`. */
const exportInput = z.object({
  project: z.string(),
  ...besideInput,
  output: pathInput,
  ...previewingInput,
});

/** Runs `project export` on its input. */
async function runExport(
  _context: CommandContext<typeof exportArgs>,
  input: z.infer<typeof exportInput>,
) {
  const { scriv, grimspec: beside } = await placeAt(input);
  const { dir: root } = await projectAt(scriv);
  const asked = { root, beside, to: path.resolve(input.output), words: WORDS };
  const copy = await told(
    () =>
      input['dry-run'] === true
        ? checkExport(DISK, asked)
        : stoppable((stop) => exportScriv(DISK, { ...asked, stop })),
    'output',
  );
  tell({ written: [copy], removed: [], warnings: [] }, input);
}

/** The two commands, each by its verb. */
export const convertCommands = {
  convert: defineInputCommand({
    name: 'grim-tools project convert',
    meta: {
      description:
        'Put a .scriv in a new .grimspec beside it, with the same name, and print its new place. ' +
        'The .scriv moves, so the command asks first. With --copy, it stays, and a copy goes in the .grimspec. ' +
        'A .grimspec in no git repository gets one of its own. ' +
        'With --grimspec, the files that this .grimspec keeps for the .scriv go into the new one. If other .scriv files share them, the command copies them. ' +
        'The command replaces nothing. If it stops, it takes back each change, and the .scriv is where it was. ' +
        'It does not move a .scriv that Scrivener has open.',
    },
    args: convertArgs,
    input: convertInput,
    run: runConvert,
  }),
  export: defineInputCommand({
    name: 'grim-tools project export',
    meta: {
      description:
        'Write a copy of the .scriv alone to a new folder, and print its path. ' +
        'The copy has nothing that the .grimspec keeps, so Scrivener opens it as a project of its own. ' +
        'The project does not change. The command replaces nothing. If it stops, no part of the copy stays.',
    },
    args: exportArgs,
    input: exportInput,
    run: runExport,
  }),
};
