/**
 * The whole command line of grim-tools, as its help and its errors tell it. It loads a command's
 * module, and the library under it, only when it runs that command.
 */
import { defineCommand, lazyCommands } from '@magicians/command-line/commands';
import type { Commands } from '@magicians/command-line/commands';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { runCommandLine } from '@magicians/command-line/run';
import type { GroupedTool } from '@magicians/command-line/tool';
import { EXAMPLES } from './examples.ts';
import { tellVersion } from './version.ts';

/** A command group: a noun, whose commands are the verbs for it. */
const group = (description: string, subCommands: Commands) =>
  defineCommand({ meta: { description }, subCommands });

/** grim-tools, as its help and its errors tell it. */
const tool: GroupedTool = {
  name: 'grim-tools',
  description: 'Work with what GrimSpec keeps beside a Scrivener project.',
  groups: [
    {
      title: 'Items',
      commands: {
        item: group(
          'Export, read and take in the items of the binder.',
          lazyCommands(
            { export: true, read: true, ingest: true },
            async () => (await import('./compile.ts')).itemCommands,
          ),
        ),
      },
      wholeNames: true,
    },
    {
      title: 'Projects',
      commands: {
        project: group(
          'Compile a project in the order of its compile graph, and read the compiled files back. Put a .scriv in a .grimspec, and copy it out.',
          {
            ...lazyCommands(
              { compile: true, uncompile: true },
              async () => (await import('./compile.ts')).projectCommands,
            ),
            ...lazyCommands(
              { convert: true, export: true },
              async () => (await import('./convert.ts')).convertCommands,
            ),
          },
        ),
      },
      wholeNames: true,
    },
    {
      title: 'The compile graph',
      commands: {
        graph: group(
          'Print and change the compile graph: the steps of the compile as nodes, and the wires between them.',
          lazyCommands(
            {
              show: true,
              set: true,
              bypass: true,
              script: true,
              move: true,
              remove: true,
              'add-post': true,
              'add-make-project': true,
              'add-pre': true,
              'add-ingest': true,
            },
            async () => (await import('./graph.ts')).graphCommands,
          ),
        ),
      },
      wholeNames: true,
    },
    {
      title: 'GrimSpec projects',
      commands: {
        grimspec: group(
          'Keep the edits of a copy as a proposal in a .grimspec.',
          lazyCommands(
            { propose: true },
            async () => (await import('./grimspec.ts')).grimspecCommands,
          ),
        ),
      },
      wholeNames: true,
    },
    {
      title: 'Git and this install',
      commands: {
        git: group(
          'Start a git repository for a project, commit its changes, and set up the repository for the projects of GrimSpec.',
          {
            ...lazyCommands(
              { init: true, commit: true, changes: true },
              async () => (await import('./project-git.ts')).projectGitCommands,
            ),
            ...lazyCommands(
              { setup: true, status: true },
              async () => (await import('./git.ts')).gitCommands,
            ),
          },
        ),
        ...lazyCommands({ link: true }, async () => (await import('./link.ts')).linkCommands),
      },
      wholeNames: true,
    },
  ],
  bugs: 'https://github.com/Magicians-Trunk/grim-tools/issues',
  examples: EXAMPLES,
  errors: async () => (await import('./tool-errors.ts')).toolErrors,
  tellVersion,
};

/**
 * Runs the command line `rawArgs`: the version, a command's help, or the command. It gives back the
 * exit code, which only the bin sets.
 */
export const runCli = (rawArgs: readonly string[]): Promise<ExitCode> =>
  runCommandLine(tool, rawArgs);
