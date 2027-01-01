import { EXIT } from '@magicians/command-line/exit-codes';
import { productComparison } from '@magicians/config/lint/rules/product-comparison';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import manifest from '../package.json' with { type: 'json' };
import { ran as ranCli } from '../test/cli-streams.ts';
import { COMPARED_PRODUCTS } from './cli/compared-products.ts';
// The help of the whole tool loads the module of each command, so this file loads them first.
import { itemCommands, projectCommands } from './cli/compile.ts';
import { gitCommands } from './cli/git.ts';
import { graphCommands } from './cli/graph.ts';
import { grimspecCommands } from './cli/grimspec.ts';

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

/** What the bin of `grim-tools` with these arguments wrote, and its exit code, run as its bin runs it. */
async function ran(...rawArgs: string[]) {
  vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'grim-tools', ...rawArgs]);
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  vi.resetModules();
  await import('./cli.ts');
  const written = (spy: typeof out) => spy.mock.calls.map(([chunk]) => String(chunk)).join('');
  return { stdout: written(out), stderr: written(err), exit: process.exitCode };
}

describe('grim-tools', () => {
  it('prints its help on stdout, with its commands in groups', async () => {
    const { stdout, stderr, exit } = await ranCli('--help');
    expect(stdout).toMatch(
      /^grim-tools: Work with what GrimSpec keeps beside a Scrivener project\.\n\nUsage: grim-tools <command>/,
    );
    const groups = {
      item: itemCommands,
      project: projectCommands,
      graph: graphCommands,
      grimspec: grimspecCommands,
      git: gitCommands,
    };
    for (const [noun, commands] of Object.entries(groups)) {
      for (const verb of Object.keys(commands)) {
        expect(stdout).toContain(`  ${noun} ${verb} `);
      }
    }
    expect(stdout).toContain('--version   Print the version of grim-tools.');
    expect(stdout).toContain('Report a bug: https://github.com/Magicians-Trunk/grim-tools/issues');
    expect(stderr).toBe('');
    expect(exit).toBe(EXIT.done);
  });

  it.each(COMPARED_PRODUCTS)('never compares itself with %s in its help', async (product) => {
    expect((await ranCli('--help')).stdout).not.toMatch(productComparison(product));
  });

  it('needs a command: its help goes to stderr', async () => {
    const { stdout, stderr, exit } = await ranCli();
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^grim-tools needs a command\.\n\ngrim-tools: /);
    expect(exit).toBe(EXIT.usage);
  });
});

describe('the bin of grim-tools', () => {
  it("prints the package's version", async () => {
    expect(await ran('--version')).toEqual({
      stdout: `${manifest.version}\n`,
      stderr: '',
      exit: EXIT.done,
    });
  });

  it('names a command that it does not have, and exits 2', async () => {
    expect(await ran('nope')).toEqual({
      stdout: '',
      stderr: 'grim-tools has no command nope.\nRun grim-tools --help to see its commands.\n',
      exit: EXIT.usage,
    });
  });
});
