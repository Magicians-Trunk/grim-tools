import * as path from 'node:path';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import {
  addCustomField,
  draftFolder,
  flatten,
  folderStyle,
  isMarkdownFile,
  memoryFiles,
  openProject,
  saveProject,
  targetFileField,
  textBytes,
  utf8Text,
  writeTemplate,
} from 'scriv-tools';
import type { LooksOutside, MemoryFiles, Project, ReadingName } from 'scriv-tools';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureCopy } from '../../test/fixture-project.ts';
import { SUCCESS_EXIT_CODE } from '../graph/branches.ts';
import { makeProjectSettings } from '../graph/make-project-settings.ts';
import {
  GRIMSPEC_STYLE,
  keptMarkdownStyle,
  writeMarkdownStyle,
} from '../grimspec/feature-files.ts';
import { ownFilesIgnored, WRITTEN_FILES } from '../grimspec/kept-files.ts';
import { COMPILE_CHOICES_FILE } from '../grimspec/preview-place.ts';
import { LEFT_OUT_EXIT_CODE, makeProject } from './make-project.ts';

const OUT = '/out';
const GRIMSPEC = '/work/Fixture.grimspec';
const SOURCE = `${GRIMSPEC}/Fixture.scriv`;
const MADE = '/made/Copy.scriv';
const TEMPLATE = '/templates/Pages.scrivtemplate';

/** The files of the machine, in memory. */
let held: MemoryFiles;
/** The same files, as the run reaches them. */
let machine: FileCalls;

beforeEach(async () => {
  held = memoryFiles([...fixtureCopy(SOURCE)]);
  machine = held.promises;
  await put({ 'a.md': 'First words.\n', 'part/b.md': 'Second words.\n' });
});

/** Puts files in the output folder. */
const put = (texts: Record<string, string>) =>
  held.writeAll(
    Object.entries(texts).map(([name, text]) => [path.join(OUT, name), textBytes(text)]),
  );

/** The rule that gives each file the fixture's Section type. */
const RULES = { all: { match: 'path', pattern: '**', sectionType: 'T-SECTION' } };

/** Runs a node with these settings on these files of the output folder. */
const run = async (
  settings: Record<string, unknown> = {},
  names: readonly string[] = ['a.md', 'part/b.md'],
  readings?: ReadonlyMap<string, ReadingName>,
  looksOutside?: LooksOutside,
  { grimspec }: { grimspec?: string } = { grimspec: GRIMSPEC },
) =>
  makeProject({
    settings: makeProjectSettings.parse({ project: MADE, ingest: { rules: RULES }, ...settings }),
    files: names.map((name) => path.resolve(OUT, name)),
    outputFolder: OUT,
    source: await openProject(SOURCE, machine),
    grimspec,
    fileSystem: machine,
    device: 'Adas-Mac',
    ...(readings === undefined ? {} : { readings }),
    looksOutside,
  });

const made = () => openProject(MADE, machine);

/** The fixture's files at a path, with the ID of its Section type changed. */
const withOtherType = (dir: string) =>
  fixtureCopy(dir).map(([file, bytes]): [string, Uint8Array] =>
    ['.scrivx', '.xml'].includes(path.extname(file))
      ? [file, textBytes(utf8Text(bytes).text.replaceAll('T-SECTION', 'T-PAGE'))]
      : [file, bytes],
  );

/** Each item of the project whose field names a Markdown file. */
const fileItems = (project: Project) =>
  flatten(project.binder).filter(({ metadata }) =>
    isMarkdownFile(metadata?.custom[targetFileField(project)!] ?? ''),
  );

/** The text of an item that links to an image outside the project. */
const LINKED = String.raw`{\rtf1\ansi \{$SCRImageLink[w:1;h:1]=/far/gone.png\}\
\
First words.}`;

/** The path and the section type of each of those items. */
const filesOf = (project: Project) =>
  fileItems(project).map(({ metadata }) => [
    metadata?.custom[targetFileField(project)!],
    metadata?.sectionType?.id,
  ]);

/** What each file under a folder holds, by its path. */
const under = (folder: string) =>
  Object.fromEntries(
    [...held.all()]
      .filter(([file]) => file.startsWith(folder))
      .map(([file, bytes]) => [file, utf8Text(bytes).text]),
  );

/** Whether the folder of the new project holds that project alone. */
const madeAlone = () => Object.keys(under('/made')).every((file) => file.startsWith(`${MADE}/`));

describe('makeProject', () => {
  it("makes a new project with the source's section types, from each file", async () => {
    const source = under(SOURCE);
    const { exitCode, artifact, said } = await run();
    const project = await made();
    expect(exitCode).toBe(SUCCESS_EXIT_CODE);
    expect(filesOf(project)).toEqual([
      ['a.md', 'T-SECTION'],
      ['part/b.md', 'T-SECTION'],
    ]);
    expect(artifact.written).toContain(path.join(MADE, 'Copy.scrivx'));
    expect(new Set(artifact.written)).toEqual(new Set(Object.keys(under(MADE))));
    expect(artifact.written.at(-1)).toBe(path.join(MADE, 'Copy.scrivx'));
    expect(said[0]).toBe(`The node makes 3 new items in ${MADE}, and changes 0.`);
    expect(under(SOURCE)).toEqual(source);
    expect(madeAlone()).toBe(true);
  });

  it('takes only the Markdown files that the node takes', async () => {
    await put({ 'c.md': 'Not taken.\n', 'image.png': 'pixels' });
    const { said } = await run({}, ['a.md', 'image.png']);
    expect(filesOf(await made())).toEqual([['a.md', 'T-SECTION']]);
    expect(said[0]).toBe(`The node makes 1 new item in ${MADE}, and changes 0.`);
  });

  it('gives a new project a TargetFile field where the source has none', async () => {
    const source = await openProject(SOURCE, machine);
    source.customFields.length = 0;
    await saveProject(source);
    await run();
    expect(filesOf(await made()).map(([file]) => file)).toEqual(['a.md', 'part/b.md']);
  });

  describe('from a template', () => {
    /** The template's section type, which the source does not have. */
    const TEMPLATE_RULES = { all: { ...RULES.all, sectionType: 'T-PAGE' } };

    beforeEach(async () => {
      await held.writeAll(withOtherType('/other/Fixture.scriv'));
      const other = await openProject('/other/Fixture.scriv', machine);
      addCustomField(other, 'From the template');
      await saveProject(other);
      await writeTemplate(
        other,
        TEMPLATE,
        { title: 'Pages', category: 'Blank', icon: { preset: 'Blank' }, includeStyles: true },
        machine,
      );
    });

    it("makes a new project with the template's fields and section types", async () => {
      await run({ template: TEMPLATE, ingest: { rules: TEMPLATE_RULES } });
      const project = await made();
      expect(project.customFields.map(({ title }) => title)).toContain('From the template');
      expect(filesOf(project)).toEqual([
        ['a.md', 'T-PAGE'],
        ['part/b.md', 'T-PAGE'],
      ]);
    });

    it("leaves out the documents of the template's Draft, with their files", async () => {
      const { files } = await openProject('/other/Fixture.scriv', machine);
      expect([...files.stamps().keys()].some((file) => file.includes('/INTRO/'))).toBe(true);
      const { artifact } = await run({ template: TEMPLATE, ingest: { rules: TEMPLATE_RULES } });
      const { children } = draftFolder(await made());
      expect(children.map(({ title }) => title)).toEqual(['a', 'part']);
      expect(artifact.written.filter((file) => file.includes('/INTRO/'))).toEqual([]);
    });

    it('refuses a rule with a section type that only the source has, and writes nothing', async () => {
      await expect(run({ template: TEMPLATE })).rejects.toThrow(
        `The rule "all" gives the section type T-SECTION, which ${MADE} does not have.`,
      );
      expect(under('/made')).toEqual({});
    });
  });

  it('refuses a rule with a style that the project does not have, and writes nothing', async () => {
    const note = { match: 'prefix', text: 'Note:', style: 'Gone' };
    await expect(run({ ingest: { rules: { ...RULES, note } } })).rejects.toThrow(
      `The rule "note" gives the style "Gone", which ${MADE} does not have.`,
    );
    expect(under('/made')).toEqual({});
  });

  it('takes a rule with a style that the project has', async () => {
    const [{ name: style } = { name: '' }] = (await openProject(SOURCE, machine)).styles;
    const note = { match: 'prefix', text: 'Note:', style };
    const { exitCode } = await run({ ingest: { rules: { ...RULES, note } } });
    expect(exitCode).toBe(SUCCESS_EXIT_CODE);
  });

  it('keeps each path in the field that the settings name', async () => {
    const source = await openProject(SOURCE, machine);
    const field = addCustomField(source, 'Path');
    await saveProject(source);
    await run({ ingest: { rules: RULES, field } });
    const items = flatten((await made()).binder);
    expect(items.flatMap(({ metadata }) => metadata?.custom[field] ?? [])).toEqual([
      'a.md',
      'part',
      'part/b.md',
    ]);
  });

  it('stops where the project does not have the field that the settings name', async () => {
    await expect(run({ ingest: { rules: RULES, field: 'path' } })).rejects.toThrow(
      `${MADE} has no custom field with the ID "path"`,
    );
    expect(under('/made')).toEqual({});
  });

  it('takes the files into a project that is there again', async () => {
    await run();
    const [first] = draftFolder(await made()).children;
    await put({ 'a.md': 'Changed words.\n', 'C.MD': 'Third words.\n' });
    const { exitCode, said } = await run({}, ['a.md', 'part/b.md', 'C.MD']);
    const project = await made();
    expect(exitCode).toBe(SUCCESS_EXIT_CODE);
    expect(said[0]).toBe(`The node makes 1 new item in ${MADE}, and changes 1.`);
    expect(draftFolder(project).children[0]!.id).toBe(first!.id);
    expect(filesOf(project).map(([file]) => file)).toEqual(['a.md', 'part/b.md', 'C.MD']);
  });

  it('takes the look for the linked images outside a project that is there from its caller', async () => {
    await run();
    const [first] = draftFolder(await made()).children;
    const page = path.join(MADE, 'Files', 'Data', first!.id, 'content.rtf');
    await held.writeAll([[page, textBytes(LINKED)]]);
    await put({ 'a.md': 'MISSING_IMAGE:/far/gone.png\n\nChanged words.\n' });
    const looksOutside = vi.fn<LooksOutside>(async () => [false]);
    const { exitCode } = await run({}, ['a.md'], undefined, looksOutside);
    expect(exitCode).toBe(SUCCESS_EXIT_CODE);
    expect(looksOutside.mock.calls.map(([files]) => files)).toEqual([['/far/gone.png']]);
  });

  it('puts a new project in the place of the one that is there', async () => {
    await run();
    const [first] = draftFolder(await made()).children;
    const { artifact } = await run({ whenThere: 'make-again' }, ['a.md']);
    const project = await made();
    expect(filesOf(project).map(([file]) => file)).toEqual(['a.md']);
    expect(draftFolder(project).children[0]!.id).not.toBe(first!.id);
    expect(artifact.removed).toContain(path.join(MADE, 'Files/Data', first!.id, 'content.rtf'));
    expect(madeAlone()).toBe(true);
  });

  it('puts the project that was there back when a write of the new one fails', async () => {
    await run();
    const before = under(MADE);
    const rename = machine.rename.bind(machine);
    vi.spyOn(machine, 'rename').mockImplementation(async (from, to) => {
      if (to.endsWith('.scrivx')) {
        throw new Error('The disk is full.');
      }
      await rename(from, to);
    });
    await expect(run({ whenThere: 'make-again' }, ['a.md'])).rejects.toThrow('The disk is full.');
    expect(under('/made')).toEqual(before);
  });

  it('leaves no part of a new project when a write of it fails', async () => {
    vi.spyOn(machine, 'rename').mockRejectedValue(new Error('The disk is full.'));
    await expect(run({}, ['a.md'])).rejects.toThrow('The disk is full.');
    expect(under('/made')).toEqual({});
  });

  it('makes no project again over one that an earlier run left aside', async () => {
    await run();
    await held.writeAll([[`${MADE}.replaced/Copy.scrivx`, textBytes('The project before.')]]);
    await expect(run({ whenThere: 'make-again' })).rejects.toThrow(
      `${MADE}.replaced is there, which an earlier run left when it stopped part way.`,
    );
  });

  it.each(['ingest', 'make-again'])(
    'with %s, changes no project that Scrivener has open',
    async (whenThere) => {
      await run();
      await held.writeAll([[`${MADE}/Files/user.lock`, textBytes('')]]);
      const before = under(MADE);
      await expect(run({ whenThere })).rejects.toThrow(`Scrivener has ${MADE} open`);
      expect(under(MADE)).toEqual(before);
    },
  );

  it('stops on a project that is there, by its name, and changes nothing', async () => {
    await run();
    const before = under(MADE);
    await expect(run({ whenThere: 'stop' })).rejects.toThrow(`${MADE} is there already`);
    expect(under(MADE)).toEqual(before);
  });

  it.each(['ingest', 'make-again', 'stop'])(
    'never changes the project that the compile reads, with %s',
    async (whenThere) => {
      const before = under(SOURCE);
      await expect(run({ project: SOURCE, whenThere })).rejects.toThrow(
        `${SOURCE} is the project that the compile reads.`,
      );
      expect(under(SOURCE)).toEqual(before);
    },
  );

  it('stops when the look at the project fails', async () => {
    const stat = machine.stat.bind(machine);
    vi.spyOn(machine, 'stat').mockImplementation(async (at) => {
      if (at === MADE) {
        throw Object.assign(new Error('Not allowed.'), { code: 'EACCES' });
      }
      return stat(at);
    });
    await expect(run()).rejects.toThrow('Not allowed.');
  });

  it('stops with no Markdown file to take', async () => {
    await expect(run({}, ['image.png'])).rejects.toThrow('takes no Markdown or MDX file');
    expect(under('/made')).toEqual({});
  });

  it('stops on a file outside the output folder', async () => {
    await expect(run({}, ['/elsewhere/a.md'])).rejects.toThrow(
      '/elsewhere/a.md is not in the output folder /out',
    );
  });

  it('stops on a project that is there with no field for the paths', async () => {
    await run();
    const project = await made();
    project.customFields.length = 0;
    await saveProject(project);
    await expect(run()).rejects.toThrow(`${MADE} has no TargetFile field`);
  });

  it('stops where two items keep the path of one file, and changes nothing', async () => {
    await run();
    const project = await made();
    for (const { metadata } of fileItems(project)) {
      metadata!.custom[targetFileField(project)!] = 'a.md';
      metadata!.includeInCompile = false;
    }
    await saveProject(project);
    const before = under(MADE);
    await expect(run()).rejects.toThrow('a.md');
    expect(under(MADE)).toEqual(before);
  });

  it('fails where a change to a file did not come in, and says which', async () => {
    await run();
    const project = await made();
    for (const { metadata } of fileItems(project)) {
      metadata!.custom[targetFileField(project)!] = 'a.md';
    }
    await saveProject(project);
    const { exitCode, artifact, said } = await run();
    expect(exitCode).toBe(LEFT_OUT_EXIT_CODE);
    expect(artifact.warnings[0]!.message).toContain('a.md: a change to');
    expect(said).toContain(artifact.warnings[0]!.message);
  });

  it('names a style that the compile format gets', async () => {
    await put({ 'a.md': 'Words.\n\n<div>raw</div>\n' });
    const { artifact } = await run({ ingest: { rules: {} } }, ['a.md']);
    expect(artifact.warnings).toEqual([
      {
        message:
          'The node adds the style "Raw Markup" to the compile format "Fixture Format", which writes its text as it stands.',
      },
    ]);
  });

  it('says which links to files stay addresses, and why', async () => {
    await put({ 'a.md': 'See [it](part/b.md#gone).\n' });
    const settings = path.join(SOURCE, 'Settings/compile.xml');
    const text = utf8Text(held.all().get(settings)!).text;
    const linked = text.replace('<Options>', '<Options><ConvertLinksToMMD>Yes</ConvertLinksToMMD>');
    expect(linked).not.toBe(text);
    await held.writeAll([[settings, textBytes(linked)]]);
    const { exitCode, said } = await run();
    expect(exitCode).toBe(0);
    expect(said).toContain(
      'a.md: the link "it" to part/b.md#gone stays an address, since no item starts at that heading.',
    );
  });

  it('names each title that changes', async () => {
    const format = path.join(SOURCE, 'Settings/Compile Formats/Fixture Format.scrformat');
    const text = utf8Text(held.all().get(format)!).text;
    const titled = text
      .replaceAll('<Include Text="Yes"/>', '<Include Titles="Yes" Text="Yes"/>')
      .replaceAll(/<(Prefix|Suffix)[^>]*><!\[CDATA\[\{.*?<\/\1>/gs, '');
    await held.writeAll([[format, textBytes(titled)]]);
    await put({ 'a.md': '# Old title\n\nWords.\n' });
    await run({}, ['a.md']);
    const { id } = fileItems(await made())[0]!;
    await put({ 'a.md': '# New title\n\nWords.\n' });
    const { artifact } = await run({}, ['a.md']);
    expect(artifact.warnings).toEqual([
      { message: `The title of [${id}] changes from "Old title" to "New title".` },
    ]);
  });
});

/** The text of an item of the project that the node makes. */
const page = (id: string) => path.join(MADE, 'Files/Data', id, 'content.rtf');

/** Runs a node of a project that no `.grimspec` keeps. */
const alone = (whenThere: string) => run({ whenThere }, undefined, undefined, undefined, {});

/** Makes the project, then a person writes in its first page. */
async function changed() {
  await run();
  const [first] = draftFolder(await made()).children;
  const file = page(first!.id);
  const text = utf8Text(await machine.readFile(file)).text;
  expect(text).toContain('First words.');
  await held.writeAll([[file, textBytes(text.replace('First words.', 'My own words.'))]]);
  return { id: first!.id, title: first!.title, file };
}

describe('a project that something else changed since the node made it', () => {
  it('is not replaced by a new one, and the run says what to do', async () => {
    const { file } = await changed();
    const before = under('/made');
    await expect(run({ whenThere: 'make-again' })).rejects.toThrow(
      `Something else changed ${MADE} since the node last made it, so the node does not replace it.`,
    );
    expect(under('/made')).toEqual(before);
    expect(before[file]).toContain('My own words.');
  });

  it('is not replaced with a document that only it has', async () => {
    await run();
    await held.writeAll([[page('MINE'), textBytes('{\\rtf1 Mine}')]]);
    await expect(run({ whenThere: 'make-again' })).rejects.toThrow('Something else changed');
  });

  it('is replaced where only the state of the window changed', async () => {
    await run();
    await held.writeAll([[path.join(MADE, 'Settings/ui.plist'), textBytes('<plist/>')]]);
    expect((await run({ whenThere: 'make-again' })).exitCode).toBe(SUCCESS_EXIT_CODE);
    // The new project is the node's own again.
    expect((await run({ whenThere: 'make-again' })).exitCode).toBe(SUCCESS_EXIT_CODE);
  });

  it('names each text that a file takes the place of, and keeps it in a snapshot', async () => {
    const { id, title } = await changed();
    const { artifact } = await run();
    const said = `Something else changed the text of "${title}" [${id}] in ${MADE} since the node last wrote it, and a file takes its place.`;
    expect(artifact.warnings).toEqual([{ message: expect.stringContaining(said) }]);
    const snapshots = under(path.join(MADE, 'Snapshots', `${id}.snapshots`));
    expect(Object.values(snapshots).join('\n')).toContain('My own words.');
    // The text is the file's again, so the next run has nothing to say.
    expect((await run()).artifact.warnings).toEqual([]);
  });

  it("is not replaced after a run that kept a person's text in a snapshot", async () => {
    await changed();
    await run();
    const before = under('/made');
    await expect(run({ whenThere: 'make-again' })).rejects.toThrow('Something else changed');
    expect(under('/made')).toEqual(before);
  });

  it("is not replaced after a run that saved a person's title with its own changes", async () => {
    await run();
    const project = await made();
    draftFolder(project).children[0]!.title = 'My title';
    await saveProject(project);
    await put({ 'part/b.md': 'Changed words.\n' });
    await run();
    await expect(run({ whenThere: 'make-again' })).rejects.toThrow('Something else changed');
    expect(draftFolder(await made()).children[0]!.title).toBe('My title');
  });

  it('is not replaced where the change comes while the node reads its files', async () => {
    await run();
    const [first] = draftFolder(await made()).children;
    const read = machine.readFile.bind(machine);
    vi.spyOn(machine, 'readFile').mockImplementation(async (from, ...how) => {
      if (from === path.join(OUT, 'part/b.md')) {
        await held.writeAll([[page(first!.id), textBytes('{\\rtf1 My own words.}')]]);
      }
      return await read(from, ...how);
    });
    await expect(run({ whenThere: 'make-again' })).rejects.toThrow('Something else changed');
    expect(under('/made')[page(first!.id)]).toContain('My own words.');
  });

  it('says nothing of a text that only its file changed', async () => {
    await run();
    await put({ 'a.md': 'Changed words.\n' });
    expect((await run()).artifact.warnings).toEqual([]);
  });

  it('is any that git does not have, where no `.grimspec` keeps a record', async () => {
    await alone('ingest');
    await expect(alone('make-again')).rejects.toThrow('Something else changed');
  });

  it('is one whose record could not be written, and the run says so', async () => {
    const rename = machine.rename.bind(machine);
    vi.spyOn(machine, 'rename').mockImplementation(async (from, to) => {
      if (to.endsWith(WRITTEN_FILES)) {
        throw new Error('The disk is full.');
      }
      await rename(from, to);
    });
    const { artifact } = await run();
    expect(artifact.warnings).toEqual([
      { message: expect.stringContaining('could not keep a record of the project') },
    ]);
    await expect(run({ whenThere: 'make-again' })).rejects.toThrow('Something else changed');
  });
});

describe('a project that the node makes in a `.grimspec`', () => {
  const HOLDER = '/made/Copy.grimspec';
  const INSIDE = `${HOLDER}/Copy.scriv`;
  const CHOICES = `${HOLDER}/${COMPILE_CHOICES_FILE}`;
  /** Files whose lists and tables are not as Scrivener writes them. */
  const STYLED = {
    'a.md': '- one\n- two\n    - inner\n\n1) first\n2) second\n',
    'part/b.md': '| A | B |\n|---|---|\n| 1 | 2 |\n',
  };
  const inGrimSpec = (settings: Record<string, unknown> = {}) =>
    run({ project: HOLDER, ...settings });

  /** What the `.grimspec` keeps of how its compile writes lists and tables. */
  const keptStyle = async () => keptMarkdownStyle(machine, INSIDE);

  beforeEach(() => put(STYLED));

  it('keeps the style of the lists and tables of its files, and git ignores what is one computer', async () => {
    const { artifact, said } = await inGrimSpec();
    expect(await keptStyle()).toEqual({
      ...GRIMSPEC_STYLE,
      ...(await folderStyle(machine, OUT)),
    });
    expect(await keptStyle()).toMatchObject({ listMark: '-', numberMark: ')' });
    expect(filesOf(await openProject(INSIDE, machine)).map(([file]) => file)).toEqual([
      'a.md',
      'part/b.md',
    ]);
    expect(new Set(artifact.written)).toEqual(new Set(Object.keys(under(HOLDER))));
    expect(under(HOLDER)[`${HOLDER}/.gitignore`]).toBe(ownFilesIgnored(''));
    expect(said[0]).toContain(`in ${HOLDER}, and changes 0.`);
  });

  it('gives its files back as they were', async () => {
    await inGrimSpec();
    const { said } = await inGrimSpec();
    expect(said[0]).toBe(`The node makes 0 new items in ${HOLDER}, and changes 0.`);
  });

  it('keeps nothing where the files write lists and tables as Scrivener does', async () => {
    await put({ 'a.md': 'First words.\n', 'part/b.md': 'Second words.\n' });
    const { artifact } = await inGrimSpec();
    expect(Object.keys(under(HOLDER))).not.toContain(CHOICES);
    expect(artifact.written).not.toContain(CHOICES);
  });

  it('keeps the style that a person chose, when the files come in again and when it is made again', async () => {
    await inGrimSpec();
    const chosen = { ...(await keptStyle()), listMark: '+' as const };
    await writeMarkdownStyle(machine, INSIDE, chosen);
    await inGrimSpec();
    expect(await keptStyle()).toEqual(chosen);
    await inGrimSpec({ whenThere: 'make-again' });
    expect(await keptStyle()).toEqual(chosen);
  });

  it('passes over the files that the node ignores', async () => {
    await inGrimSpec({ ingest: { rules: RULES, ignore: ['a.md'] } });
    expect((await keptStyle()).listMark).toBe(GRIMSPEC_STYLE.listMark);
  });

  it('leaves no `.grimspec` where the project can not be made', async () => {
    vi.spyOn(machine, 'writeFile').mockRejectedValue(new Error('The disk is full.'));
    await expect(inGrimSpec()).rejects.toThrow('The disk is full.');
    expect(under('/made')).toEqual({});
  });

  it('is never the project that the compile reads', async () => {
    const before = under(GRIMSPEC);
    await expect(run({ project: GRIMSPEC })).rejects.toThrow(
      `${GRIMSPEC} is the project that the compile reads.`,
    );
    expect(under(GRIMSPEC)).toEqual(before);
  });

  it('says that the style stays out where the Draft has text and the `.grimspec` keeps none', async () => {
    await put({ 'a.md': 'First words.\n', 'part/b.md': 'Second words.\n' });
    expect((await inGrimSpec()).said.join('\n')).not.toContain('take their style');
    expect((await inGrimSpec()).said.join('\n')).not.toContain('take their style');
    await put(STYLED);
    const { said, artifact } = await inGrimSpec();
    const line = `The files write lists or tables in another way than ${HOLDER} does. Its Draft had text already, so it does not take their style.`;
    expect(said).toContain(line);
    expect(artifact.warnings).toContainEqual({ message: line });
    expect(await keptStyle()).toEqual(GRIMSPEC_STYLE);
  });

  describe('beside the `.scriv` that the node made before', () => {
    beforeEach(() => run());

    it('takes that one in, with the style of the files, and makes no second', async () => {
      const ids = fileItems(await made()).map(({ id }) => id);
      const { said, artifact } = await inGrimSpec();
      expect(under(MADE)).toEqual({});
      expect(fileItems(await openProject(INSIDE, machine)).map(({ id }) => id)).toEqual(ids);
      expect(said.slice(0, 2)).toEqual([
        `The node makes 0 new items in ${HOLDER}, and changes 0.`,
        `The node moves ${MADE} into ${HOLDER}.`,
      ]);
      expect(await keptStyle()).toEqual({
        ...GRIMSPEC_STYLE,
        ...(await folderStyle(machine, OUT)),
      });
      expect(new Set(artifact.written)).toEqual(new Set(Object.keys(under(HOLDER))));
      expect(artifact.removed).toEqual([MADE]);
      expect(under(HOLDER)[`${HOLDER}/.gitignore`]).toBe(ownFilesIgnored(''));
    });

    it('knows it as its own after the move', async () => {
      await inGrimSpec();
      const { said } = await inGrimSpec({ whenThere: 'make-again' });
      expect(said[0]).toContain(`in ${HOLDER}, and changes 0.`);
    });

    it('puts a new one in its place, in the `.grimspec`', async () => {
      await inGrimSpec({ whenThere: 'make-again' });
      expect(under(MADE)).toEqual({});
      expect(await keptStyle()).toEqual({
        ...GRIMSPEC_STYLE,
        ...(await folderStyle(machine, OUT)),
      });
    });

    it('takes one with no record in too, and keeps its own style', async () => {
      const { said } = await run({ project: HOLDER }, undefined, undefined, undefined, {});
      expect(under(MADE)).toEqual({});
      expect(said.join('\n')).toContain('it does not take their style');
    });

    it('stops where the settings say to stop, and moves nothing', async () => {
      const before = under('/made');
      await expect(inGrimSpec({ whenThere: 'stop' })).rejects.toThrow(`${MADE} is there already`);
      expect(under('/made')).toEqual(before);
    });

    it('stops on a link, which a move would take alone', async () => {
      const lstat = machine.lstat.bind(machine);
      const realpath = machine.realpath.bind(machine);
      vi.spyOn(machine, 'lstat').mockImplementation(async (at) =>
        Object.assign(await lstat(at), { isSymbolicLink: () => at === MADE }),
      );
      vi.spyOn(machine, 'realpath').mockImplementation((at) =>
        at === MADE ? Promise.resolve('/made/Real.scriv') : realpath(at),
      );
      await expect(inGrimSpec()).rejects.toThrow(`${MADE} is a link to /made/Real.scriv`);
    });

    it('leaves it in its place, and no `.grimspec`, where the move fails', async () => {
      const rename = machine.rename.bind(machine);
      vi.spyOn(machine, 'rename').mockImplementation((from, to) =>
        from === MADE ? Promise.reject(new Error('The disk is full.')) : rename(from, to),
      );
      await expect(inGrimSpec()).rejects.toThrow('The disk is full.');
      expect(madeAlone()).toBe(true);
      expect(fileItems(await made())).toHaveLength(2);
    });

    it('says so where the record can not follow it', async () => {
      let isMoved = false;
      const rename = machine.rename.bind(machine);
      vi.spyOn(machine, 'rename').mockImplementation(async (from, to) => {
        if (isMoved && to.endsWith(WRITTEN_FILES)) {
          throw new Error('The disk is full.');
        }
        await rename(from, to);
        isMoved ||= from === MADE;
      });
      const { said } = await inGrimSpec();
      expect(said[2]).toContain('The node could not keep a record of the project');
    });
  });

  it('has no place for the style in a `.scriv` alone', async () => {
    await run();
    expect(madeAlone()).toBe(true);
  });
});

describe('a file with a place that reads in two ways', () => {
  const LISTED = { 'a.md': '* one\n* two\n', 'c.md': '* three\n' };
  const NAMES = ['a.md', 'c.md', 'part/b.md'];

  /** The source's format has a style that writes the mark of a list. */
  beforeEach(async () => {
    const [file, bytes] = fixtureCopy(SOURCE).find(([name]) => name.endsWith('.scrformat'))!;
    await held.writeAll([[file, textBytes(utf8Text(bytes).text.replace('[| ]', '[* ]'))]]);
    await put(LISTED);
  });

  /** What stops the run, with the ID of each open place. */
  async function stop(settings: Record<string, unknown> = {}) {
    const error = await run(settings, NAMES).then(
      () => new Error('The run made the project.'),
      (failed: Error) => failed,
    );
    const ids = [...error.message.matchAll(/--reading (\w+)=list or/g)].map(([, id]) => id!);
    return { message: error.message, ids };
  }

  it('stops the run before it makes anything, and names each place and its answers', async () => {
    const { message, ids } = await stop();
    expect(ids).toHaveLength(2);
    const [a, c] = ids;
    expect(message.split('\n')).toEqual([
      `The node changes nothing in ${MADE}, since these files have a place that reads in two ways, and no reading is chosen for it.`,
      expect.stringMatching(
        `^a\\.md: line 1, "\\* one", can be a list or paragraphs in the style "Marked"\\. .+ To choose, run grim-tools project compile with --reading ${a}=list or --reading ${a}=style\\.$`,
      ),
      expect.stringMatching(`^c\\.md: line 1, .+ --reading ${c}=list or --reading ${c}=style\\.$`),
    ]);
    expect(under('/made')).toEqual({});
  });

  it.each(['make-again', 'ingest'])(
    'leaves the project that is there as it was, where the node would %s it',
    async (whenThere) => {
      await put({ 'a.md': 'First words.\n' });
      await run({}, ['a.md']);
      await put(whenThere === 'make-again' ? LISTED : {});
      const before = under('/made');
      expect((await stop({ whenThere })).ids).toHaveLength(whenThere === 'ingest' ? 1 : 2);
      expect(under('/made')).toEqual(before);
    },
  );

  it('takes each file in by the reading that the run is given', async () => {
    const { ids } = await stop();
    const [a = '', c = ''] = ids;
    const readings = new Map<string, ReadingName>([
      [a, 'style'],
      [c, 'list'],
    ]);
    const { exitCode, placesRead } = await run({}, NAMES, readings);
    expect(exitCode).toBe(SUCCESS_EXIT_CODE);
    expect(placesRead).toEqual([a, c]);
    expect(filesOf(await made()).map(([file]) => file)).toEqual(NAMES);
    const again = await run({ whenThere: 'ingest' }, NAMES, readings);
    expect(again.said).toContain(
      `The project compiles a.md already, so the items of the file decide how the place ${a} reads.`,
    );
  });

  it('stops on a reading that the place does not have', async () => {
    const [a] = (await stop()).ids;
    await expect(run({}, NAMES, new Map([[a!, 'item']]))).rejects.toThrow(
      `The place ${a} in a.md reads as list or style, not as item.`,
    );
    expect(under('/made')).toEqual({});
  });
});
