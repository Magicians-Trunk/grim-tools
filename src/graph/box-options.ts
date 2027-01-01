/**
 * The options of Scrivener's compile that each box of the Compile tab holds, by their IDs in
 * scriv-tools' register, each with the keys of the box's settings that hold its value. An option
 * with no key has no field in the box. An option that two boxes show is in both. The boxes that show
 * no option, such as a step of a person's own, are not here.
 */
import { SETTINGS } from 'scriv-tools';
import type { IngestOptionId, SettingEntry, SettingId } from 'scriv-tools';

/**
 * The options of a box, by their IDs in the register or in the list of ingest options, each with the
 * keys of the box's settings that hold it. A box of one tab takes the IDs of its own list.
 */
export type BoxOptions<
  Key extends string = string,
  Ids extends SettingId | IngestOptionId = SettingId | IngestOptionId,
> = {
  readonly [Id in Ids]?: readonly Key[];
};

/** The register's pane of the placeholders. */
const PLACEHOLDERS_PANE = 'Placeholders';

/** Whether an option is a placeholder, or a form of one, which a text holds. */
const isPlaceholder = ({ pane, placeholders }: SettingEntry): boolean =>
  placeholders !== undefined || pane === PLACEHOLDERS_PANE;

/** Every placeholder of the register, which the text of a document or a setting holds. */
const placeholderOptions: BoxOptions<never, SettingId> = Object.fromEntries(
  [...SETTINGS].filter(([, entry]) => isPlaceholder(entry)).map(([id]) => [id, []]),
);

/** The options that the language of the compile sets, among the placeholders. */
const LANGUAGE_OPTIONS: BoxOptions<'language', SettingId> = {
  'placeholders-project/language': ['language'],
  'placeholders-project/dates-language': ['language'],
  'placeholders-project/number-words-language': ['language'],
};

/** The options of each box, in the order of the register. */
export const BOX_OPTIONS = {
  /** What to compile. */
  'compile-group': {
    'contents/group-draft': ['group'],
    'contents/group-container': ['group'],
    'contents/group-selection': ['group'],
    'contents/group-collection': ['group'],
    'contents/group-search': ['group'],
    'contents/group-kept': ['keepsGroup'],
    'contents/complete-manuscript': ['treatAsComplete'],
    'contents/containing-group': ['includeGroupText'],
    'contents/subdocuments': ['includeSelectionDescendants'],
  },
  /** Include in Compile. */
  'included-documents': {
    'contents/include-in-compile': [],
    'contents/scope-included': ['scope'],
    'contents/scope-excluded': ['scope'],
    'contents/scope-all': ['scope'],
    'section-types/as-is': [],
    'metadata/metadata-document': [],
  },
  /** Filter. */
  filter: {
    'contents/filter': ['filter'],
    'contents/filter-exclude': ['filter'],
    'contents/filter-label': ['filter'],
    'contents/filter-no-label': ['filter'],
    'contents/filter-status': ['filter'],
    'contents/filter-no-status': ['filter'],
    'contents/filter-collection': ['filter'],
    'contents/filter-search': ['filter'],
    'contents/filter-selection': ['filter'],
    'contents/filter-list': ['filter'],
    'contents/filter-checkbox': ['filter'],
  },
  /** Front and back matter. */
  matter: {
    'contents/front-matter': ['frontMatter'],
    'contents/back-matter': ['backMatter'],
    'contents/lock-front-matter': ['lockFrontMatter'],
    'contents/lock-back-matter': ['lockBackMatter'],
    'contents/matter-of-group': [],
  },
  /** Contents, the list of the Draft's documents. */
  contents: {
    'contents/include-in-compile': ['documents'],
  },
  /** How a document gets its type. */
  'section-types': {
    'section-types/item-type': ['items'],
    'section-types/subdocument-type': ['items'],
    'section-types/types-by-structure': ['definitions', 'levels'],
  },
  /** One section type's box. */
  'section-type': {
    'section-types/layout': ['layout'],
    'section-types/as-is': ['layout'],
    'section-types/no-layout': ['layout'],
  },
  /** What all layouts share. */
  'shared-layout': {
    'section-layouts/placeholder-titles': ['placeholderTitles'],
    'section-layouts/placeholder-titles-plain': ['plainPlaceholderTitles'],
    'section-layouts/subtitles': ['includeSubtitles'],
    'section-layouts/notes-order': ['notesBeforeText'],
    'section-layouts/closing-hashes': ['addClosingHashes'],
  },
  /** One layout's box. */
  layout: {
    'section-layouts/title': ['titles'],
    'section-layouts/metadata': ['metadata'],
    'section-layouts/synopsis': ['synopsis'],
    'section-layouts/notes': ['notes'],
    'section-layouts/text': ['text'],
    'section-layouts/title-style': ['partStyles', 'characterStyles'],
    'section-layouts/title-prefix-style': ['partStyles', 'characterStyles'],
    'section-layouts/title-suffix-style': ['partStyles', 'characterStyles'],
    'section-layouts/metadata-style': ['partStyles', 'characterStyles'],
    'section-layouts/synopsis-style': ['partStyles', 'characterStyles'],
    'section-layouts/subtitles-style': ['partStyles', 'characterStyles'],
    'section-layouts/notes-style': ['partStyles', 'characterStyles'],
    'section-layouts/text-style': ['partStyles', 'characterStyles'],
    'section-layouts/suffix-style-options': [],
    'section-layouts/part-header-level': [],
    'section-layouts/part-look': [],
    'section-layouts/text-spacing': ['textSpaceBefore', 'textSpaceAfter'],
    'section-layouts/part-spacing': [],
    'section-layouts/title-spacing-no-link': [],
    'section-layouts/override-formatting': ['overrideFormatting'],
    'section-layouts/preserve-tabs': [],
    'section-layouts/preserve-alignment': [],
    'section-layouts/title-prefix': ['titlePrefix'],
    'section-layouts/title-suffix': ['titleSuffix'],
    'section-layouts/title-case': ['titleCase'],
    'section-layouts/title-prefix-case': ['prefixCase'],
    'section-layouts/title-suffix-case': ['suffixCase'],
    'section-layouts/run-in-head': ['runIn'],
    'section-layouts/prefix-inside-hashes': ['prefixInsideHashes'],
    'section-layouts/suffix-inside-hashes': ['suffixInsideHashes'],
    'section-layouts/hash-count': ['hashCount'],
    'section-layouts/page-padding': ['pagePadding'],
    'section-layouts/uppercase-words': ['uppercasedWords'],
    'section-layouts/prefix': ['prefix'],
    'section-layouts/prefix-style': [],
    'section-layouts/prefix-look': [],
    'section-layouts/prefix-blocks': [],
    'section-layouts/prefix-after-title': ['prefixAfterTitle'],
    'section-layouts/suffix': ['suffix'],
    'section-layouts/suffix-style': [],
    'section-layouts/suffix-look': [],
    'section-layouts/suffix-blocks': [],
    'section-layouts/suffix-after-subdocuments': ['suffixAfterSubdocuments'],
    'section-layouts/hide-in-contents': ['hideInContents'],
    'separators/use-default': ['ownSeparators'],
    'separators/layout-before': ['separatorBefore', 'separatorBeforeText'],
    'separators/layout-between': ['separatorBetween', 'separatorBetweenText'],
    'separators/layout-after': ['separatorAfter', 'separatorAfterText'],
    'separators/placeholders': ['separatorAfterText'],
    'separators/blank-line': ['blankLine'],
    'separators/ignore-styled-blank-lines': ['ignoreStyledBlankLines'],
  },
  /** What the format uses styles for. */
  'style-uses': {
    'markdown-options/block-quote-style': ['blockQuoteStyle'],
    'markdown-options/code-block-style': ['codeBlockStyle'],
    'markdown-options/code-span-style': ['codeSpanStyle'],
    'markdown-options/table-caption-style': ['captionStyle'],
    'markdown-options/image-caption-style': ['captionStyle'],
  },
  /** One style's box. */
  style: {
    'styles/name': ['name'],
    'styles/type': ['type'],
    'styles/same-name': ['name'],
    'styles/delete-text': ['deleteText'],
    'styles/raw-markup': ['rawMarkup'],
    'styles/paragraph-style-prefix': ['prefix'],
    'styles/paragraph-style-suffix': ['suffix'],
    'styles/character-style-prefix': ['prefix'],
    'styles/character-style-suffix': ['suffix'],
    'styles/paragraph-prefix': ['paraPrefix'],
    'styles/paragraph-suffix': ['paraSuffix'],
    'styles/paragraph-spacing': ['spaceBefore', 'spaceAfter'],
    'styles/look': ['bold', 'italic'],
    'styles/look-unplaced': ['bold', 'italic'],
    'styles/header-level': ['headerLevel'],
    'styles/indents': [],
  },
  /** General Options. */
  'general-options': {
    'general-options/remove-footnotes': ['removeFootnotes'],
    'general-options/remove-comments': ['removeComments'],
    'general-options/remove-annotations': ['removeAnnotations'],
    'general-options/delete-struck-through': ['deleteStruckThrough'],
    'general-options/remove-trailing-whitespace': ['removeTrailingWhitespace'],
    'general-options/back-links': ['insertBackLinks'],
    'general-options/plain-back-links': ['plainBackLinks'],
  },
  /** Rich text to Markdown. */
  'rich-text': {
    'text-to-markdown/bold-and-italic': ['convertRichText'],
    'text-to-markdown/strikethrough': ['convertRichText'],
    'text-to-markdown/superscript-subscript': ['convertRichText'],
    'text-to-markdown/underline': ['convertRichText'],
    'text-to-markdown/header-level': [],
    'text-to-markdown/escape': ['escapeSpecialCharacters'],
    'text-to-markdown/escape-line-start': ['escapeSpecialCharacters'],
    'text-to-markdown/preserve-as-raw': ['preserveAsRaw'],
    'text-to-markdown/preserved': [],
    'text-to-markdown/other-scripts': [],
    'text-to-markdown/blank-line': ['convertRichText'],
    'text-to-markdown/split-markup': ['convertRichText'],
    'markdown-options/pandoc-syntax': ['usePandocSyntax'],
    'markdown-options/pandoc-syntax-elsewhere': ['usePandocSyntax'],
    'markdown-options/html-compatible': [],
    'text-to-markdown/other-formatting': [],
  },
  /** Tables and lists. */
  'tables-and-lists': {
    'text-to-markdown/lists': ['convertLists'],
    'text-to-markdown/list-item-breaks': [],
    'text-to-markdown/inner-list-item': [],
    'text-to-markdown/tables': ['convertLists'],
    'text-to-markdown/tables-unconverted': ['convertLists'],
    'text-to-markdown/cell-alignment': [],
    'text-to-markdown/merged-cells': [],
    'text-to-markdown/nested-tables': [],
    'text-to-markdown/cell-styles': [],
    'text-to-markdown/nested-lists-unconverted': ['convertLists'],
    'text-to-markdown/cell-bar': [],
    'tables/stitch': [],
    'tables/stitch-blank-row': [],
  },
  /** Images. */
  images: {
    'text-to-markdown/embedded-image': [],
    'text-to-markdown/image-size': [],
    'text-to-markdown/linked-image': [],
    'text-to-markdown/binder-image': [],
    'text-to-markdown/image-link-in-syntax': [],
    'text-to-markdown/image-caption': [],
    'text-to-markdown/image-caption-as-text': [],
  },
  /** Links. */
  links: {
    'text-to-markdown/links': ['convertLinks'],
    'text-to-markdown/remove-links': ['removeHyperlinks'],
    'title-links/update': ['updateTitleLinks'],
    'title-links/prefix-only': ['titleLinksPrefixOnly'],
    'title-links/exclude-suffix': ['titleLinksExcludeSuffix'],
    'title-links/override-separator': ['titleLinksOverrideSeparator', 'titleLinksSeparator'],
    'title-links/newlines-only': ['titleLinksNewlinesOnly'],
    'title-links/suffix-markers': ['titleLinksSuffixOpen', 'titleLinksSuffixClose'],
    'title-links/link-to-section': [],
    'title-links/link-left-out': [],
    'title-links/link-repeated-heading': [],
  },
  /** Footnotes & Comments. */
  'footnotes-comments': {
    'footnotes-comments/annotation-markers': ['annotationPrefix', 'annotationSuffix'],
    'footnotes-comments/comment-format': ['commentTemplate'],
    'footnotes-comments/comments-as-annotations': ['useCommentFormat'],
    'footnotes-comments/html-annotations': ['htmlAnnotations'],
    'footnotes-comments/html-annotations-elsewhere': ['htmlAnnotations'],
    'text-to-markdown/inline-footnotes': [],
    'text-to-markdown/linked-footnotes': [],
    'text-to-markdown/referenced-footnotes': [],
    'text-to-markdown/repeated-reference': [],
    'text-to-markdown/footnote-marker': [],
    'text-to-markdown/annotations': [],
    'text-to-markdown/comments': [],
    'footnotes-comments/footnote-format': [],
    'footnotes-comments/endnote-format': [],
    'footnotes-comments/period-and-space': [],
    'footnotes-comments/endnotes-placement': [],
    'footnotes-comments/endnotes-by-section': [],
    'footnotes-comments/endnotes-separator': [],
    'footnotes-comments/inline-footnotes': [],
    'footnotes-comments/footnote-markers': [],
    'footnotes-comments/footnote-paragraph-markers': [],
  },
  /** Markup, which only Plain Text has. */
  markup: {
    'plain-text/external-links': [],
    'plain-text/internal-links': [],
    'plain-text/italics': [],
    'plain-text/image-text': [],
    'plain-text/export-images': [],
  },
  /** Statistics. */
  statistics: {
    'statistics/exclude-front-matter': ['excludeFrontMatter'],
    'statistics/exclude-back-matter': ['excludeBackMatter'],
    'statistics/all-text': ['allText'],
    'statistics/main-text': ['mainText'],
    'statistics/notes': ['notes'],
    'statistics/synopses': ['synopses'],
    'statistics/footnotes': ['footnotes'],
    'statistics/annotations': ['annotations'],
    'statistics/no-spaces': ['noSpaces'],
  },
  /** Every placeholder, and the language that some of them write in. */
  placeholders: { ...placeholderOptions, ...LANGUAGE_OPTIONS },
  /** Project Replacements. */
  'project-replacements': {
    'replacements/project-on': ['rows'],
    'replacements/project-replace': ['rows'],
    'replacements/project-replace-empty': ['rows'],
    'replacements/project-with': ['rows'],
    'replacements/project-wildcard': ['rows'],
    'replacements/project-wildcard-alone': ['rows'],
    'replacements/project-regex': ['rows'],
    'replacements/project-case-sensitive': ['rows'],
    'replacements/project-whole-word': ['rows'],
    'replacements/project-whole-word-pattern': ['rows'],
    'replacements/project-order': ['rows'],
    'replacements/two-lists': [],
  },
  /** Format Replacements. */
  'format-replacements': {
    'replacements/format-on': ['rows'],
    'replacements/format-replace': ['rows'],
    'replacements/format-replace-empty': ['rows'],
    'replacements/format-with': ['rows'],
    'replacements/format-wildcard': ['rows'],
    'replacements/format-wildcard-alone': ['rows'],
    'replacements/format-regex': ['rows'],
    'replacements/format-case-sensitive': ['rows'],
    'replacements/format-whole-word': ['rows'],
    'replacements/format-whole-word-pattern': ['rows'],
    'replacements/format-order': ['rows'],
  },
  /** Transformations. */
  transformations: {
    'transformations/plain-punctuation': ['removeSmartPunctuation'],
    'transformations/other-quotes': ['removeSmartPunctuation'],
    'transformations/paragraph-spacing': ['plainTextConversion'],
    'transformations/spacing-and-indents': ['plainTextConversion'],
    'transformations/all-whitespace': ['plainTextConversion'],
    'transformations/all-whitespace-margin': ['plainTextConversion'],
    'transformations/outline-indent': ['outlineIndent', 'outlineIndentPoints'],
    'transformations/superscript-ordinals': ['superscriptOrdinals'],
    'text-to-markdown/script-elements': [],
    'plain-text/xml-friendly': [],
  },
  /** Metadata. */
  metadata: {
    'metadata/title': ['projectTitle'],
    'metadata/abbreviated-title': ['abbreviatedTitle'],
    'metadata/authors': ['author'],
    'metadata/forename': ['forename'],
    'metadata/surname': ['surname'],
    'metadata/markdown-metadata': ['metadata'],
    'metadata/markdown-metadata-order': ['metadata'],
    'markdown-options/format-metadata': ['formatMetadata', 'projectMetadataAt'],
  },
  /** Table of Contents. */
  'table-of-contents': {
    'table-of-contents/generate': ['generate'],
    'table-of-contents/depth': ['depth'],
    'table-of-contents/title': ['title'],
    'table-of-contents/flat': ['flat'],
    'table-of-contents/bold-top-level': ['boldTopLevel'],
  },
  /** Separators. */
  separators: {
    'separators/folder-before': ['folderSeparators'],
    'separators/folder-between': ['folderSeparators'],
    'separators/folder-after': ['folderSeparators'],
    'separators/file-before': ['textSeparators'],
    'separators/file-between': ['textSeparators'],
    'separators/file-after': ['textSeparators'],
    'separators/custom-after-run-on': [],
    'separators/page-break-elsewhere': ['folderSeparators', 'textSeparators'],
  },
  /** Write the files. */
  write: {
    'file-types/markdown': ['fileType'],
    'file-types/plain-text': [],
    'file-types/mmd-latex': ['fileType'],
    'file-types/mmd-html': ['fileType'],
    'file-types/mmd-odt': ['fileType'],
    'file-types/mmd-odf': ['fileType'],
    'file-types/mmd-pdf': ['fileType'],
    'file-types/pandoc-docx': ['fileType'],
    'file-types/pandoc-docbook': ['fileType'],
    'file-types/pandoc-epub': ['fileType'],
    'text-layout/document-suffix': ['documentSuffix'],
    'plain-text/document-prefix': [],
    'markdown-options/latex-class': ['latexDocumentClass'],
    'markdown-options/latex-class-none': [],
    'markdown-options/latex-header': ['latexHeader'],
    'markdown-options/latex-begin': ['latexBeginDocument'],
    'markdown-options/latex-footer': ['latexFooter'],
  },
  /** Processing. */
  processing: {
    'processing/run': ['postProcess'],
    'processing/script-or-path': ['postProcessRuns', 'postProcessScript', 'postProcessPath'],
    'processing/shell': ['postProcessShell'],
    'processing/arguments': ['postProcessArguments'],
    'processing/environment': ['postProcessEnvironment'],
    'processing/old-command': [],
  },
} as const satisfies Readonly<Record<string, BoxOptions<string, SettingId>>>;
