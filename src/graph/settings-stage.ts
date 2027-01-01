/** The Settings stage of the compile graph's catalog: its four groups, and the boxes in each. */
import {
  compileChoicesSchema,
  contentsSettingsSchema,
  countSettingsSchema,
  fileTypeSchema,
  formatDesignSchema,
  STEP_CATALOG,
} from 'scriv-tools';
import { z } from 'zod';
import { BOX_OPTIONS } from './box-options.ts';
import { ALWAYS, box, frame, none } from './node-type.ts';

/** Whether a text is a language tag, such as `fr` or `fr-FR`. */
function isLanguageTag(text: string): boolean {
  try {
    return Intl.getCanonicalLocales(text).length > 0;
  } catch {
    return false;
  }
}

/**
 * The language that a graph keeps. The file reads on each computer, so this asks only for a language
 * tag, and not whether the computer has dates in it.
 */
const languageTag = z.string().refine(isLanguageTag, {
  error: 'it takes a language, or a language and a region, such as fr or fr-FR',
});

const choices = compileChoicesSchema;
const design = formatDesignSchema;

/** What Text to Markdown holds. */
const IN_TEXT_TO_MARKDOWN = {
  /** General Options. */
  'general-options': box(
    choices.pick({
      removeFootnotes: true,
      removeComments: true,
      removeAnnotations: true,
      deleteStruckThrough: true,
      removeTrailingWhitespace: true,
      insertBackLinks: true,
      plainBackLinks: true,
    }),
    STEP_CATALOG.options.runsBack,
    BOX_OPTIONS['general-options'],
  ),
  /** Rich text to Markdown. */
  'rich-text': box(
    choices
      .pick({ convertRichText: true, escapeSpecialCharacters: true, preserveAsRaw: true })
      .extend(design.pick({ usePandocSyntax: true }).shape),
    STEP_CATALOG.options.runsBack,
    BOX_OPTIONS['rich-text'],
  ),
  /** Tables and lists. */
  'tables-and-lists': box(
    choices.pick({ convertLists: true }),
    STEP_CATALOG.options.runsBack,
    BOX_OPTIONS['tables-and-lists'],
  ),
  /** Images, by what the text of a document holds. */
  images: box(none, STEP_CATALOG.options.runsBack, BOX_OPTIONS.images),
  /** Links in the text, and the titles in them. */
  links: box(
    choices.pick({ convertLinks: true, removeHyperlinks: true }).extend(
      design.pick({
        updateTitleLinks: true,
        titleLinksPrefixOnly: true,
        titleLinksExcludeSuffix: true,
        titleLinksOverrideSeparator: true,
        titleLinksSeparator: true,
        titleLinksNewlinesOnly: true,
        titleLinksSuffixOpen: true,
        titleLinksSuffixClose: true,
      }).shape,
    ),
    STEP_CATALOG.options.runsBack,
    BOX_OPTIONS.links,
  ),
  /** Footnotes & Comments. */
  'footnotes-comments': box(
    design.pick({
      annotationPrefix: true,
      annotationSuffix: true,
      useCommentFormat: true,
      commentTemplate: true,
      htmlAnnotations: true,
    }),
    STEP_CATALOG.footnotes.runsBack,
    BOX_OPTIONS['footnotes-comments'],
    { step: 'footnotes' },
  ),
  /** Markup, which only a compile to Plain Text reads. */
  markup: box(none, STEP_CATALOG.options.runsBack, BOX_OPTIONS.markup),
};

/** What Fill in and replace holds. */
const IN_FILL_IN_AND_REPLACE = {
  /** Statistics: what the counts of the placeholders count. */
  statistics: box(
    countSettingsSchema.strict(),
    STEP_CATALOG.placeholders.runsBack,
    BOX_OPTIONS.statistics,
  ),
  /** Placeholders, with the language of the dates and the number words, which the graph keeps. */
  placeholders: box(
    STEP_CATALOG.placeholders.settings
      .extend({
        /**
         * The language of the dates, the times and the number words, such as `fr-FR`. With none, the
         * computer that compiles gives it.
         */
        language: languageTag.optional(),
      })
      .strict(),
    STEP_CATALOG.placeholders.runsBack,
    BOX_OPTIONS.placeholders,
    { step: 'placeholders', inGraph: ['language'] },
  ),
  /** Project Replacements. */
  'project-replacements': box(
    STEP_CATALOG['project-replacements'].settings.strict(),
    STEP_CATALOG['project-replacements'].runsBack,
    BOX_OPTIONS['project-replacements'],
    { kind: 'list', step: 'project-replacements' },
  ),
  /** Format Replacements. */
  'format-replacements': box(
    STEP_CATALOG['format-replacements'].settings.strict(),
    STEP_CATALOG['format-replacements'].runsBack,
    BOX_OPTIONS['format-replacements'],
    { kind: 'list', step: 'format-replacements' },
  ),
  /** Placeholders again: it fills in what the replacements wrote. */
  'late-placeholders': box(
    STEP_CATALOG['late-placeholders'].settings.strict(),
    STEP_CATALOG['late-placeholders'].runsBack,
    {},
    { step: 'late-placeholders' },
  ),
  /** Transformations. */
  transformations: box(
    design.pick({
      removeSmartPunctuation: true,
      plainTextConversion: true,
      outlineIndent: true,
      outlineIndentPoints: true,
      superscriptOrdinals: true,
    }),
    STEP_CATALOG.punctuation.runsBack,
    BOX_OPTIONS.transformations,
    { step: 'punctuation' },
  ),
};

/** What Around the text holds. */
const IN_AROUND_THE_TEXT = {
  /** Metadata: the names for placeholders, and the block at the top of the output. */
  metadata: box(
    choices
      .pick({
        projectTitle: true,
        abbreviatedTitle: true,
        author: true,
        forename: true,
        surname: true,
        metadata: true,
      })
      .extend(design.pick({ projectMetadataAt: true }).shape)
      .extend({
        /** The metadata fields that the compile format writes, beside those of the project. */
        formatMetadata: design.shape.metadata,
      })
      .extend(STEP_CATALOG.metadata.settings.pick({ block: true }).shape),
    STEP_CATALOG.metadata.runsBack,
    BOX_OPTIONS.metadata,
    { step: 'metadata' },
  ),
  /** Table of Contents: what its placeholder writes. */
  'table-of-contents': box(
    contentsSettingsSchema.strict(),
    STEP_CATALOG.placeholders.runsBack,
    BOX_OPTIONS['table-of-contents'],
  ),
};

/**
 * What a compile to files does with each file that no page writes any more: it asks to remove them,
 * removes them with no question, or leaves them.
 */
export type LeftFilesChoice = 'ask' | 'remove' | 'leave';

/** The schema of what a compile to files does with each file that no page writes any more. */
const leftFilesSchema: z.ZodType<LeftFilesChoice> = z.enum(['ask', 'remove', 'leave']);

/** What Join and write holds. */
const IN_JOIN_AND_WRITE = {
  /** Separators: what goes between sections. */
  separators: box(
    design.pick({ folderSeparators: true, textSeparators: true }),
    STEP_CATALOG.write.runsBack,
    BOX_OPTIONS.separators,
    ALWAYS,
  ),
  /** Write the files. */
  write: box(
    design
      .pick({
        documentSuffix: true,
        latexDocumentClass: true,
        latexHeader: true,
        latexBeginDocument: true,
        latexFooter: true,
      })
      .extend(STEP_CATALOG.write.settings.pick({ targetFileField: true }).shape)
      .extend({
        /** The file type that the compile writes its Markdown for. */
        fileType: fileTypeSchema,
        /** What a compile to files does with each file that no page writes any more. */
        leftFiles: leftFilesSchema.optional(),
      }),
    STEP_CATALOG.write.runsBack,
    BOX_OPTIONS.write,
    { ...ALWAYS, step: 'write', inGraph: ['leftFiles'] },
  ),
  /** Processing, which has a switch of its own: Post-process on command-line. */
  processing: box(
    design.pick({
      postProcess: true,
      postProcessRuns: true,
      postProcessScript: true,
      postProcessShell: true,
      postProcessPath: true,
      postProcessArguments: true,
      postProcessEnvironment: true,
    }),
    'one-way',
    BOX_OPTIONS.processing,
    ALWAYS,
  ),
};

/** What Settings holds. */
export const IN_SETTINGS = {
  /** Text to Markdown, whose steps have no order among them. */
  'text-to-markdown': frame(IN_TEXT_TO_MARKDOWN, 'unordered', { step: 'options' }),
  /** Fill in and replace, whose steps run from the top down, and move among themselves. */
  'fill-in-and-replace': frame(IN_FILL_IN_AND_REPLACE, 'move'),
  /** Around the text, whose steps have no order among them. */
  'around-the-text': frame(IN_AROUND_THE_TEXT, 'unordered'),
  /** Join and write, whose steps run in one fixed order. */
  'join-and-write': frame(IN_JOIN_AND_WRITE, 'fixed'),
};

/**
 * The wires of Settings: Text to Markdown leads to Fill in and replace, and that to Join and write.
 * Around the text leads to Join and write too.
 */
export const SETTINGS_WIRES = [
  ['text-to-markdown', 'fill-in-and-replace'],
  ['fill-in-and-replace', 'join-and-write'],
  ['around-the-text', 'join-and-write'],
] as const;

/** The boxes of the four groups of Settings. */
export const IN_SETTINGS_GROUPS = {
  ...IN_TEXT_TO_MARKDOWN,
  ...IN_FILL_IN_AND_REPLACE,
  ...IN_AROUND_THE_TEXT,
  ...IN_JOIN_AND_WRITE,
};
