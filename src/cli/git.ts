/**
 * `git setup` and `git status`: scriv-tools' own commands, given the `.gitignore` line that GrimSpec
 * needs besides those of scriv-tools.
 */
import {
  defineInputCommand,
  gitSetup,
  gitSetupArgs,
  gitSetupInput,
  gitStatus,
  gitStatusArgs,
  gitStatusInput,
  runGitSetup,
  runGitStatus,
} from 'scriv-tools/cli';
import { GRIM_TOOLS } from '../git/git-rules.ts';

/** The commands on a git repository. */
export const gitCommands = {
  setup: defineInputCommand({
    name: 'grim-tools git setup',
    meta: {
      description: gitSetup(
        'scriv-tools and GrimSpec leave beside a .scriv folder that no commit needs: their temporary files',
      ),
    },
    args: gitSetupArgs,
    input: gitSetupInput,
    run: (_context, args) => runGitSetup(args, GRIM_TOOLS),
  }),
  status: defineInputCommand({
    name: 'grim-tools git status',
    meta: { description: gitStatus('scriv-tools and GrimSpec need') },
    args: gitStatusArgs,
    input: gitStatusInput,
    run: (_context, args) => runGitStatus(args, GRIM_TOOLS),
  }),
};
