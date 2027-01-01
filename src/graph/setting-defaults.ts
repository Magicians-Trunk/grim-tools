/**
 * The default of each setting of a box. For a setting of the compile, it is what Scrivener gives a
 * new project or a new format, which can differ from what a reader takes where the file says
 * nothing. For a setting of the graph's own, it is what the graph takes without the setting.
 */
import {
  COMMENT_FORMAT,
  NEW_PROJECT_CONTENTS,
  newLayoutDesign,
  TARGET_FILE_FIELD,
} from 'scriv-tools';
import type { LayoutDesign } from 'scriv-tools';
import type { z } from 'zod';
import type { NodeSettings, NodeTypeName } from './stage-catalog.ts';

/** A new layout's design, without the ID and the name, which each layout has of its own. */
function newLayout(): Omit<LayoutDesign, 'id' | 'name'> {
  const { id: _id, name: _name, ...design } = newLayoutDesign('');
  return design;
}

/** The settings of a step of a person's own that have a default and that its schema gives none. */
const OWN_STEP = { arguments: [], environment: {} };

/** The settings of the ingest that say which style text takes when it comes back. */
const STYLES_BACK = { fittingStyle: true, originalStyle: true };

/** Scrivener's names for the styles of Markdown text. */
const STYLE_NAMES = {
  quote: 'Block Quote',
  code: 'Code Block',
  codeSpan: 'Code Span',
  strong: 'Strong',
  emphasis: 'Emphasis',
};

/** The separator of a kind of section: none after it, and no text of its own. */
const separators = <Type extends string>(type: Type) => ({
  before: type,
  beforeText: '',
  between: type,
  betweenText: '',
  after: 'None' as const,
  afterText: '',
});

/**
 * The defaults by the type of the box. A setting that is not here has none, or has the one that its
 * schema gives.
 */
export const SETTING_DEFAULTS = {
  'ingest-script': OWN_STEP,
  'check-the-round-trip': { compileAgain: true, stopBeforeSave: false },
  'markdown-folder': { ignore: [] },
  'in-the-project': {
    field: TARGET_FILE_FIELD,
    movedFiles: { compareWith: 'index', likeness: 50 },
  },
  'split-into-sections': { newFileAs: 'items' },
  'give-each-a-style': { mapping: STYLE_NAMES },
  'find-where-each-change-came-from': STYLES_BACK,
  pre: { ...OWN_STEP, includeInPreview: false },
  'compile-group': {
    includeGroupText: false,
    includeSelectionDescendants: false,
    treatAsComplete: false,
    keepsGroup: false,
    group: { kind: 'draft' },
  },
  'included-documents': { scope: 'Included' },
  matter: { lockFrontMatter: false, lockBackMatter: false },
  'section-types': { items: {} },
  'shared-layout': {
    includeSubtitles: true,
    notesBeforeText: true,
    addClosingHashes: true,
    placeholderTitles: false,
    plainPlaceholderTitles: false,
  },
  layout: { ...newLayout(), textSpaceBefore: 0, textSpaceAfter: 0 },
  'style-uses': { blockQuoteStyle: '', codeBlockStyle: '', codeSpanStyle: '', captionStyle: '' },
  style: {
    prefix: '',
    suffix: '',
    paraPrefix: '',
    paraSuffix: '',
    deleteText: false,
    rawMarkup: false,
    spaceBefore: 0,
    spaceAfter: 0,
    bold: false,
    italic: false,
    headerLevel: 0,
  },
  'general-options': {
    removeFootnotes: false,
    removeComments: true,
    removeAnnotations: true,
    deleteStruckThrough: false,
    removeTrailingWhitespace: false,
    insertBackLinks: false,
    plainBackLinks: false,
  },
  'rich-text': {
    convertRichText: false,
    escapeSpecialCharacters: true,
    preserveAsRaw: false,
    usePandocSyntax: false,
  },
  'tables-and-lists': { convertLists: true },
  links: {
    convertLinks: false,
    removeHyperlinks: false,
    updateTitleLinks: true,
    titleLinksPrefixOnly: false,
    titleLinksExcludeSuffix: false,
    titleLinksOverrideSeparator: false,
    titleLinksSeparator: ' - ',
    titleLinksNewlinesOnly: true,
    titleLinksSuffixOpen: '',
    titleLinksSuffixClose: '',
  },
  'footnotes-comments': {
    annotationPrefix: '[',
    annotationSuffix: ']',
    useCommentFormat: false,
    commentTemplate: COMMENT_FORMAT,
    htmlAnnotations: false,
  },
  statistics: {
    excludeFrontMatter: true,
    excludeBackMatter: true,
    allText: true,
    mainText: true,
    notes: false,
    synopses: false,
    footnotes: true,
    annotations: false,
    noSpaces: false,
  },
  'project-replacements': { rows: [] },
  'format-replacements': { rows: [] },
  transformations: {
    removeSmartPunctuation: false,
    plainTextConversion: 'Off',
    outlineIndent: false,
    outlineIndentPoints: 18,
    superscriptOrdinals: false,
  },
  metadata: {
    metadata: [
      { key: 'Title', value: '<$projecttitle>' },
      { key: 'Author', value: '<$author>' },
    ],
    projectMetadataAt: 0,
    formatMetadata: [],
    block: true,
  },
  'table-of-contents': {
    generate: NEW_PROJECT_CONTENTS.generate,
    depth: NEW_PROJECT_CONTENTS.depth,
    title: NEW_PROJECT_CONTENTS.title,
    flat: NEW_PROJECT_CONTENTS.flat,
    boldTopLevel: NEW_PROJECT_CONTENTS.boldTopLevel,
  },
  separators: {
    folderSeparators: separators('PageBreak'),
    textSeparators: separators('Double'),
  },
  write: {
    documentSuffix: '',
    latexDocumentClass: 'Memoir',
    latexHeader: '',
    latexBeginDocument: '',
    latexFooter: '',
  },
  processing: {
    postProcess: false,
    postProcessRuns: 'Script',
    postProcessScript: '',
    postProcessShell: '',
    postProcessPath: '',
    postProcessArguments: '',
    postProcessEnvironment: '',
  },
  post: { ...OWN_STEP, includeInPreview: false },
  'make-project': {
    ingest: {
      rules: {},
      ignore: [],
      field: TARGET_FILE_FIELD,
      mapping: STYLE_NAMES,
      ...STYLES_BACK,
    },
  },
} as const satisfies { readonly [Type in NodeTypeName]?: Readonly<Partial<NodeSettings<Type>>> };

/** A schema of one value, or of an object with its keys, as JSON Schema. */
type JsonSchema = z.core.JSONSchema.BaseSchema;

/** Whether a default is an object, whose keys have defaults of their own. */
const hasKeys = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * JSON Schema of an object, with the default of each key, and of the keys in it. A key keeps the
 * default that its schema gives.
 *
 * @param schema - The schema of the object.
 * @param defaults - The default of each key that has one.
 * @returns A copy of the schema, with the defaults.
 */
export function withDefaults(
  schema: JsonSchema,
  defaults: Readonly<Record<string, unknown>>,
): JsonSchema {
  if (!schema.properties) {
    return schema;
  }
  const properties = Object.entries(schema.properties).map(([key, held]) => {
    const value = defaults[key];
    return [
      key,
      value === undefined || typeof held === 'boolean'
        ? held
        : { default: value, ...(hasKeys(value) ? withDefaults(held, value) : held) },
    ];
  });
  return { ...schema, properties: Object.fromEntries(properties) };
}
