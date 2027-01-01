/**
 * `git init`, `git commit` and `git changes`: the calls that GrimSpec makes for Set Up Git, for
 * Commit, and for the mark in its window.
 */
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { printJson } from '@magicians/command-line/json';
import { goAhead, noInput, yes } from '@magicians/command-line/questions';
import { disk } from '@magicians/filesystem/disk';
import type { Identity } from '@magicians/git-repository/identity';
import * as path from 'pathe';
import { defineInputCommand, previewing, previewingInput, projectAt, tell } from 'scriv-tools/cli';
import { INSTALL_DRIVER } from 'scriv-tools/git';
import { z } from 'zod';
import { commitChanges } from '../git/commit-changes.ts';
import { ProjectGitError } from '../git/git-error.ts';
import { noGitError } from '../git/git-program.ts';
import type { NewFolderWords } from '../git/new-folder.ts';
import { uncommittedChanges } from '../git/own-changes.ts';
import type { ProjectChange } from '../git/own-changes.ts';
import { planGitSetup, setUpProjectGit } from '../git/set-up-git.ts';
import type { GitSetupPlan } from '../git/set-up-git.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import { DISK, WORDS } from './convert.ts';
import { besideInput, placeAt, projectArgs } from './opened.ts';

/** What `git init` says of what stops the move into a new folder. */
const MOVE_WORDS: NewFolderWords = {
  ...WORDS,
  alreadyThere: (given) =>
    `${given.path} is already there, and the command replaces nothing. Without --new-folder, the project stays where it is.`,
  inOne: (given) =>
    `${given.path} is in a .grimspec, which is its project folder already. Leave out --new-folder.`,
  isLink: (given) =>
    `${given.path} is a link to ${given.to}, so a move would take only the link. Give ${given.to}.`,
  scrivenerHolds: (given) =>
    `Scrivener has ${given.path} open, so the command can't move it. Close the project in Scrivener first.`,
  tracksOthers: ({ grimspec, others, name }) =>
    `${grimspec} keeps files for other projects too (${others.join(', ')}), so ${name} can't move. Leave out --new-folder.`,
  keptElsewhere: ({ grimspec, name }) =>
    `${grimspec} keeps the files of ${name} from another folder, so ${name} can't move. Leave out --new-folder.`,
};

/** The options that give git a name and an email. */
const identityArgs = {
  name: {
    type: 'string',
    valueHint: 'name',
    description:
      'The name that each commit shows. The command keeps it in the config of this repository. Git needs it where its config has none.',
  },
  email: {
    type: 'string',
    valueHint: 'address',
    description:
      'The email that each commit shows. The command keeps it in the config of this repository. Git needs it where its config has none.',
  },
} satisfies ArgsDef;

/** The input of {@link identityArgs}. */
const identityInput = {
  name: z.string().trim().min(1).optional(),
  email: z.string().trim().min(1).optional(),
};

/** Who commits, as the command line gives it: both the name and the email, or neither. */
function identityIn(given: {
  name?: string | undefined;
  email?: string | undefined;
}): Identity | undefined {
  const { name, email } = given;
  if (name !== undefined && email !== undefined) {
    return { name, email };
  }
  if (name === undefined && email === undefined) {
    return undefined;
  }
  throw new UsageError('A commit takes both a name and an email. Give --name and --email.', [
    'name',
    'email',
  ]);
}

/** Runs a call, and says which options give git the name and the email that it needs. */
async function withIdentity<Made>(call: () => Promise<Made>): Promise<Made> {
  try {
    return await call();
  } catch (failed) {
    if (failed instanceof ProjectGitError && failed.kind === 'noIdentity') {
      throw new UsageError(`${failed.message} Give --name and --email.`, ['name', 'email']);
    }
    throw failed;
  }
}

/** The place of the project that a command line names, as the disk has it. */
async function openedPlace(input: {
  project: string;
  grimspec?: string | undefined;
}): Promise<ProjectPlace> {
  const { scriv, grimspec } = await placeAt(input);
  const { dir } = await projectAt(scriv);
  return { scriv: dir, grimspec };
}

/** The changes, each on a line with what happened to it. */
const changeLines = (changes: readonly ProjectChange[]) =>
  changes.map(({ change, path: file }) => `${change.padEnd('changed'.length)}  ${file}\n`).join('');

/** The arguments of `git init`. */
const initArgs = {
  ...projectArgs,
  'new-folder': {
    type: 'boolean',
    description:
      'First move the .scriv into a new folder beside it, with its name, so that the repository holds only the project. The .grimspec that tracks it goes along.',
  },
  ...identityArgs,
  ...previewing,
  ...yes,
  ...noInput,
} satisfies ArgsDef;

/** The input of `git init`. */
const initInput = z.object({
  project: z.string(),
  ...besideInput,
  'new-folder': z.boolean().default(false),
  ...identityInput,
  ...previewingInput,
  yes: z.boolean().optional(),
  'no-input': z.boolean().optional(),
});

/** Where a `git init` puts the repository, and what to know of first. */
function initPlace({ here, move, rules }: GitSetupPlan, isNewFolder: boolean) {
  if (move === undefined) {
    throw new ProjectGitError(
      'inRepository',
      `${here} is a git repository already. To give it the rules that it lacks, run grim-tools git setup there.`,
    );
  }
  if (!isNewFolder) {
    return { folder: here, warnings: [], rules };
  }
  if ('refused' in move) {
    throw new UsageError(move.refused, ['new-folder']);
  }
  return move;
}

/** What to say where git finds no scriv-tools that runs. */
const toolWords = ({ toolMissing }: GitSetupPlan) =>
  toolMissing === undefined
    ? []
    : [
        toolMissing.kind === 'onlyLinked'
          ? `Only ${toolMissing.folder} has scriv-tools. An app that no shell started does not look there, so git stops a merge of the project in that app. Merge in a terminal instead.`
          : `Git can't merge or diff the project, because scriv-tools does not run: ${toolMissing.reason}\nUntil it runs, git stops each merge of a page that both sides changed. To fix it, ${INSTALL_DRIVER}.`,
      ];

/** Runs `git init` on its input. */
async function runInit(
  _context: CommandContext<typeof initArgs>,
  input: z.infer<typeof initInput>,
) {
  const identity = identityIn(input);
  const place = await openedPlace(input);
  const isMove = input['new-folder'];
  const plan = await planGitSetup(DISK, place, MOVE_WORDS);
  const { folder, warnings, rules } = initPlace(plan, isMove);
  const toolWarnings = toolWords(plan);
  const git = path.join(folder, '.git');
  const name = path.basename(place.scriv);
  if (input['dry-run'] === true) {
    const written = [git, ...rules.files.map((file) => path.join(folder, file.path))];
    tell({ written, removed: [], warnings: [...warnings, ...toolWarnings] }, input, {
      more: { project: isMove ? path.join(folder, name) : place.scriv },
    });
    return;
  }
  const theirs = rules.files.filter(({ isThere }) => isThere).map((file) => file.path);
  if (isMove) {
    await goAhead([...warnings, `Move ${place.scriv} into ${folder}?`].join('\n'), input);
  } else if (theirs.length > 0) {
    await goAhead(
      `Add the rules to the end of your ${theirs.join(' and ')} in ${folder}, and commit it all?`,
      input,
    );
  }
  const done = await withIdentity(() =>
    setUpProjectGit(DISK, place, {
      move: isMove,
      message: `First commit of ${name}`,
      rulesMessage: `Add the git rules for ${name}`,
      identity,
      words: MOVE_WORDS,
    }),
  );
  const files = done.rules?.files.map((file) => path.join(folder, file)) ?? [];
  const unset = done.rules?.failed.map(({ key, reason }) => `Could not set ${key}: ${reason}`);
  const leftOut = done.rules?.leftOut.map((file) => `No commit has ${file}. Commit it with git.`);
  tell(
    {
      written: done.top === undefined ? [] : [git, ...files],
      removed: [],
      warnings: [...done.warnings, ...(unset ?? []), ...(leftOut ?? []), ...toolWarnings],
    },
    input,
    {
      more: { project: done.place.scriv, committed: done.committed },
      notes: [`The project is at ${done.place.scriv}.`],
    },
  );
  if (done.stopped !== undefined) {
    throw done.stopped;
  }
}

/** The arguments of `git commit`. */
const commitArgs = {
  ...projectArgs,
  message: {
    type: 'string',
    alias: 'm',
    valueHint: 'text',
    description: 'What the commit is for.',
    required: true,
  },
  ...identityArgs,
  ...previewing,
} satisfies ArgsDef;

/** The input of `git commit`. */
const commitInput = z.object({
  project: z.string(),
  ...besideInput,
  message: z.string().trim().min(1),
  ...identityInput,
  ...previewingInput,
});

/** The changes of a project that no commit has. It stops for a project in no repository. */
async function changesOf(place: ProjectPlace) {
  const found = await uncommittedChanges(disk, place);
  if (found === undefined) {
    throw new ProjectGitError(
      'noRepository',
      `${place.scriv} is in no git repository. grim-tools git init starts one.`,
    );
  }
  if (found.missing !== undefined) {
    throw noGitError(found.missing);
  }
  return found;
}

/** What the commands say of a project that git ignores. */
const IGNORED = 'Git ignores the project, so no commit takes it.\n';

/** Runs `git commit` on its input. */
async function runCommit(
  _context: CommandContext<typeof commitArgs>,
  input: z.infer<typeof commitInput>,
) {
  const identity = identityIn(input);
  const place = await openedPlace(input);
  const { top, changes, isIgnored } = await changesOf(place);
  const dryRun = input['dry-run'] === true;
  const committed = dryRun
    ? changes
    : await withIdentity(() => commitChanges(disk, place, { message: input.message, identity }));
  if (input.json === true) {
    printJson({ dryRun, top, committed });
    return;
  }
  process.stdout.write(changeLines(committed));
  if (isIgnored) {
    process.stderr.write(IGNORED);
  }
  if (committed.length === 0) {
    process.stderr.write('The project has no changes to commit.\n');
  } else if (dryRun) {
    process.stderr.write('The command made no commit, because --dry-run was given.\n');
  }
}

/** The arguments of `git changes`. */
const changesArgs = { ...projectArgs, json: previewing.json } satisfies ArgsDef;

/** The input of `git changes`. */
const changesInput = z.object({
  project: z.string(),
  ...besideInput,
  json: previewingInput.json,
});

/** Runs `git changes` on its input. */
async function runChanges(
  _context: CommandContext<typeof changesArgs>,
  input: z.infer<typeof changesInput>,
) {
  const found = await changesOf(await openedPlace(input));
  if (input.json === true) {
    printJson(found);
    return;
  }
  process.stdout.write(changeLines(found.changes));
  if (found.isIgnored) {
    process.stderr.write(IGNORED);
  } else if (found.changes.length === 0) {
    process.stderr.write('Each change to the project has a commit.\n');
  }
}

/** The three commands, each by its verb. */
export const projectGitCommands = {
  init: defineInputCommand({
    name: 'grim-tools git init',
    meta: {
      description:
        'Start a git repository for a project that is in none, with the rules that merge and diff it with scriv-tools, and make a first commit. ' +
        'The commit has the project, .gitattributes and .gitignore, and nothing else. ' +
        'The repository goes in the .grimspec that holds the .scriv, or in the folder that the .scriv is in. ' +
        'With --new-folder, the .scriv first moves into a new folder, so the command asks first. ' +
        'It also asks before it adds lines to a .gitattributes or .gitignore file that is there. ' +
        'If the move stops, the .scriv is whole, where it was or in the new folder.',
    },
    args: initArgs,
    input: initInput,
    run: runInit,
  }),
  commit: defineInputCommand({
    name: 'grim-tools git commit',
    meta: {
      description:
        "Commit the changes to a project, and nothing else in its repository. Git runs the repository's hooks. " +
        'The changes are those of the .scriv and of its .grimspec. ' +
        'If git or a hook refuses, each file stays as it is, and the command says why.',
    },
    args: commitArgs,
    input: commitInput,
    run: runCommit,
  }),
  changes: defineInputCommand({
    name: 'grim-tools git changes',
    meta: {
      description:
        'Print each change to a project that no commit has, with its path from the top of the repository. The command changes nothing.',
    },
    args: changesArgs,
    input: changesInput,
    run: runChanges,
  }),
};
