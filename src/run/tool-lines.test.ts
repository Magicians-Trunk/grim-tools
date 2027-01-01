import { describe, expect, it } from 'vite-plus/test';
import { post } from '../../test/graphs.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import type { NamedFile } from './tool-files.ts';
import { settingLines, shownText, toolLines } from './tool-lines.ts';

const RUN = '/repo/scripts/run.sh';

/** The script, as a run names it. */
const SCRIPT: NamedFile = { named: RUN, real: RUN, hash: 'x', first: true, ofFormat: false };

/** The lines of a post node's tool, with these settings and files. */
function linesOf(changed: Partial<NodeSettings<'post'>>, files: NamedFile[] = []) {
  const settings = { ...post().settings, ...changed };
  return toolLines({ id: 'a', type: 'post', settings, files, hash: '', allowed: false });
}

describe('toolLines', () => {
  it('give each command as it would run, and its files', () => {
    const inputs = [{ script: '/bin/list' }, { files: ['a b.md'] }, { node: 'write' }];
    expect(linesOf({ tool: RUN, arguments: ['-o', "it's"], inputs }, [SCRIPT])).toEqual({
      commands: ['/bin/list', `${RUN} -o 'it'\\''s' '<$inputfile>'`],
      files: ["'a b.md'"],
      environment: [],
      formatScripts: [],
      scripts: [{ file: RUN }],
    });
  });

  it('give a shell line, a folder and the environment', () => {
    const lines = linesOf({
      tool: '/bin/x',
      shell: true,
      arguments: ['<$inputfile>', '|', 'wc'],
      inputs: [{ node: 'write' }],
      folder: '/a b',
      environment: { A: '1 2' },
    });
    expect(lines).toEqual({
      commands: ["/bin/sh -c '/bin/x' <$inputfile> | wc"],
      files: [],
      folder: '/a b',
      environment: ["A='1 2'"],
      formatScripts: [],
      scripts: [],
    });
  });

  it('give the real path of a file that a link leads to', () => {
    expect(linesOf({}, [{ ...SCRIPT, named: '/a' }]).scripts).toEqual([{ file: '/a', real: RUN }]);
  });

  it("give a compile format's script by the file that keeps it, apart from the others", () => {
    const ofFormat = { ...SCRIPT, named: '/copy/run.sh', ofFormat: true };
    expect(linesOf({}, [SCRIPT, ofFormat])).toMatchObject({
      formatScripts: [{ file: RUN, id: 'run.sh' }],
      scripts: [{ file: RUN }],
    });
  });

  it('show each character that hides or moves text by its code', () => {
    expect(shownText('a\n\u202Eb\u2028')).toBe('a\\u{a}\\u{202e}b\\u{2028}');
    const hidden = ['\u3164', '\u2800', '\u00A0', '\u034F', '\u2066', '\u200F', '\u0007', '\u3000'];
    for (const each of hidden) {
      expect(shownText(`a${each}b`)).toBe(`a\\u{${each.codePointAt(0)!.toString(16)}}b`);
    }
    expect(shownText('a b  c')).toBe('a b \\u{20}c');
    expect(shownText('é \u05D0 中')).toBe('é \u05D0 中');
  });
});

describe('settingLines', () => {
  it('give each setting of its own, as the question shows it', () => {
    const settings = {
      ...post().settings,
      tool: RUN,
      arguments: ['-o', 'a b'],
      folder: '/a b',
      environment: { A: '1 2', B: '3' },
      timeLimit: 1,
      stopOnFailure: false,
    };
    expect(settingLines(settings)).toEqual({
      script: RUN,
      arguments: "-o 'a b'",
      folder: '/a b',
      environment: "A='1 2', B=3",
      timeLimit: '1 minute',
      stopOnFailure: 'no',
    });
    expect(settingLines({ ...settings, timeLimit: 20 }).timeLimit).toBe('20 minutes');
  });

  it('give the default of each setting that has no value of its own', () => {
    expect(settingLines({ ...post().settings, arguments: [], environment: {} })).toMatchObject({
      arguments: 'none',
      folder: 'the output folder',
      environment: 'none',
      timeLimit: 'no limit',
      stopOnFailure: 'yes',
    });
  });
});
