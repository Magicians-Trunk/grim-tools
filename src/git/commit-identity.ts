/** Who the commits of a project are by: what git has for its repository, and what a person gives. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import type { FsCalls, Repository } from '@magicians/git-repository';
import { readConfig } from '@magicians/git-repository/config';
import { identitiesOf } from '@magicians/git-repository/identity';
import type { Identity } from '@magicians/git-repository/identity';
import * as path from 'pathe';
import { ProjectGitError } from './git-error.ts';
import { runGit } from './git-program.ts';

/** A repository that a folder is to get, as far as the read of its config needs one. */
export function repositoryToBe(files: FileCalls, folder: string): Repository {
  const gitdir = path.join(folder, '.git');
  const calls: FsCalls = Object.create(files, {
    realpath: { value: async () => gitdir },
  });
  return { top: folder, inside: '', gitdir, common: gitdir, fs: { promises: calls }, cache: {} };
}

/** Whether git has a name and an email for the commits of a repository. */
export async function hasIdentity(repository: Repository): Promise<boolean> {
  const config = await readConfig(repository);
  try {
    identitiesOf(config);
    return true;
  } catch {
    return false;
  }
}

/** Stops where a commit has no name or no email, and the person gave none. */
export async function refuseNoIdentity(repository: Repository, given: Identity | undefined) {
  if (given === undefined && !(await hasIdentity(repository))) {
    throw new ProjectGitError(
      'noIdentity',
      'Git has no name and email for the commits of this repository.',
    );
  }
}

/** Keeps a name and an email in a repository's own config, for its commits alone. */
export async function keepIdentity({ top }: Repository, { name, email }: Identity): Promise<void> {
  for (const [key, value] of [
    ['user.name', name],
    ['user.email', email],
  ] as const) {
    const { ok, err } = await runGit(top, ['config', '--local', key, value]);
    if (!ok) {
      throw new ProjectGitError('refused', `Git did not keep ${key}: ${err}`, err);
    }
  }
}
