import { describe, expect, it } from 'vite-plus/test';
import { letThem, toolsAsked } from './tool-question.ts';
import { projectSettings, toolSettings } from '../../test/graphs.ts';
import type { ToolToAllow } from '../run/tool-gate.ts';

/** A post node with these settings, as the question gets it. */
const tool = (
  settings: Parameters<typeof toolSettings>[1],
  given: Partial<ToolToAllow> = {},
): ToolToAllow => ({
  id: 'tidy',
  type: 'post',
  settings: toolSettings('/bin/sh', settings),
  files: [],
  hash: '',
  place: undefined,
  allowed: false,
  ...given,
});

const asked = (one: ToolToAllow, formats = new Map<string, string>()) =>
  toolsAsked({
    grimspec: '/books/Book.grimspec',
    around: 'compile',
    nodes: [one],
    again: false,
    formats,
  });

const script = { hash: '', first: true, ofFormat: false };

describe('toolsAsked', () => {
  it('names the folder of a tool, and where a link leads it', () => {
    const linked = tool({ folder: '/link' }, { place: { folder: '/real', hash: '' } });
    expect(asked(linked)).toContain('    Folder: /link\n    Leads to: /real\n');
    const plain = tool({ folder: '/real' }, { place: { folder: '/real', hash: '' } });
    expect(asked(plain)).toContain('    Folder: /real\nA yes');
  });

  it('names the files that a tool takes, and those of the project that it runs', () => {
    const files = [
      { ...script, named: '/books/tidy.sh', real: '/books/tidy.sh' },
      { ...script, named: '/books/link.sh', real: '/books/real.sh' },
    ];
    const text = asked(tool({ inputs: [{ files: ['a.md'] }] }, { files }));
    expect(text).toContain('    Takes: a.md\n');
    expect(text).toContain(
      '    File in the project: /books/tidy.sh\n    File in the project: /books/link.sh\n    Leads to: /books/real.sh\n',
    );
  });

  it('names the compile format whose script a tool runs, or that the project has none', () => {
    const real = '/books/Book.grimspec/scripts/4EF6';
    const files = [{ ...script, named: real, real, ofFormat: true }];
    const runs = tool({ arguments: [real] }, { files });
    expect(asked(runs, new Map([['4EF6', 'Web']]))).toContain(
      `    Script of a compile format: ${real}\n    Format: Web\n`,
    );
    expect(asked(runs)).toContain("    Format: none in the project has this script's ID\n");
  });

  it('shows a character that hides or breaks a line as its code', () => {
    expect(asked(tool({ arguments: ['a\nb'] }))).toContain("    Runs: /bin/sh 'a\\u{a}b'\n");
  });
});

describe('a question about tools and projects', () => {
  const project = {
    id: 'made',
    type: 'make-project' as const,
    settings: projectSettings({ project: '/people/Made.scriv' }),
    places: ['/people/Made.scriv'],
    hash: '',
  };
  const both = (toolAllowed: boolean, projectAllowed: boolean) =>
    toolsAsked({
      grimspec: '/books/Book.grimspec',
      around: 'compile',
      nodes: [tool({}, { allowed: toolAllowed }), { ...project, allowed: projectAllowed }],
      again: true,
      formats: new Map(),
    });

  it('says which of them changed since the yes', () => {
    const tools = 'The tools of Book.grimspec changed, or the folder that they run in.';
    const projects = 'The projects that Book.grimspec makes outside its folder changed.';
    expect(both(true, false).split('\n')[0]).toBe(projects);
    expect(both(false, true)).toContain(tools);
    expect(both(false, true)).not.toContain(projects);
    expect(both(false, false)).toContain(`${tools}\n${projects}\n`);
  });

  it('asks about what it lists', () => {
    const made = { ...project, allowed: false };
    expect(letThem([tool({})])).toBe('Let these tools run?');
    expect(letThem([made])).toBe('Let these projects be made?');
    expect(letThem([tool({}), made])).toBe('Let these tools run, and these projects be made?');
  });
});
