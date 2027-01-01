/**
 * The files of the tests' fixture project. scriv-tools' library makes them from the values here each
 * time that a test file loads, so the fixture holds nothing that another program wrote.
 */
import * as path from 'node:path';
import {
  addCustomField,
  addItem,
  addProjectStyle,
  createProject,
  deleteFormat,
  derivedIds,
  draftFolder,
  listFormats,
  memoryFiles,
  newFormat,
  newLayoutDesign,
  newStyleDesign,
  saveProject,
  setFormatChoices,
  setFormatDesign,
  setSectionTypes,
} from 'scriv-tools';
import type { BinderItem, Project, Scrformat, WrittenParagraph } from 'scriv-tools';
import { openProject, saveParagraphs } from './open-project.ts';

/** The folder in memory that the fixture is made in. */
const MADE_IN = path.join(path.sep, 'made');

/** The name of the fixture, and of its compile format. */
const NAME = 'Fixture';
const FORMAT = 'Fixture Format';

/** The day that each date of the fixture says, and the offset from UTC that they are written in. */
const NOW = new Date('2026-10-31T05:13:04Z');
const OFFSET = -240;

/** The files that the fixture holds, of those that a project has: its lists, texts and compile. */
const HELD =
  /^(?:Fixture\.scrivx|Files\/styles\.xml|Files\/Data\/[^/]+\/.+|Settings\/compile\.xml|Settings\/Compile Formats\/.+)$/;

/** The styles of the project, by the IDs that the tests name. */
const STYLES = [
  { id: 'S-HEADING', name: 'Heading 1', type: 'Para+Char' },
  { id: 'S-CODESPAN', name: 'Code Span', type: 'Char' },
  { id: 'S-CODEBLOCK', name: 'Code Block', type: 'Para+Char' },
  { id: 'S-QUOTE', name: 'Block Quote', type: 'Para' },
  { id: 'S-BULLETS', name: 'Bullet List', type: 'Para' },
  { id: 'S-MARKED', name: 'Marked', type: 'Para' },
] as const;

/** Two sections with an empty line between them. */
const DOUBLE = { type: 'Double', text: '' } as const;
const APART = {
  before: DOUBLE,
  between: DOUBLE,
  afterOverride: { use: false, type: 'Single', text: '' },
} as const;

/** What the compile format sets besides its layouts and styles: Markdown for Pandoc, and no more. */
const FORMAT_SETTINGS = {
  supportedTypes: ['mmd'],
  formattingOptions: { notesBeforeText: false, includeSubtitles: false },
  separatorSettings: { folderSeparators: APART, textSeparators: APART },
  transformations: {
    removeSmartPunctuation: true,
    plainTextConversion: { state: 'Off', conversion: 'Para' },
    underlineHyperlinks: true,
    outlineIndent: { state: 'Off', indent: '18.0' },
  },
  replacements: [],
  mmd: {
    metadata: [{ isProjectMetadataPlaceholder: true, value: '' }],
    blockQuoteStyleId: 'F-QUOTE',
    codeBlockStyleId: 'F-CODEBLOCK',
    codeSpanId: 'F-CODESPAN',
    latexDocumentClass: 'Memoir',
    usePandocSyntax: true,
  },
  postProcessing: { enabled: false },
} satisfies Partial<Scrformat>;

/** The text of each item that has one, by its ID. */
const TEXTS: Readonly<Record<string, WrittenParagraph[]>> = {
  INTRO: [{ text: [{ text: 'Hello “world” — fine… – it’s' }] }],
  UNTITLED: [
    { style: 'Heading 1', text: [{ text: 'First line' }] },
    { style: 'Heading 1', text: [{ text: 'more' }] },
  ],
};

/** Puts the items in the Draft folder, the one folder of the binder. */
function addItems(project: Project): void {
  const draft = draftFolder(project);
  draft.id = 'DRAFT';
  draft.children = [];
  project.binder = [draft];
  const add = (parent: BinderItem, type: 'Text' | 'Folder', id: string, title?: string) => {
    const item = addItem(project, type, title, { parent });
    item.id = id;
    return item;
  };
  const part = add(draft, 'Folder', 'PART', 'Part');
  add(part, 'Text', 'INTRO', 'Intro').metadata!.custom.targetfile = 'intro.md';
  add(draft, 'Text', 'UNTITLED');
  add(draft, 'Text', 'SKIPPED', 'Skipped').metadata!.includeInCompile = false;
}

/** Gives the project its lists: section types, styles, labels, statuses and custom fields. */
function setLists(project: Project): void {
  setSectionTypes(project, {
    definitions: [
      { id: 'T-HEADING', name: 'Heading' },
      { id: 'T-SECTION', name: 'Section' },
    ],
    levels: { folders: ['T-HEADING'], containers: ['T-SECTION'], files: ['T-SECTION'] },
  });
  project.styles = [];
  for (const { id, name, type } of STYLES) {
    addProjectStyle(project, name, type).id = id;
  }
  project.labelSettings.labels = [
    { id: '-1', name: 'No Label' },
    { id: '1', name: 'Blue' },
  ];
  project.statusSettings.statuses = [
    { id: '-1', name: 'No Status' },
    { id: '2', name: 'Done' },
  ];
  addCustomField(project, 'TargetFile');
  addCustomField(project, 'Ready', 'Checkbox');
  addCustomField(project, 'Place', 'List');
  project.customFields.at(-1)!.listOptions = {
    none: 'Unassigned',
    options: [{ id: '1', name: 'Renderer' }],
  };
}

/** Gives the project its one compile format, in the place of those of a new project. */
async function setFormat(project: Project) {
  const others = await listFormats(project);
  for (const other of others) {
    await deleteFormat(project, other);
  }
  const format = await newFormat(project, FORMAT);
  format.id = 'FMT';
  await setFormatDesign(project, format, {
    layouts: [
      {
        ...newLayoutDesign('Heading'),
        id: 'L-HEADING',
        titles: false,
        prefix: '[<$title>]\n',
      },
      {
        ...newLayoutDesign('Text Section'),
        id: 'L-TEXT',
        titles: false,
        prefix: '::: {file="<$custom:TargetFile>"}\n\n',
        suffix: '\n\n:::',
      },
    ],
    styles: [
      { ...newStyleDesign('Heading 1', 'Para+Char'), id: 'F-HEADING', prefix: '# ' },
      { ...newStyleDesign('Code Span', 'Char'), id: 'F-CODESPAN' },
      {
        ...newStyleDesign('Code Block', 'Para+Char'),
        id: 'F-CODEBLOCK',
        rawMarkup: true,
        prefix: '```',
        suffix: '```',
      },
      { ...newStyleDesign('Block Quote', 'Para'), id: 'F-QUOTE' },
      { ...newStyleDesign('Marked', 'Para'), id: 'F-MARKED', paraPrefix: '| ' },
    ],
  });
  const { styles } = format.model;
  // The layouts keep the look of the text, so they hold no sample of one.
  const sectionLayouts = format.model.sectionLayouts.map(
    ({ formatting: _formatting, ...layout }) => layout,
  );
  format.model = { name: FORMAT, id: format.id, sectionLayouts, styles, ...FORMAT_SETTINGS };
  setFormatChoices(project, format, {
    layouts: { 'T-HEADING': 'L-HEADING', 'T-SECTION': 'L-TEXT' },
  });
  return { formats: [format], removedFormats: others };
}

/** Sets what the compile takes: the project's own title and format, with its footnotes left out. */
function setCompile({ compileSettings }: Project): void {
  const { projectSettings, formats, lastUsedFormats } = compileSettings!;
  projectSettings.content = {
    scope: 'Included',
    filter: { state: 'Off', exclude: false, type: 'Label' },
  };
  projectSettings.options.removeFootnotes = true;
  const metadata = projectSettings.metadata!;
  metadata.abbreviatedTitle = 'Fix';
  metadata.mmd = metadata.fountainTitlePage;
  delete metadata.authors;
  compileSettings!.formats = formats.filter(({ id }) => id === lastUsedFormats.mmd);
}

/** The files of the fixture, by their paths in its folder. */
export async function fixtureFiles(): Promise<[string, Uint8Array][]> {
  const files = memoryFiles();
  const ids = derivedIds(NAME);
  const project = await createProject(MADE_IN, NAME, 'Mac', files, {
    now: NOW,
    ids,
    offset: OFFSET,
    convertLinks: false,
  });
  const newFrom = { ids, now: NOW, offset: OFFSET };
  project.newFrom = newFrom;
  addItems(project);
  setLists(project);
  const changes = await setFormat(project);
  setCompile(project);
  await saveProject(project, changes);
  const open = await openProject(files, project.dir);
  open.project.newFrom = newFrom;
  for (const [id, paragraphs] of Object.entries(TEXTS)) {
    await saveParagraphs(open, id, paragraphs);
  }
  return [...files.all()]
    .map(([file, bytes]): [string, Uint8Array] => [path.relative(project.dir, file), bytes])
    .filter(([file]) => HELD.test(file));
}
