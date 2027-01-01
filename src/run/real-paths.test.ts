import { memoryFiles, textBytes } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { realPathFaults, refuseCall, refuseRealPaths } from './real-paths.ts';
import type { ToolNode } from './tool-nodes.ts';
import type { ToolCall } from './tools.ts';

/** The run's own folder, in the `.grimspec` beside the output. */
const OWN = '/repo/Book.grimspec/uncompile/1';

const PLACES = {
  output: '/repo/docs',
  outputFolder: '/repo/docs',
  project: '/repo/Book.scriv',
  grimspec: '/repo/Book.grimspec',
  folder: {
    own: OWN,
    output: `${OWN}/output`,
    project: `${OWN}/project/Book.scriv`,
    grimspec: `${OWN}/grimspec`,
  },
};

type Settings = ToolNode['settings'];

/** The settings of a tool, with these changes. */
const tool = (changed: Partial<Settings>): Settings => ({
  tool: '/bin/tool',
  arguments: [],
  environment: {},
  shell: false,
  ...changed,
});

/** The files of a repository. */
const repo = () =>
  memoryFiles([
    ['/repo/docs/a.md', textBytes('')],
    ['/repo/src/b.ts', textBytes('')],
  ]);

/** The repository, with `/link` as a link to it, which the files in memory can't hold. */
function linked() {
  const files = repo();
  const realpath = files.promises.realpath.bind(files.promises);
  vi.spyOn(files.promises, 'realpath').mockImplementation((at) =>
    realpath(at.replace(/^\/link/, '/repo')),
  );
  return files;
}

/** Checks one node, where the output is at `/repo/docs`. */
const checked = (changed: Partial<Settings>, places = PLACES, files = repo()) =>
  refuseRealPaths([{ id: 'a', settings: tool(changed) }], places, files.promises);

describe('refuseRealPaths', () => {
  it.each<[string, Partial<Settings>]>([
    ['its folder is the output folder', { folder: '/repo/docs' }],
    ['its folder is in it', { folder: '/repo/docs/guide/' }],
    ['an argument is a file in it', { arguments: ['/repo/docs/a.md'] }],
    ['an argument holds it after an option', { arguments: ['--out=/repo/docs'] }],
    ['an argument holds it straight after an option', { arguments: ['-o/repo/docs'] }],
    ['a command line holds it', { shell: true, arguments: ["x > '/repo/docs/a.md'"] }],
    ['a redirect touches it', { shell: true, arguments: ['x >/repo/docs/a.md'] }],
    ['an environment variable holds it', { environment: { OUT: '/repo/docs' } }],
    ['an argument is a folder around it', { arguments: ['--write', '/repo'] }],
    ['an argument is the root folder', { arguments: ['/'] }],
    ['a relative argument leads around it', { folder: '/repo', arguments: ['--write', '.'] }],
    ['a relative argument leads into it', { folder: '/repo/src', arguments: ['../docs/a.md'] }],
    ['a relative argument leads out of the run', { arguments: ['../../../../docs/a.md'] }],
    ['a placeholder leads out of the run', { arguments: ['<$outputfolder>/../../../../docs'] }],
    ['a pattern reaches it', { folder: '/repo', arguments: ['--write', '**/*.md'] }],
    ['a full pattern reaches it', { arguments: ['/repo/do*/a.md'] }],
    ['an argument writes it in other letter case', { arguments: ['/Repo/Docs/a.md'] }],
    ['an argument has a space', { arguments: ['write /repo/docs please'] }],
  ])('stops where %s', async (_, changed) => {
    await expect(checked(changed)).rejects.toThrow(
      '"a" leads to /repo/docs. Write <$outputfolder> in its place',
    );
  });

  it('keeps a path as written where the file system follows no link, not of the root either', async () => {
    const files = repo();
    vi.spyOn(files.promises, 'realpath').mockRejectedValue(new Error('EPERM'));
    await expect(checked({ arguments: ['/repo/docs/a.md'] }, PLACES, files)).rejects.toThrow(
      '"a" leads to /repo/docs.',
    );
    await expect(checked({ arguments: ['/other/a.md'] }, PLACES, files)).resolves.toBeUndefined();
  });

  it('stops where an argument is the real project', async () => {
    await expect(checked({ arguments: ['/repo/Book.scriv'] })).rejects.toThrow(
      '"a" leads to /repo/Book.scriv. Write <$projectpath> in its place',
    );
  });

  it.each<[string, Partial<Settings>]>([
    ['an input', { inputs: [{ files: ['/repo/docs/a.md'] }] }],
    ['an input by a relative path', { inputs: [{ files: ['../../a.md'] }] }],
    ['an input by a pattern', { inputs: [{ files: ['../../../../docs/*.md'] }] }],
    ['an output', { output: { files: ['/repo/docs/*.md'] } }],
    ['an output artifact', { output: { artifact: '<$outputname>/../../made.json' } }],
  ])('stops where %s is outside the output folder of the run', async (_, changed) => {
    await expect(checked(changed)).rejects.toThrow(
      /^The command .+\n"a" takes or makes .+, which is outside the output folder\. Give a path under the output folder\.$/s,
    );
  });

  it.each<[string, Partial<Settings>]>([
    ['the home folder of a person', { shell: true, arguments: ['x ~sam/docs/a.md'] }],
    ['a variable', { shell: true, arguments: ['x "$HOME/repo/docs"'] }],
    ['a variable in braces', { shell: true, arguments: ['x ${PWD}/docs'] }],
    ['a command', { shell: true, arguments: ['x `pwd`'] }],
  ])('stops where a command line names %s, which only the shell fills in', async (_, changed) => {
    await expect(checked(changed)).rejects.toThrow(
      '"a" has a ~, a variable or a command in its command line, so its paths can\'t be checked.',
    );
  });

  it.each<[string, Partial<Settings>]>([
    ['an argument is one', { arguments: ['/repo/Book.grimspec/scripts/4EF6'] }],
    ['a command line holds one', { shell: true, arguments: ['x </repo/Book.grimspec/scripts/a'] }],
    ['its folder is theirs', { folder: '/repo/Book.grimspec/scripts' }],
    ['an argument is around them', { arguments: ['/repo/Book.grimspec'] }],
    ['the placeholder leads out', { arguments: ['<$grimspecfolder>/../../../scripts/4EF6'] }],
  ])('stops where a node leads to the kept scripts: %s', async (_, changed) => {
    await expect(checked(changed)).rejects.toThrow(
      '"a" leads to /repo/Book.grimspec/scripts. Write <$grimspecfolder> in its place',
    );
  });

  it("lets the placeholder of the .grimspec's folder through", async () => {
    const words = { arguments: ['<$grimspecfolder>/scripts/4EF6'] };
    await expect(checked(words)).resolves.toBeUndefined();
    const line = { shell: true, arguments: ['<$grimspecfolder>/scripts/4EF6 | cat'] };
    await expect(checked(line)).resolves.toBeUndefined();
  });

  it('stops where the folder is around the output, and nothing tells the tool of the copies', async () => {
    await expect(checked({ folder: '/repo', arguments: ['format'] })).rejects.toThrow(
      '"a" runs in /repo, which is around /repo/docs, and nothing in it names the copies. Write <$outputfolder> in an argument, or give the node an input.',
    );
  });

  it.each<[string, Partial<Settings>]>([
    [
      'runs beside the output on the files it takes',
      { folder: '/repo', arguments: ['--write'], inputs: [{ node: 'write' }] },
    ],
    [
      'runs beside the output with a place of the run',
      { folder: '/repo', arguments: ['--write', '<$outputfolder>/*.md'] },
    ],
    [
      'runs beside the output with a place in its environment',
      { folder: '/repo', environment: { OUT: '<$outputfolder>' } },
    ],
    ['names a folder whose name starts alike', { arguments: ['/repo/docs-old', '/repo/docs.md'] }],
    ['names a path that ends alike', { arguments: ['/other/repo/docs'] }],
    ['takes a relative path in the run', { arguments: ['.', 'docs', '*.md', ''] }],
    [
      'takes and makes files of the run',
      { inputs: [{ files: ['*.md'] }], output: { files: ['a.html'] } },
    ],
    ['makes an artifact of the run', { output: { artifact: '<$outputname>.json' } }],
    ['takes what a script prints', { inputs: [{ script: '/bin/list' }] }],
    ['runs a plain command line', { shell: true, arguments: ["sed 's/a$/b/' <$inputfile>"] }],
    ['has a ~ outside a shell', { arguments: ['~'] }],
  ])('lets a node through that %s', async (_, changed) => {
    await expect(checked(changed)).resolves.toBeUndefined();
  });

  it('lets the places of the run through where the run is in the output folder', async () => {
    const places = { ...PLACES, output: '/repo', outputFolder: '/repo' };
    await expect(checked({ arguments: ['<$outputfolder>/a.md'] }, places)).resolves.toBeUndefined();
    await expect(checked({ arguments: ['/repo/a.md'] }, places)).rejects.toThrow(
      '"a" leads to /repo.',
    );
  });

  it('guards the folder of a compile to one file, and names the file first', async () => {
    const places = { ...PLACES, output: '/repo/site/book.md', outputFolder: '/repo/site' };
    await expect(checked({ arguments: ['/repo/site/book.md'] }, places)).rejects.toThrow(
      '"a" leads to /repo/site/book.md.',
    );
    for (const changed of [
      { arguments: ['<$inputfile>', '-o', '/repo/site/book.pdf'] },
      { environment: { OUT: '/repo/site/pdf' } },
      { folder: '/repo/site', arguments: ['<$inputfile>'] },
    ]) {
      await expect(checked(changed, places)).rejects.toThrow('"a" leads to /repo/site.');
    }
    const beside = { folder: '/repo', arguments: ['src/b.ts', '<$inputfile>'] };
    await expect(checked(beside, places)).resolves.toBeUndefined();
  });

  describe('with links on the disk', () => {
    it.each<[string, Partial<Settings>]>([
      ['its folder', { folder: '/link/docs' }],
      ['an argument', { arguments: ['/link/docs/a.md'] }],
      ['an argument for a file that is not there', { arguments: ['/link/docs/new/b.md'] }],
      ['a relative argument', { folder: '/link/src', arguments: ['../docs'] }],
    ])('stops where %s leads to the output through a link', async (_, changed) => {
      await expect(checked(changed, PLACES, linked())).rejects.toThrow('"a" leads to /repo/docs.');
    });

    it('stops where the output itself is behind a link', async () => {
      const places = { ...PLACES, output: '/link/docs', outputFolder: '/link/docs' };
      await expect(checked({ folder: '/repo/docs' }, places, linked())).rejects.toThrow(
        '"a" leads to /repo/docs.',
      );
    });
  });
});

describe('realPathFaults', () => {
  it('names the real project alone where the run guards no output', async () => {
    const { project, grimspec, folder } = PLACES;
    const settings = tool({ inputs: [{ files: ['/repo/docs/a.md'] }], arguments: [project] });
    const faults = await realPathFaults(
      [{ id: 'a', settings }],
      { project, grimspec, folder },
      repo().promises,
    );
    expect(faults).toEqual([
      expect.stringContaining('"a" leads to /repo/Book.scriv. Write <$projectpath> in its place'),
    ]);
  });
});

describe('a project whose path has a space, in the output folder', () => {
  const grimspec = '/repo/My Book.grimspec';
  const own = `${grimspec}/uncompile/1`;
  const project = `${grimspec}/Book.scriv`;
  const places = {
    output: '/repo',
    outputFolder: '/repo',
    project,
    grimspec,
    folder: {
      own,
      output: `${own}/output`,
      project: `${own}/project/Book.scriv`,
      grimspec: `${own}/grimspec`,
    },
  };

  it.each(['', '--project='])('stays guarded after "%s"', async (option) => {
    const args = [`${option}${project}`];
    const node = { id: 'a', settings: tool({ arguments: args }) };
    const { promises } = repo();
    const faults = await realPathFaults([node], places, promises);
    expect(faults.join('\n')).toContain('"a" leads to /repo');
    await expect(refuseRealPaths([node], places, promises)).rejects.toThrow('"a" leads to /repo');
    const call = {
      program: '/bin/tool',
      args,
      place: { folder: places.folder.output, environment: {} },
    };
    await expect(refuseCall(call, places, promises)).rejects.toThrow('must not change');
  });

  it('lets a full path to a copy in the run through', async () => {
    const node = { id: 'a', settings: tool({ arguments: [`--config=${own}/output/.rc`] }) };
    expect(await realPathFaults([node], places, repo().promises)).toEqual([]);
  });
});

describe('refuseCall', () => {
  const place = { folder: `${OWN}/output`, environment: {} };
  const inRun = { folder: OWN, environment: {} };

  it('stops a tool that another tool gave a file of the project itself', async () => {
    const call = { program: '/bin/tool', args: ['--write', '/repo/docs/a.md'], place };
    await expect(refuseCall(call, PLACES, repo().promises)).rejects.toThrow(
      'Nothing changed, because /bin/tool was to run on /repo/docs, which the tools must not change.',
    );
  });

  it('stops a tool that another tool gave a kept script', async () => {
    const call = {
      program: '/bin/tool',
      args: ['/repo/Book.grimspec/scripts/4EF6'],
      place: { folder: `${OWN}/output`, environment: {} },
    };
    await expect(refuseCall(call, PLACES, repo().promises)).rejects.toThrow(
      '/bin/tool was to run on /repo/Book.grimspec/scripts, which the tools must not change',
    );
    const copied = { ...call, args: [`${OWN}/grimspec/scripts/4EF6`] };
    await refuseCall(copied, PLACES, repo().promises);
  });

  it('stops a tool on a file beside the one that the project compiles to', async () => {
    const call = { program: '/bin/tool', args: ['/repo/site/book.pdf'], place };
    const places = { ...PLACES, output: '/repo/site/book.md', outputFolder: '/repo/site' };
    await expect(refuseCall(call, places, repo().promises)).rejects.toThrow(
      '/bin/tool was to run on /repo/site,',
    );
  });

  it('lets a run on the copies through, also in the output folder', async () => {
    const call = { program: '/bin/sh', args: ['-c', `x '${OWN}/output/a.md'`], place };
    for (const output of ['/repo/docs', '/repo']) {
      await expect(
        refuseCall(call, { ...PLACES, output, outputFolder: output }, repo().promises),
      ).resolves.toBeUndefined();
    }
  });

  it.each<[string, Partial<ToolCall>]>([
    ['a relative argument', { args: ['../../../../Book.scriv/Files/a.rtf'] }],
    ['the value of an option', { args: ['--in=../../../../Book.scriv'] }],
    ['an environment variable', { place: { ...place, environment: { IN: '/repo/Book.scriv' } } }],
    ['its folder', { place: { ...place, folder: '/repo/Book.scriv/Files' } }],
    ['a link in the copy', { args: ['project/Book.scriv/linked/a.rtf'], place: inRun }],
    ['its folder by a link', { place: { ...inRun, folder: `${OWN}/project/Book.scriv/linked` } }],
  ])('stops a tool that reaches the project by %s', async (_, given) => {
    const files = repo();
    const realpath = files.promises.realpath.bind(files.promises);
    vi.spyOn(files.promises, 'realpath').mockImplementation(async (at) => {
      const link = `${OWN}/project/Book.scriv/linked`;
      return at === link ? '/repo/Book.scriv' : await realpath(at);
    });
    const { project, grimspec, folder } = PLACES;
    const call = { program: '/bin/tool', args: [], place, ...given };
    await expect(refuseCall(call, { project, grimspec, folder }, files.promises)).rejects.toThrow(
      '/bin/tool was to run on /repo/Book.scriv, which the tools must not change.',
    );
  });

  it('lets text that only looks like a path through', async () => {
    const call = {
      program: '/bin/tool',
      args: ['', 'this and / or that .'],
      place: { folder: '/repo', environment: { EMPTY: '' } },
    };
    await expect(refuseCall(call, PLACES, repo().promises)).resolves.toBeUndefined();
  });
});
