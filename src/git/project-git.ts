/**
 * The git of a project, for the desktop and the command line: Set Up Git, the commit of a project's
 * own changes, and which of its changes no commit has. It runs on Node alone, since a commit runs the
 * git program.
 */
export { ProjectGitError } from './git-error.ts';
export type { ConflictChange, GitOperation, GitStop, PagesInConflict } from './git-error.ts';
export { gitMissing, installAppleTools } from './git-program.ts';
export { uncommittedChanges } from './own-changes.ts';
export type { ProjectChange, ProjectInGit } from './own-changes.ts';
export { commitChanges, commitNeeds } from './commit-changes.ts';
export type { CommitAsked, CommitNeeds } from './commit-changes.ts';
export { planGitSetup, setUpProjectGit } from './set-up-git.ts';
export type { GitSetUp, GitSetupAsked, GitSetupPlan } from './set-up-git.ts';
export type { GitRulesMade } from './git-rules.ts';
export type { DriverProblem } from 'scriv-tools/git';
export type { NewFolderWords } from './new-folder.ts';
export { ConvertError } from '../convert/convert-words.ts';
