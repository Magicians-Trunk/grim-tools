import { textBytes } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { formatScript, keptScriptIn, sameScript } from './format-script.ts';

const ID = '4EF6070D-732B-4DBF-BEB6-0E952625E07E';

/** The file as an argument of the node names it. */
const FILE = `<$grimspecfolder>/scripts/${ID}`;

describe("a format's embedded script", () => {
  it.each<[string, { shell?: string; script?: string }, string, string[]]>([
    ['no Shell and no #! line', { script: 'echo' }, '/bin/sh', []],
    ['an empty Shell, as Scrivener writes it', { shell: ' ', script: 'echo' }, '/bin/sh', []],
    ['a Shell', { shell: '/bin/bash', script: 'echo' }, '/bin/bash', []],
    ['a Shell over a #! line', { shell: '/bin/zsh', script: '#!/bin/bash\n' }, '/bin/zsh', []],
    ['a Shell with options', { shell: '/bin/bash -e', script: '' }, '/bin/bash', ['-e']],
    ['a #! line with env', { script: '#!/usr/bin/env python3\n' }, '/usr/bin/env', ['python3']],
    ['a #! line with an option', { script: '#!/usr/bin/ruby -Uw' }, '/usr/bin/ruby', ['-Uw']],
    [
      'a #! line with blanks and more words',
      { script: '#! \t/usr/bin/env  perl\t-w \r\nx' },
      '/usr/bin/env',
      ['perl', '-w'],
    ],
    ['a #! line with a comment', { script: '#!/bin/sh # -x\n' }, '/bin/sh', []],
    ['a #! line that names no program', { script: '#! \nx' }, '/bin/sh', []],
    ['a #! that is not at the start', { script: '\n#!/bin/bash\n' }, '/bin/sh', []],
    ['no script', {}, '/bin/sh', []],
  ])('runs with %s', (_, given, tool, options) => {
    expect(formatScript(ID, given)).toEqual({
      file: `scripts/${ID}`,
      tool,
      arguments: [...options, FILE],
    });
  });

  it('runs in the program that the whole Shell field names, blanks and all, where it is one', () => {
    const shell = ' /Applications/My Tools/sh ';
    const run = { file: `scripts/${ID}`, tool: '/Applications/My Tools/sh', arguments: [FILE] };
    expect(formatScript(ID, { shell, script: 'echo' }, true)).toEqual(run);
    expect(formatScript(ID, { shell, script: 'echo' })).toMatchObject({
      tool: '/Applications/My',
      arguments: ['Tools/sh', FILE],
    });
  });

  it.each(['', '.', '..', '../x', 'a/b', 'a\\b', "a'b", 'a b', '-x', '.x'])(
    'has no file for an ID that is no plain name: "%s"',
    (id) => {
      expect(formatScript(id, { script: 'echo' })).toBeUndefined();
    },
  );

  it('is known by the argument of the node that runs it', () => {
    expect(keptScriptIn(['-e', FILE, '<$inputfile>'])).toBe(`scripts/${ID}`);
    expect(keptScriptIn(['<$grimspecfolder>/other/x', 'scripts/x', '<$inputfile>'])).toBe(
      undefined,
    );
  });

  it('is the same with other line ends alone, and no other way', () => {
    expect(sameScript(textBytes('a\r\nb\r'), 'a\nb\n')).toBe(true);
    expect(sameScript(textBytes('a\nb\n'), 'a\nb')).toBe(false);
    expect(sameScript(textBytes('a\n b\n'), 'a\nb\n')).toBe(false);
    expect(sameScript(textBytes('\uFEFFa'), 'a')).toBe(false);
  });
});
