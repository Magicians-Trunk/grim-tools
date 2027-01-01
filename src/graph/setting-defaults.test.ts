import {
  addFormatStyle,
  createProject,
  INGEST_OPTIONS,
  memoryFiles,
  newFormat,
  newLayoutDesign,
  openInMemory,
  readModel,
  saveProject,
  setFormatChoices,
  styleRoles,
} from 'scriv-tools';
import type { IngestOptionId, Project } from 'scriv-tools';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { fixtureModel } from '../../test/fixture-project.ts';
import type { CompileGraph } from './compile-graph.ts';
import { nodeWithId } from './levels.ts';
import { styleNodeId } from './node-ids.ts';
import { scrivenerGraph } from './scrivener-graph.ts';
import { SETTING_DEFAULTS } from './setting-defaults.ts';
import { stageCatalogJsonSchema } from './stage-catalog.ts';

/** A style that the format gains, by its name. */
const STYLE = 'New Style';

/** The keys of a type's settings, each as JSON Schema. */
const keysOf = (type: string) => stageCatalogJsonSchema()[type]!.settings.properties ?? {};

/** The default of an option of the ingest, as the list of its options says it. */
const listed = (id: IngestOptionId) => INGEST_OPTIONS.get(id)!.default;

/**
 * The compile settings of a new project of Scrivener's. One of scriv-tools holds the same, but it
 * converts links, and it writes no metadata.
 */
async function newSettings(): Promise<Project['compileSettings']> {
  const files = memoryFiles();
  const { compileSettings } = await createProject('/new', 'New', 'Mac', files, {
    convertLinks: false,
  });
  const metadata = compileSettings!.projectSettings.metadata!;
  metadata.mmd = metadata.fountainTitlePage;
  return compileSettings;
}

let graph: CompileGraph;
let made: Project;

beforeAll(async () => {
  made = (await fixtureModel()).project;
  const { dir, files } = made;
  made.compileSettings = await newSettings();
  const format = await newFormat(made, 'New');
  addFormatStyle(made, format, STYLE, 'Para+Char');
  addFormatStyle(made, format, 'Strong', 'Char');
  addFormatStyle(made, format, 'Emphasis', 'Char');
  setFormatChoices(made, format);
  await saveProject(made, { formats: [format] });
  graph = await scrivenerGraph(await readModel(await openInMemory(dir, files), 'New'));
});

/** What a node of the new project's graph holds. */
const settingsOf = (id: string) => nodeWithId(graph, id)!.settings;

describe('the default of each setting', () => {
  it.each([
    'included-documents',
    'section-types',
    'shared-layout',
    'style-uses',
    'general-options',
    'tables-and-lists',
    'links',
    'footnotes-comments',
    'statistics',
    'project-replacements',
    'format-replacements',
    'transformations',
    'metadata',
    'table-of-contents',
    'separators',
    'write',
    'matter',
    'rich-text',
    'processing',
  ] as const)('is, in %s, what a new project and a new format of Scrivener hold', (type) => {
    expect(settingsOf(type)).toMatchObject(SETTING_DEFAULTS[type]);
  });

  it('is off for a setting that the settings leave out while it is off', () => {
    const { paraSuffix, ...style } = SETTING_DEFAULTS.style;
    expect(settingsOf(styleNodeId(STYLE))).toEqual({
      ...style,
      id: expect.any(String),
      name: STYLE,
      type: 'Para+Char',
    });
    expect(paraSuffix).toBe('');
  });

  it('is, for what to compile, the whole Draft folder', () => {
    const { group, ...choices } = SETTING_DEFAULTS['compile-group'];
    expect(settingsOf('compile-group')).toEqual(choices);
    expect(group).toEqual({ kind: 'draft' });
  });

  it('is what a new layout holds', () => {
    const { textSpaceBefore, textSpaceAfter, ...layout } = SETTING_DEFAULTS.layout;
    expect(newLayoutDesign('Mine')).toEqual({ ...layout, id: expect.any(String), name: 'Mine' });
    const layouts = Object.values(graph.nodes.layouts.nodes['your-layouts'].nodes);
    expect(layouts).not.toEqual([]);
    for (const { settings } of layouts) {
      expect(settings).toMatchObject({ textSpaceBefore, textSpaceAfter });
    }
  });

  it('is, for the ingest, what its list of options says', () => {
    const { movedFiles } = SETTING_DEFAULTS['in-the-project'];
    expect(movedFiles).toEqual({
      compareWith: listed('ingest/moved-compare-with'),
      likeness: Number(listed('ingest/moved-likeness')),
    });
    expect([listed('ingest/fitting-style'), listed('ingest/original-style')]).toEqual(['On', 'On']);
    expect(SETTING_DEFAULTS['find-where-each-change-came-from']).toEqual({
      fittingStyle: true,
      originalStyle: true,
    });
  });

  it('is, for the styles of an ingest, the ones that it takes with none chosen', () => {
    const { mapping } = SETTING_DEFAULTS['give-each-a-style'];
    expect(styleRoles(made)).toMatchObject(mapping);
  });

  it('stands on its key in the JSON Schema, and on each key in it', () => {
    expect(keysOf('shared-layout').notesBeforeText).toMatchObject({
      type: 'boolean',
      default: true,
    });
    expect(keysOf('in-the-project').movedFiles).toMatchObject({
      properties: { compareWith: { default: 'index' }, likeness: { default: 50 } },
    });
    expect(keysOf('separators').textSeparators).toMatchObject({
      default: SETTING_DEFAULTS.separators.textSeparators,
      properties: { before: { default: 'Double' } },
    });
  });

  it('leaves a default that a schema gives', () => {
    expect(keysOf('make-project').ingest).toMatchObject({
      default: { rules: {} },
      properties: { fittingStyle: { default: true } },
    });
    expect(keysOf('post').runFor).toMatchObject({ default: 'each-file' });
  });

  it('is missing only for a key that has no one value to start from', () => {
    const without = Object.keys(stageCatalogJsonSchema()).flatMap((type) =>
      Object.entries(keysOf(type))
        .filter(([, key]) => typeof key === 'object' && key.default === undefined)
        .map(([key]) => `${type}/${key}`),
    );
    expect(without).toEqual([
      'ingest-script/tool',
      'ingest-script/folder',
      'ingest-script/timeLimit',
      'markdown-folder/folder',
      'make-the-documents/destination',
      'find-where-each-change-came-from/newTitleCase',
      'find-where-each-change-came-from/newHeadingPlace',
      'by-path/match',
      'by-path/pattern',
      'by-path/sectionType',
      'by-front-matter/match',
      'by-front-matter/field',
      'by-front-matter/value',
      'by-front-matter/sectionType',
      'by-shape/match',
      'by-shape/shape',
      'by-shape/sectionType',
      'by-paragraph-start/match',
      'by-paragraph-start/text',
      'by-paragraph-start/style',
      'pre/tool',
      'pre/output',
      'pre/folder',
      'pre/timeLimit',
      'filter/filter',
      'matter/frontMatter',
      'matter/backMatter',
      'contents/documents',
      'section-types/definitions',
      'section-types/levels',
      'section-type/sectionType',
      'section-type/layout',
      'section-type/ownText',
      'section-type/unused',
      'layout/id',
      'layout/name',
      'layout/hashCount',
      'style/id',
      'style/name',
      'style/type',
      'style/unwritten',
      'placeholders/language',
      'metadata/projectTitle',
      'metadata/abbreviatedTitle',
      'metadata/author',
      'metadata/forename',
      'metadata/surname',
      'write/targetFileField',
      'write/fileType',
      'write/leftFiles',
      'post/tool',
      'post/output',
      'post/folder',
      'post/timeLimit',
      'make-project/project',
      'make-project/template',
      'group/name',
    ]);
  });
});
