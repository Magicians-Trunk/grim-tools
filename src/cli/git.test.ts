import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { initRepo } from '@magicians/test-utils/disk-repos';
import { disk } from '@magicians/filesystem/disk';
import { isIgnored } from 'isomorphic-git';
import { setUpGit } from 'scriv-tools/git';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ran, stdout } from '../../test/cli-streams.ts';
import { newFolder } from '../../test/disk-project.ts';
import { savingIgnoreRule } from '../grimspec/ignore-rules.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

// The check of the drivers and the hooks runs programs, and each run here works.
vi.mock('@magicians/git-repository/program', () => ({
  runProgram: () => Promise.resolve({ ok: true, out: 'git version 2.54.0\n', err: '' }),
}));

/** The current test's repository, which each command runs in. */
let repo: string;

beforeEach(async () => {
  repo = newFolder();
  await initRepo(repo);
  vi.spyOn(process, 'cwd').mockReturnValue(repo);
});

/** The `.gitignore` of the repository. */
const ignores = () => fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');

/** The line of scriv-tools' own temporary files. */
const SCRIV_TOOLS_LINE = '**/*.scriv.*.scriv-tools-writing';

/** The comment over the lines, which names the tool that wrote them. */
const commentOf = (tool: string) =>
  `# What tools leave beside Scrivener projects that no commit needs: see ${tool} git status.`;

describe('git setup', () => {
  it("writes GrimSpec's line and that of scriv-tools, and then has nothing to write", async () => {
    const { exit, stdout: told } = await ran('git', 'setup', '--yes');
    expect(exit).toBe(EXIT.done);
    expect(told).toContain(`  ${savingIgnoreRule.line}\n      ${savingIgnoreRule.what}\n`);
    expect(told).toContain(`  ${commentOf('grim-tools')}\n`);
    const written = `${commentOf('grim-tools')}\n${savingIgnoreRule.line}\n${SCRIV_TOOLS_LINE}\n`;
    expect(ignores()).toBe(written);
    expect(await stdout('git', 'setup', '--yes')).toBe(
      'Nothing to write: all rules and keys that grim-tools needs are already set.\n',
    );
    expect(ignores()).toBe(written);
  });

  it("ignores what GrimSpec leaves beside any .scriv, and nothing else's", async () => {
    await ran('git', 'setup', '--yes');
    const temporary = [
      'p.scriv.0f1e2d3c4b5a6978.grimspec-saving.tmp',
      'docs/p.scriv.1a2b3c4d5e6f7081.grimspec-saving.tmp',
    ];
    const others = [
      'notes.grimspec-saving.tmp',
      'p.scriv/Files/a.rtf',
      'p.scriv/x.tmp',
      'p.scriv/p.scrivx.grimspec-saving.tmp',
    ];
    const ignored = await Promise.all(
      [...temporary, ...others].map((filepath) =>
        isIgnored({ fs: { promises: disk }, dir: repo, filepath }),
      ),
    );
    expect(ignored).toEqual([true, true, false, false, false, false]);
  });

  it("adds GrimSpec's line alone after the setup of scriv-tools", async () => {
    await setUpGit(repo);
    const before = ignores();
    expect(before).toBe(`${commentOf('scriv-tools')}\n${SCRIV_TOOLS_LINE}\n`);
    await ran('git', 'setup', '--yes');
    expect(ignores()).toBe(`${before}${commentOf('grim-tools')}\n${savingIgnoreRule.line}\n`);
  });

  it('keeps its lines when the setup of scriv-tools runs after it, which writes nothing', async () => {
    await ran('git', 'setup', '--yes');
    const before = ignores();
    expect(await setUpGit(repo)).toEqual({ replaced: [], keys: [], failed: [] });
    expect(ignores()).toBe(before);
  });
});

describe('git status', () => {
  it("names GrimSpec's line as absent where only scriv-tools set the repository up", async () => {
    await setUpGit(repo);
    const { exit, stdout: told, stderr } = await ran('git', 'status');
    expect(exit).toBe(EXIT.difference);
    expect(told).toContain(`  absent   ${savingIgnoreRule.line}\n  ok       ${SCRIV_TOOLS_LINE}\n`);
    expect(stderr).toBe(
      'The repository is not set up. Run grim-tools git setup to write what is absent.\n',
    );
  });

  it('is ready after its setup', async () => {
    await ran('git', 'setup', '--yes');
    expect(JSON.parse(await stdout('git', 'status', '--json'))).toMatchObject({
      ready: true,
      ignores: [{ state: 'present' }, { state: 'present' }],
    });
  });
});
