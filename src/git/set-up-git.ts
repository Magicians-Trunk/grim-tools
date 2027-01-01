/**
 * Set Up Git: a project that is in no git repository gets one, in a new project folder of its own or
 * in the folder where it is, with the rules for its merges and a first commit. One that is in a
 * repository gets the rules that it lacks, and a commit of them.
 */
import type { Identity } from '@magicians/git-repository/identity';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { at as inRepository, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { currentBranch } from 'isomorphic-git';
import * as path from 'pathe';
import { gitSetupNeeds, isProjectTop } from 'scriv-tools/git';
import type { DriverProblem, GitSetupNeeds } from 'scriv-tools/git';
import { grimspecAround } from '../grimspec/grimspec-format.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import type { ConvertFiles } from '../convert/convert-files.ts';
import { ConvertError } from '../convert/convert-words.ts';
import { giveRepository } from '../convert/own-repository.ts';
import { newRun } from '../convert/run-names.ts';
import { hasIdentity, refuseNoIdentity, repositoryToBe } from './commit-identity.ts';
import { commitChanges, commitFiles } from './commit-changes.ts';
import { ProjectGitError } from './git-error.ts';
import { refuseUnderWay } from './git-operation.ts';
import { gitMissing, refuseNoGit } from './git-program.ts';
import { GRIM_TOOLS, toolMissing, writeRules } from './git-rules.ts';
import type { GitRulesMade } from './git-rules.ts';
import { moveToNewFolder, planNewFolder } from './new-folder.ts';
import type { NewFolderWords } from './new-folder.ts';
import { filesInGit } from './own-changes.ts';
import type { ProjectChange } from './own-changes.ts';

/** What Set Up Git can do for a project, and what it needs first. */
export interface GitSetupPlan {
  /** The folder with the repository, or the one that gets it where the project stays. */
  here: string;
  /** The rules that the repository there lacks. */
  rules: GitSetupNeeds;
  /**
   * The new project folder that a move makes, with the rules that it gets, or why the project can't
   * move. None for a project that is in a repository, which stays where it is.
   */
  move:
    | {
        /** The full path of the new folder. */
        folder: string;
        /** What to tell the person before the move. */
        warnings: string[];
        /** The rules that the repository in the new folder gets. */
        rules: GitSetupNeeds;
      }
    | {
        /** Why the project can't move, as a sentence for the person. */
        refused: string;
      }
    | undefined;
  /**
   * What stops git from a run of scriv-tools, which merges and diffs the project, if anything does.
   * Nobody knows it where the computer runs no git.
   */
  toolMissing: DriverProblem | undefined;
  /** Why the computer runs no git, if it runs none. */
  missing: 'noAppleTools' | 'noGit' | undefined;
  /** Whether git has no name or no email for the commit that Set Up Git makes. */
  needsIdentity: boolean;
  /** Whether the repository there is on no branch, so that the commit of its rules is on none. */
  isDetached: boolean;
  /**
   * Whether the project is the top of its repository, where git's rules match no path of it. Then there
   * is nothing to set up.
   */
  isTop: boolean;
}

/** How a person wants git set up. */
export interface GitSetupAsked {
  /** Whether the project moves into a new project folder first. One in a repository never does. */
  move: boolean;
  /** Whether to replace each line and key that has another value than the rules. */
  replace?: boolean | undefined;
  /** The message of the first commit. */
  message: string;
  /** The message of the commit that gives a repository its rules. */
  rulesMessage: string;
  /** The name and email for the repository's own config, where git has none. */
  identity?: Identity | undefined;
  /** The words for what stops the move. */
  words: NewFolderWords;
  /** Stops git as it makes the first commit, once it aborts. The move and the repository stay. */
  signal?: AbortSignal | undefined;
}

/** What Set Up Git made. */
export interface GitSetUp {
  /** Where the project is now. */
  place: ProjectPlace;
  /** The folder that holds the `.git` folder, if it got one. */
  top: string | undefined;
  /** What the commit has. */
  committed: ProjectChange[];
  /** What it wrote of the rules, if it came that far. */
  rules: GitRulesMade | undefined;
  /** What the person should know of, in the caller's words. */
  warnings: string[];
  /**
   * What stopped it once the project had moved, or had its repository or its rules. Each stays, so
   * the caller goes on in the project where it is now.
   */
  stopped: unknown;
}

/** The folder that gets the repository of a project that stays: the `.grimspec` around it, or its own. */
const folderOf = ({ paths }: ConvertFiles, { scriv }: ProjectPlace) =>
  grimspecAround([scriv], paths) ?? paths.dirname(scriv);

/** The rules that a folder lacks for a project in it, which is to get a repository. */
const rulesToBe = (files: FileCalls, folder: string, project: string) =>
  gitSetupNeeds(repositoryToBe(files, folder), GRIM_TOOLS, project);

/** Stops where a file of the rules is a link. */
function refuseLinks({ links }: GitSetupNeeds) {
  if (links.length > 0) {
    const files = links.join(', ');
    throw new ProjectGitError(
      'linkedRules',
      `Git follows no link for its rules, and ${files} is one. Put a file in its place first.`,
      files,
    );
  }
}

/** Stops where the project is the top of its repository, as the rules match no path there. */
function refuseTop(repository: Repository) {
  if (isProjectTop(repository)) {
    throw new ProjectGitError(
      'projectIsTop',
      `${repository.top} is a git repository itself, so git finds no .scriv folder in it to give the merge rules to. Make the repository in the folder that holds the .scriv.`,
    );
  }
}

/** Why a move can't be, in the caller's words. Any other failure stays one. */
function refusedMove(failed: unknown) {
  if (failed instanceof ConvertError) {
    return { refused: failed.message };
  }
  throw failed;
}

/** The plan for a project that is the top of its repository, which gets no rules. */
const planNothing = (here: string): GitSetupPlan => ({
  here,
  rules: { files: [], keys: [], differs: [], replaces: [], links: [], isSetUp: false },
  move: undefined,
  toolMissing: undefined,
  missing: undefined,
  needsIdentity: false,
  isDetached: false,
  isTop: true,
});

/** What Set Up Git can do for a project that is in a repository. */
async function planRules(files: FileCalls, repository: Repository): Promise<GitSetupPlan> {
  if (isProjectTop(repository)) {
    return planNothing(repository.top);
  }
  const rules = await gitSetupNeeds(repository, GRIM_TOOLS, repository.inside);
  const isCommit = rules.files.length + rules.replaces.length > 0;
  const missing = await gitMissing(files);
  return {
    here: repository.top,
    rules,
    move: undefined,
    toolMissing: missing === undefined ? await toolMissing(repository.top) : undefined,
    missing: isCommit ? missing : undefined,
    needsIdentity: isCommit && !(await hasIdentity(repository)),
    isDetached: (await currentBranch(inRepository(repository))) === undefined,
    isTop: false,
  };
}

/**
 * Says where Set Up Git would put the repository of a project, which rules it would write, and what
 * it needs. It writes nothing.
 *
 * @param at - Where the project is.
 * @param place - The project, and the `.grimspec` that keeps its files.
 * @param words - The words for what stops the move.
 */
export async function planGitSetup(
  at: ConvertFiles,
  place: ProjectPlace,
  words: NewFolderWords,
): Promise<GitSetupPlan> {
  const repository = await openRepository(place.scriv, at.files);
  if (repository !== undefined) {
    return planRules(at.files, repository);
  }
  const here = folderOf(at, place);
  const missing = await gitMissing(at.files);
  return {
    here,
    rules: await rulesToBe(at.files, here, path.relative(here, place.scriv)),
    move: await planNewFolder(at, place, words).then(
      async ({ folder, warnings }) => ({
        folder,
        warnings,
        rules: await rulesToBe(at.files, folder, path.basename(place.scriv)),
      }),
      refusedMove,
    ),
    toolMissing: missing === undefined ? await toolMissing(here) : undefined,
    missing,
    needsIdentity: !(await hasIdentity(repositoryToBe(at.files, here))),
    isDetached: false,
    isTop: false,
  };
}

const pathsOf = (changes: readonly ProjectChange[]) => changes.map((file) => file.path);

/** Those of some files that others lack. Git can give a name with its accents composed. */
function notIn(others: readonly string[], files: readonly string[]): string[] {
  const has = new Set(others.map((file) => file.normalize()));
  return files.filter((file) => !has.has(file.normalize()));
}

/** Gives a project's repository the rules that it lacks, and commits the files that it wrote. */
async function giveRules(
  files: FileCalls,
  place: ProjectPlace,
  repository: Repository,
  { replace = false, rulesMessage: message, identity, signal }: GitSetupAsked,
): Promise<GitSetUp> {
  refuseTop(repository);
  const needs = await gitSetupNeeds(repository, GRIM_TOOLS, repository.inside);
  refuseLinks(needs);
  const writes = new Set([
    ...needs.files.map((file) => file.path),
    ...(replace ? needs.replaces : []),
  ]);
  if (writes.size > 0) {
    await refuseNoGit(files);
    await refuseUnderWay(files, repository);
    await refuseNoIdentity(repository, identity);
  }
  const own = writes.size > 0 ? await filesInGit(repository, [...writes]) : undefined;
  const edited = [...pathsOf(own?.changes ?? []), ...(own?.staged ?? [])];
  const rules = await writeRules(files, repository.top, repository.inside, replace);
  const done = { place, top: repository.top, warnings: [] };
  const paths = notIn(edited, rules.files);
  return commitFiles(repository, paths, { message, identity, signal }).then(
    (committed) => ({
      ...done,
      rules: { ...rules, leftOut: notIn(pathsOf(committed), rules.files) },
      committed,
      stopped: undefined,
    }),
    (stopped: unknown) => ({
      ...done,
      rules: { ...rules, leftOut: rules.files },
      committed: [],
      stopped,
    }),
  );
}

/**
 * Sets up git for a project: moves it into a new project folder where the person wants that, starts
 * the repository, writes the rules, and commits the project and the rules, and nothing else. A
 * project that is in a repository gets the rules that it lacks, and a commit of them alone. A file
 * with changes that no commit has, also one that is only staged, stays out of that commit.
 *
 * @param at - Where the project is.
 * @param place - The project, and the `.grimspec` that keeps its files.
 * @param asked - How the person wants it.
 * @returns Where the project is now, and what stopped it part way, if anything did.
 * @throws {@link ProjectGitError} When git is missing, has no name and email, or is in the middle of
 *   something in the repository, when a file of the rules is a link, or when the project is the top of
 *   its repository. Nothing changed then.
 * @throws {@link ConvertError} As `moveToNewFolder`.
 */
export async function setUpProjectGit(
  at: ConvertFiles,
  place: ProjectPlace,
  asked: GitSetupAsked,
): Promise<GitSetUp> {
  const { move, replace = false, message, identity, words, signal } = asked;
  const repository = await openRepository(place.scriv, at.files);
  if (repository !== undefined) {
    return giveRules(at.files, place, repository, asked);
  }
  await refuseNoGit(at.files);
  await refuseNoIdentity(repositoryToBe(at.files, folderOf(at, place)), identity);
  if (!move) {
    const here = folderOf(at, place);
    refuseLinks(await rulesToBe(at.files, here, path.relative(here, place.scriv)));
  }
  const done: GitSetUp = {
    place,
    top: undefined,
    committed: [],
    rules: undefined,
    warnings: [],
    stopped: undefined,
  };
  if (move) {
    const { scriv, grimspec, warnings } = await moveToNewFolder(at, place, words);
    Object.assign(done, { place: { scriv, grimspec }, warnings });
  }
  try {
    const top = folderOf(at, done.place);
    await giveRepository(at, top, newRun());
    done.top = top;
    const project = path.relative(top, done.place.scriv);
    done.rules = await writeRules(at.files, top, project, replace);
    const besides = done.rules.files;
    done.committed = await commitChanges(at.files, done.place, {
      message,
      identity,
      signal,
      besides,
    });
    done.rules.leftOut = notIn(pathsOf(done.committed), besides);
  } catch (failed) {
    if (!move && done.top === undefined) {
      throw failed;
    }
    done.stopped = failed;
    if (done.rules !== undefined) {
      done.rules.leftOut = done.rules.files;
    }
  }
  return done;
}
