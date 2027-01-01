/**
 * The rules with which git merges and diffs a Scrivener project by scriv-tools, as each Set Up Git
 * writes them: GrimSpec's, `git init` and `git setup`. scriv-tools holds the rules and their write.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { openRepository } from '@magicians/git-repository';
import { gitEnvironment } from '@magicians/git-repository/environment';
import { toolEnvironment } from '@magicians/git-repository/tool-path';
import * as path from 'pathe';
import { driverMissing, setUpGit } from 'scriv-tools/git';
import type { DriverProblem, SetupTool } from 'scriv-tools/git';
import { savingIgnoreRule } from '../grimspec/ignore-rules.ts';

/** grim-tools, with the `.gitignore` line that GrimSpec needs besides those of scriv-tools. */
export const GRIM_TOOLS: SetupTool = { name: 'grim-tools', ignores: [savingIgnoreRule] };

/** What a setup wrote of the rules. */
export interface GitRulesMade {
  /** The files that it wrote, by their paths from the top of the repository. */
  files: string[];
  /** The keys that it set in the git config of the clone. */
  keys: string[];
  /** The keys that it could not set, each with the reason. */
  failed: {
    /** The key, such as `merge.scrivx.driver`. */
    key: string;
    /** What git said when it refused the key. */
    reason: string;
  }[];
  /**
   * The files that no commit has as it wrote them: each had changes of the person's, git ignores it, or
   * the commit stopped.
   */
  leftOut: string[];
}

/**
 * Writes the rules in the repository that a folder is in.
 *
 * @param files - The computer's disk.
 * @param folder - The folder.
 * @param project - The project's `.scriv`, by its path from the top of the repository.
 * @param replace - Whether to replace each line and key that has another value.
 */
export async function writeRules(
  files: FileCalls,
  folder: string,
  project: string,
  replace: boolean,
): Promise<GitRulesMade> {
  const { attributes, ignores, replaced, keys, failed } = await setUpGit(folder, {
    replace,
    project,
    tool: GRIM_TOOLS,
  });
  const { top } = (await openRepository(folder, files))!;
  const written = [...replaced, attributes, ignores].filter((file) => file !== undefined);
  return {
    files: [...new Set(written)].map((file) => path.relative(top, file)),
    keys: keys.map(({ key }) => key),
    failed: failed.map(({ key: { key }, reason }) => ({ key, reason })),
    leftOut: [],
  };
}

/** What stops git from a run of scriv-tools in a folder, if anything does. */
export const toolMissing = async (folder: string): Promise<DriverProblem | undefined> =>
  driverMissing(folder, await toolEnvironment(gitEnvironment()));
