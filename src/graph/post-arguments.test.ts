import { describe, expect, it } from 'vite-plus/test';
import { POST_SHELL, postProgram, postRuns } from './post-arguments.ts';
import type { PostInput } from './post-arguments.ts';
import type { NodeSettings } from './stage-catalog.ts';

/** What a run of a post node's tool takes from the node's settings. */
type RunSettings = Pick<NodeSettings<'post'>, 'tool' | 'arguments' | 'runFor' | 'shell'>;

/** A tool that runs with no shell. */
const TOOL = { tool: '/usr/local/bin/pandoc', shell: false };

const ONE_FILE: PostInput = {
  files: ['/out/Novel.md'],
  savedAs: '/out/Novel.md',
  outputFolder: '/out',
};

const TWO_FILES: PostInput = {
  files: ['/out/Part One.md', '/out/Part Two.md'],
  savedAs: '/out/Novel.v2.md',
  outputFolder: '/out',
};

describe("a post node's arguments", () => {
  it('fills in the input file, the save name without its extension, and the output folder', () => {
    const settings: RunSettings = {
      ...TOOL,
      arguments: ['-t', 'opml', '-o', '<$outputname>.opml', '<$inputfile>', '--in=<$outputfolder>'],
      runFor: 'each-file',
    };
    expect(postRuns(settings, ONE_FILE)).toEqual([
      ['-t', 'opml', '-o', '/out/Novel.opml', '/out/Novel.md', '--in=/out'],
    ]);
  });

  it("fills in the project's path, and leaves its placeholder as written where the run gives none", () => {
    const settings: RunSettings = {
      ...TOOL,
      arguments: ['<$projectpath>/Files'],
      runFor: 'all-files',
    };
    const none = { ...ONE_FILE, files: [] };
    expect(postRuns(settings, { ...none, project: '/copy/Novel.scriv' })).toEqual([
      ['/copy/Novel.scriv/Files'],
    ]);
    expect(postRuns(settings, none)).toEqual([['<$projectpath>/Files']]);
  });

  it("fills in the .grimspec's folder, and leaves its placeholder as written where the run gives none", () => {
    const settings: RunSettings = {
      ...TOOL,
      arguments: ['<$grimspecfolder>/scripts/4EF6'],
      runFor: 'all-files',
    };
    const none = { ...ONE_FILE, files: [] };
    expect(postRuns(settings, { ...none, grimspec: '/kept/Novel.grimspec' })).toEqual([
      ['/kept/Novel.grimspec/scripts/4EF6'],
    ]);
    expect(postRuns(settings, none)).toEqual([['<$grimspecfolder>/scripts/4EF6']]);
  });

  it('adds the input file at the end when the arguments leave it out', () => {
    expect(postRuns({ ...TOOL, arguments: ['--write'], runFor: 'each-file' }, ONE_FILE)).toEqual([
      ['--write', '/out/Novel.md'],
    ]);
    expect(postRuns({ ...TOOL, arguments: [], runFor: 'all-files' }, TWO_FILES)).toEqual([
      ['/out/Part One.md', '/out/Part Two.md'],
    ]);
  });

  it('runs once for each file, each run with its own file', () => {
    const settings: RunSettings = {
      ...TOOL,
      arguments: ['<$inputfile>', '-o', '<$outputname>.pdf'],
      runFor: 'each-file',
    };
    expect(postRuns(settings, TWO_FILES)).toEqual([
      ['/out/Part One.md', '-o', '/out/Novel.v2.pdf'],
      ['/out/Part Two.md', '-o', '/out/Novel.v2.pdf'],
    ]);
  });

  it('runs once with every file, each word that holds the input file once for each file', () => {
    const settings: RunSettings = {
      ...TOOL,
      arguments: ['-o', '<$outputname>.pdf', '--file=<$inputfile>'],
      runFor: 'all-files',
    };
    expect(postRuns(settings, TWO_FILES)).toEqual([
      ['-o', '/out/Novel.v2.pdf', '--file=/out/Part One.md', '--file=/out/Part Two.md'],
    ]);
  });

  it('runs once with no input words for a node that takes no files', () => {
    const none: PostInput = { ...ONE_FILE, files: [] };
    const settings: RunSettings = {
      ...TOOL,
      arguments: ['--file=<$inputfile>', '-v'],
      runFor: 'each-file',
    };
    expect(postRuns(settings, none)).toEqual([['-v']]);
    expect(postRuns({ ...TOOL, arguments: [], runFor: 'all-files' }, none)).toEqual([[]]);
  });

  it('leaves other placeholders, escaped ones and ones with an argument as written', () => {
    const settings: RunSettings = {
      ...TOOL,
      arguments: ['<$title>', '\\<$inputfile>', '<$outputname:x>', '<$n:<$inputfile>>'],
      runFor: 'each-file',
    };
    expect(postRuns(settings, ONE_FILE)).toEqual([
      ['<$title>', '\\<$inputfile>', '<$outputname:x>', '<$n:<$inputfile>>', '/out/Novel.md'],
    ]);
  });

  it.each([['a/$(touch x).md'], ["it's `date`\n; ls.md"]])(
    'gives the shell the file %j beside its text, wherever the arguments put it',
    (name) => {
      const input = { ...ONE_FILE, files: [name] };
      for (const args of [
        ['<$inputfile>'],
        ['ok # note'],
        ['cat <<END\nx\nEND'],
        ['"<$inputfile>"'],
      ]) {
        const settings: RunSettings = {
          ...TOOL,
          arguments: args,
          runFor: 'all-files',
          shell: true,
        };
        const [run] = postRuns(settings, input);
        expect(run![1]).not.toContain(name);
        expect(run!.slice(2)).toEqual([POST_SHELL, name]);
      }
    },
  );

  it('gives the shell no value where the line has no placeholder', () => {
    const settings: RunSettings = { ...TOOL, arguments: ['-v'], runFor: 'all-files', shell: true };
    expect(postRuns(settings, { ...ONE_FILE, files: [] })).toEqual([['-c', `'${TOOL.tool}' -v`]]);
  });

  it('gives the shell a value once, however often the line names it', () => {
    const settings: RunSettings = {
      ...TOOL,
      arguments: ['<$inputfile>', '&&', 'rm', '<$inputfile>'],
      runFor: 'all-files',
      shell: true,
    };
    const line = `grim_tools_1=$1; shift; '${TOOL.tool}' "$grim_tools_1" && rm "$grim_tools_1"`;
    expect(postRuns(settings, ONE_FILE)).toEqual([['-c', line, POST_SHELL, ...ONE_FILE.files]]);
  });

  it('runs one command line through the shell, with each placeholder as one quoted word', () => {
    const settings: RunSettings = {
      tool: "/opt/team's tools/mmd",
      arguments: ['<$inputfile> | pbcopy', '>', '<$outputname>.log'],
      runFor: 'each-file',
      shell: true,
    };
    expect(postProgram(settings)).toBe(POST_SHELL);
    expect(postProgram(TOOL)).toBe(TOOL.tool);
    const line = `grim_tools_1=$1; shift; grim_tools_2=$1; shift; '/opt/team'\\''s tools/mmd' "$grim_tools_1" | pbcopy > "$grim_tools_2".log`;
    expect(postRuns(settings, TWO_FILES)).toEqual([
      ['-c', line, POST_SHELL, '/out/Part One.md', '/out/Novel.v2'],
      ['-c', line, POST_SHELL, '/out/Part Two.md', '/out/Novel.v2'],
    ]);
  });
});
