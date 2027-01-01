import { memoryFiles, SCRIVENER_STYLE, SUFFIX_FILES, textBytes } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import {
  brokenFiles,
  KeptFileError,
  keptFile,
  keptCompiledFolder,
  keptPreviewPlace,
  GRIMSPEC_STYLE,
  keepsMarkdownStyle,
  keptMarkdownStyle,
  keptSuffixFiles,
  readChosenRoles,
  readIgnoredWords,
  readKept,
  readSamples,
  readStitchOrder,
  readTypography,
  writeCompiledFolder,
  writeIgnoredWords,
  writePreviewPlace,
  writeSamples,
  writeStitchOrder,
  writeMarkdownStyle,
  writeSuffixFiles,
  writeTypography,
} from './feature-files.ts';
import { featureText } from './grimspec-format.ts';

/** The project's folder in the window, in a `.grimspec` at the top. */
const DIR = '/Guide.grimspec/Guide.scriv';

/** Files in memory that hold one feature's file, with this text. */
const holding = (feature: string, text: string) =>
  memoryFiles([[keptFile(DIR, feature), textBytes(text)]]).promises;

/** What a feature's file holds now, as text: none where it is gone. */
async function textOf(files: ReturnType<typeof holding>, feature: string) {
  const file = keptFile(DIR, feature);
  return (await files.stat(file).catch(() => undefined))
    ? await files.readFile(file, 'utf8')
    : undefined;
}

describe('the file of each feature', () => {
  it('sits at the top of the .grimspec, beside the .scriv', () => {
    expect(keptFile(DIR, 'spelling')).toBe('/Guide.grimspec/grimspec.spelling.json');
  });

  it('holds nothing where it is not there', async () => {
    expect(await readKept(memoryFiles().promises, keptFile(DIR, 'styles'))).toBeUndefined();
    expect(await readKept(holding('styles', '{"a":1}'), keptFile(DIR, 'styles'))).toEqual({ a: 1 });
  });

  it.each([
    ['the marks of a merge conflict', '<<<<<<< ours\n{"compiledFolder":"../docs"}\n=======\n'],
    ['JSON that is no object', '"docs"'],
    ['a list', '[1]'],
    ['null', 'null'],
  ])('stops the call on %s, and keeps the file as it is', async (_what, text) => {
    const writes: [string, (files: ReturnType<typeof holding>) => Promise<void>][] = [
      ['compile', (files) => writeCompiledFolder(files, DIR, '../site')],
      ['compile', (files) => writeCompiledFolder(files, DIR, undefined)],
      ['styles', (files) => writeSamples(files, DIR, { A: 'Install' })],
      ['spelling', (files) => writeIgnoredWords(files, DIR, ['wrold'])],
      ['typography', (files) => writeTypography(files, DIR, { styles: {} })],
    ];
    for (const [feature, write] of writes) {
      const files = holding(feature, text);
      await expect(write(files)).rejects.toThrow(KeptFileError);
      expect(await textOf(files, feature)).toBe(text);
    }
    const read = keptMarkdownStyle(holding('compile', text), DIR);
    await expect(read).rejects.toThrow(
      '/Guide.grimspec/grimspec.compile.json does not hold a JSON object, so nothing was written to it. Correct the file, such as the marks of a merge conflict in it, or delete it.',
    );
  });
});

describe('the files of choices that no one can read', () => {
  it('are named by their feature, for the person to correct', async () => {
    const texts = { compile: '<<<<<<< ours', spelling: '{}', stitch: '[1]', typography: '{no' };
    const { promises } = memoryFiles(
      Object.entries(texts).map(([feature, text]) => [keptFile(DIR, feature), textBytes(text)]),
    );
    expect(await brokenFiles(promises, DIR)).toEqual(
      new Map([
        ['compile', 'grimspec.compile.json'],
        ['stitch', 'grimspec.stitch.json'],
        ['typography', 'grimspec.typography.json'],
      ]),
    );
    expect(await brokenFiles(memoryFiles().promises, DIR)).toEqual(new Map());
  });
});

describe('the styles file', () => {
  it('gives each role a style by name, and leaves out what is not a name', async () => {
    const files = holding('styles', '{"roles":{"quote":"Aside","code":7,"other":"X"}}');
    expect(await readChosenRoles(files, DIR)).toEqual({ quote: 'Aside' });
    expect(await readChosenRoles(holding('styles', '{"roles":"Aside"}'), DIR)).toEqual({});
    expect(await readChosenRoles(memoryFiles().promises, DIR)).toEqual({});
    // A project opens all the same where the file is broken. A write to the file stops.
    expect(await readChosenRoles(holding('styles', '<<<<<<<'), DIR)).toEqual({});
    const refused = Object.assign(new Error('EACCES'), { code: 'EACCES' });
    const closed = Object.assign(Object.create(holding('styles', '{}')), {
      readFile: () => Promise.reject(refused),
    });
    await expect(readChosenRoles(closed, DIR)).rejects.toBe(refused);
  });

  it('gives the sample text of each style, and leaves out what is not text', async () => {
    const files = holding('styles', '{"samples":{"A":"Install","B":3}}');
    expect(await readSamples(files, DIR)).toEqual({ A: 'Install' });
    expect(await readSamples(holding('styles', '{"samples":"A"}'), DIR)).toEqual({});
    expect(await readSamples(memoryFiles().promises, DIR)).toEqual({});
  });

  it('keeps the samples beside the roles, and goes once it keeps nothing', async () => {
    const files = holding('styles', '{"roles":{"quote":"Aside"},"samples":{"A":"old"}}');
    await writeSamples(files, DIR, { B: 'new' });
    expect(await textOf(files, 'styles')).toBe(
      featureText({ roles: { quote: 'Aside' }, samples: { B: 'new' } }),
    );
    await writeSamples(files, DIR, {});
    expect(await textOf(files, 'styles')).toBe(featureText({ roles: { quote: 'Aside' } }));
    const alone = holding('styles', '{"samples":{"A":"old"}}');
    await writeSamples(alone, DIR, {});
    expect(await textOf(alone, 'styles')).toBeUndefined();
  });
});

describe('the stitch file', () => {
  it('orders the stitch as compiled, unless it keeps the order of the selection', async () => {
    expect(await readStitchOrder(memoryFiles().promises, DIR)).toBe('compiled');
    expect(await readStitchOrder(holding('stitch', '{"order":"selected"}'), DIR)).toBe('selected');
    expect(await readStitchOrder(holding('stitch', '{"order":"other"}'), DIR)).toBe('compiled');
  });

  it('keeps the order of the selection, and goes for the compiled order', async () => {
    const files = memoryFiles().promises;
    await writeStitchOrder(files, DIR, 'selected');
    expect(await textOf(files, 'stitch')).toBe(featureText({ order: 'selected' }));
    await writeStitchOrder(files, DIR, 'compiled');
    expect(await textOf(files, 'stitch')).toBeUndefined();
  });

  it('takes a new order in place of a broken file, which holds nothing else', async () => {
    const files = holding('stitch', '<<<<<<< ours');
    await writeStitchOrder(files, DIR, 'selected');
    expect(await textOf(files, 'stitch')).toBe(featureText({ order: 'selected' }));
  });
});

describe('the spelling file', () => {
  it('gives the words ignored, and leaves out what is not a word', async () => {
    const files = holding('spelling', '{"ignored":["wrold",3]}');
    expect(await readIgnoredWords(files, DIR)).toEqual(['wrold']);
    expect(await readIgnoredWords(holding('spelling', '{"ignored":"wrold"}'), DIR)).toEqual([]);
    expect(await readIgnoredWords(memoryFiles().promises, DIR)).toEqual([]);
  });

  it('keeps the words in order, and goes with none', async () => {
    const files = memoryFiles().promises;
    await writeIgnoredWords(files, DIR, ['wrold', 'teh']);
    expect(await textOf(files, 'spelling')).toBe(featureText({ ignored: ['teh', 'wrold'] }));
    await writeIgnoredWords(files, DIR, []);
    expect(await textOf(files, 'spelling')).toBeUndefined();
  });
});

describe('the compile file', () => {
  const [every, last] = SUFFIX_FILES;

  it("gives the preview's place and the files the Document suffix ends", async () => {
    const files = holding('compile', `{"preview":{"to":"last-save"},"documentSuffix":"${last}"}`);
    expect(await keptPreviewPlace(files, DIR)).toEqual({ to: 'last-save' });
    expect(await keptSuffixFiles(files, DIR)).toBe(last);
    expect(await keptPreviewPlace(memoryFiles().promises, DIR)).toBeUndefined();
    expect(await keptSuffixFiles(memoryFiles().promises, DIR)).toBe(every);
  });

  it('keeps each choice beside the other, and goes once both are the defaults', async () => {
    const files = memoryFiles().promises;
    await writePreviewPlace(files, DIR, { to: 'folder', folder: '../site' });
    await writeSuffixFiles(files, DIR, last);
    expect(await textOf(files, 'compile')).toBe(
      featureText({ documentSuffix: last, preview: { to: 'folder', folder: '../site' } }),
    );
    await writePreviewPlace(files, DIR, { to: 'grimspec' });
    expect(await textOf(files, 'compile')).toBe(featureText({ documentSuffix: last }));
    await writeSuffixFiles(files, DIR, every);
    expect(await textOf(files, 'compile')).toBeUndefined();
  });

  it('keeps each setting of the Markdown style that is not the default', async () => {
    const files = memoryFiles().promises;
    expect(await keptMarkdownStyle(files, DIR)).toEqual(GRIMSPEC_STYLE);
    expect(await keepsMarkdownStyle(files, DIR)).toBe(false);
    await writeMarkdownStyle(files, DIR, { ...GRIMSPEC_STYLE, listMark: '-' });
    expect(await textOf(files, 'compile')).toBe(featureText({ markdown: { listMark: '-' } }));
    expect(await keptMarkdownStyle(files, DIR)).toEqual({ ...GRIMSPEC_STYLE, listMark: '-' });
    expect(await keepsMarkdownStyle(files, DIR)).toBe(true);
    await writeMarkdownStyle(files, DIR, GRIMSPEC_STYLE);
    expect(await textOf(files, 'compile')).toBeUndefined();
  });

  it('starts each numbered list at its own number, until the person chooses the way of Scrivener', async () => {
    const files = memoryFiles().promises;
    expect(await keptMarkdownStyle(files, DIR)).toMatchObject({ listNumbers: 'own' });
    await writeMarkdownStyle(files, DIR, SCRIVENER_STYLE);
    expect(await keptMarkdownStyle(files, DIR)).toEqual(SCRIVENER_STYLE);
  });

  it('sets a table at the end of a section apart from the next one', async () => {
    const files = memoryFiles().promises;
    expect(await keptMarkdownStyle(files, DIR)).toMatchObject({ tablesApart: true });
  });

  it('takes a Markdown style that makes no sense for the default', async () => {
    const files = holding('compile', '{"markdown":{"listMark":"~"}}');
    expect(await keptMarkdownStyle(files, DIR)).toEqual(GRIMSPEC_STYLE);
  });

  it('keeps the folder of the compiled files, until the person keeps none', async () => {
    const files = memoryFiles().promises;
    expect(await keptCompiledFolder(files, DIR)).toBeUndefined();
    await writeCompiledFolder(files, DIR, '../docs');
    expect(await textOf(files, 'compile')).toBe(featureText({ compiledFolder: '../docs' }));
    expect(await keptCompiledFolder(files, DIR)).toBe('../docs');
    await writeCompiledFolder(files, DIR, undefined);
    expect(await textOf(files, 'compile')).toBeUndefined();
  });

  it.each(['{"compiledFolder":""}', '{"compiledFolder":3}'])(
    'takes %s for no folder of the compiled files',
    async (text) => {
      expect(await keptCompiledFolder(holding('compile', text), DIR)).toBeUndefined();
    },
  );
});

describe('a write whose read of the file before it fails', () => {
  const refused = Object.assign(new Error('EACCES'), { code: 'EACCES' });

  /** Files that hold the compile and styles files, whose reads the system refuses. */
  function unreadable() {
    const files = memoryFiles([
      [keptFile(DIR, 'compile'), textBytes('{"documentSuffix":"last"}')],
      [keptFile(DIR, 'styles'), textBytes('{"samples":{"A":"old"}}')],
    ]).promises;
    const refusing: typeof files = Object.create(files);
    Object.assign(refusing, { readFile: () => Promise.reject(refused) });
    return { files, refusing };
  }

  it('stops, and leaves what the file holds', async () => {
    const { files, refusing } = unreadable();
    await expect(writeSamples(refusing, DIR, { B: 'new' })).rejects.toBe(refused);
    await expect(writePreviewPlace(refusing, DIR, { to: 'last-save' })).rejects.toBe(refused);
    await expect(writeSuffixFiles(refusing, DIR, SUFFIX_FILES[0])).rejects.toBe(refused);
    expect(await textOf(files, 'styles')).toBe('{"samples":{"A":"old"}}');
    expect(await textOf(files, 'compile')).toBe('{"documentSuffix":"last"}');
  });
});

describe('the typography file', () => {
  it('gives the preset that the project names, and what it keeps of each style', async () => {
    const files = holding('typography', '{"preset":"Serif","styles":{"A1":{"size":2}}}');
    expect(await readTypography(files, DIR)).toEqual({
      preset: 'Serif',
      styles: { A1: { size: 2 } },
    });
  });

  it('gives no preset and no style where there is no file, or it makes no sense', async () => {
    expect(await readTypography(memoryFiles().promises, DIR)).toEqual({ styles: {} });
    const files = holding('typography', '{"preset":7,"styles":null}');
    expect(await readTypography(files, DIR)).toEqual({ styles: {} });
  });

  it('is there only while it keeps something', async () => {
    const files = memoryFiles().promises;
    await writeTypography(files, DIR, { preset: 'Serif', styles: {} });
    expect(await textOf(files, 'typography')).toBe('{\n  "preset": "Serif"\n}\n');
    await writeTypography(files, DIR, { styles: { A1: { size: 2 } } });
    expect(await readTypography(files, DIR)).toEqual({ styles: { A1: { size: 2 } } });
    await writeTypography(files, DIR, { styles: {} });
    expect(await textOf(files, 'typography')).toBeUndefined();
  });
});
