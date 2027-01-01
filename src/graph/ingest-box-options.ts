/**
 * The options that change an ingest, which each box of the Ingest tab holds, by their IDs in
 * scriv-tools' list of ingest options, each with the keys of the box's settings that hold its value.
 * An option with no key has no field in the box. An option that changes no ingest is not here.
 */
import type { IngestOptionId } from 'scriv-tools';
import type { BoxOptions } from './box-options.ts';

/** The options of each box of the Ingest tab, in the order of the steps of the ingest. */
export const INGEST_BOX_OPTIONS = {
  /** Markdown folder. */
  'markdown-folder': {
    'ingest/folder': ['folder'],
    'ingest/ignore': ['ignore'],
    'scrivener/plain-text-formats': [],
    'scrivener-sync/sync-on': [],
    'scrivener-sync/sync-collection': [],
    'scrivener-sync/sync-on-open': [],
    'scrivener-sync/paragraph-spacing': [],
    'scrivener-sync/sync-inline-notes': [],
    'scrivener-sync/draft-format': [],
    'scrivener-sync/draft-extension': [],
    'scrivener-sync/other-format': [],
    'scrivener-sync/other-extension': [],
  },
  /** Is it in the project already?. */
  'in-the-project': {
    'ingest/field': ['field'],
    'ingest/moved-compare-with': ['movedFiles'],
    'ingest/moved-likeness': ['movedFiles'],
    'ingest/moved-limit': ['movedFiles'],
    'ingest/new-file': [],
    'ingest/changed-file': [],
    'ingest/side': [],
    'ingest/deleted-file': [],
  },
  /** A rule by path. */
  'by-path': {
    'ingest/rule-path': ['pattern', 'sectionType'],
  },
  /** A rule by front matter. */
  'by-front-matter': {
    'ingest/rule-front-matter': ['field', 'value', 'sectionType'],
  },
  /** A rule by shape. */
  'by-shape': {
    'ingest/rule-shape': ['shape', 'sectionType'],
  },
  /** A rule by paragraph start. */
  'by-paragraph-start': {
    'ingest/rule-prefix': ['text', 'style'],
  },
  /** Split into sections. */
  'split-into-sections': {
    'ingest/new-file-as': ['newFileAs'],
    'scrivener/markdown-split': [],
    'scrivener/split-separator': [],
    'ingest/reading': [],
  },
  /** Give each thing a style. */
  'give-each-a-style': {
    'ingest/mapping': ['mapping'],
    'scrivener/footnotes-inline': [],
    'scrivener/plain-text-font': [],
    'scrivener/convert-markdown': [],
  },
  /** Make the documents. */
  'make-the-documents': {
    'scrivener/destination': ['destination'],
    'scrivener-sync/sync-draft': [],
    'scrivener-sync/sync-other': [],
    'scrivener-sync/non-draft-destination': [],
  },
  /** Find where each change came from. */
  'find-where-each-change-came-from': {
    'ingest/fitting-style': ['fittingStyle'],
    'ingest/original-style': ['originalStyle'],
    'ingest/new-title-case': ['newTitleCase'],
    'ingest/new-heading-place': ['newHeadingPlace'],
    'scrivener-sync/sync-remove-stylesheet': [],
  },
  /** Changes that can not go back. */
  'changes-that-cannot-go-back': {
    'ingest/lost-change': [],
  },
  /** Put it in the project. */
  'put-it-in-the-project': {
    'ingest/changed-title': [],
    'ingest/snapshot': [],
    'scrivener-sync/sync-snapshots': [],
  },
  /** Your project, which the ingest writes into, and the output of the ingest's command. */
  project: {
    'ingest/project': [],
    'ingest/format': [],
    'ingest/file-type': [],
    'ingest/markdown-style': [],
    'ingest/dry-run': [],
    'ingest/no-input': [],
    'ingest/json': [],
    'ingest/quiet': [],
    'ingest/remove-leftovers': [],
    'ingest/refuse-outside-files': [],
  },
} as const satisfies Readonly<Record<string, BoxOptions<string, IngestOptionId>>>;
