/** The stages of the Ingest tab, and what each holds, for the catalog of the compile graph. */
import { classifyRuleSchema, STEP_CATALOG } from 'scriv-tools';
import type { IngestOptionId } from 'scriv-tools';
import type { z } from 'zod';
import type { BoxOptions } from './box-options.ts';
import { INGEST_BOX_OPTIONS } from './ingest-box-options.ts';
import { ingestScriptSettings, roundTripSettings } from './ingest-script-settings.ts';
import { ALWAYS, box, frame, none, REPEATS } from './node-type.ts';
import type { FixedWire } from './node-type.ts';

/** The Source step, whose settings are the ingest's. */
const source = STEP_CATALOG.source;

/**
 * A box of the ingest, which it can't run without, with its part of the ingest's settings and the
 * options of the ingest that it holds.
 */
const ingestBox = <Settings extends z.ZodObject>(
  settings: Settings,
  options: BoxOptions<keyof Settings['shape'] & string, IngestOptionId>,
) => box(settings, source.runsBack, options, { ...ALWAYS, settingsIn: 'graph' });

/** The four kinds of rule: by paragraph start, by shape, by path and by front matter. */
const [paragraphStartRule, shapeRule, pathRule, frontMatterRule] = classifyRuleSchema.options;

/** What a box of a rule says of itself: the graph keeps it, and the ingest skips it when it is off. */
const RULE_FACTS = { settingsIn: 'graph', ...REPEATS } as const;

/** What the rules hold: a box for each rule, of its kind, in the order that the rules run. */
export const IN_RULES = {
  /** A rule that gives a section type to each file whose path matches a pattern. */
  'by-path': box(pathRule.strict(), source.runsBack, INGEST_BOX_OPTIONS['by-path'], RULE_FACTS),
  /** A rule that gives a section type to each file whose front matter holds a field. */
  'by-front-matter': box(
    frontMatterRule.strict(),
    source.runsBack,
    INGEST_BOX_OPTIONS['by-front-matter'],
    RULE_FACTS,
  ),
  /** A rule that gives a section type to each file whose blocks have a shape. */
  'by-shape': box(shapeRule.strict(), source.runsBack, INGEST_BOX_OPTIONS['by-shape'], RULE_FACTS),
  /** A rule that gives a style to each paragraph whose Markdown starts with a text. */
  'by-paragraph-start': box(
    paragraphStartRule.strict(),
    source.runsBack,
    INGEST_BOX_OPTIONS['by-paragraph-start'],
    RULE_FACTS,
  ),
};

/** What the Ingest stage holds, from the folder to the project. */
export const IN_INGEST = {
  /** Markdown folder: the folder that the ingest reads, and the files that it leaves out. */
  'markdown-folder': ingestBox(
    source.settings.pick({ folder: true, ignore: true }).strict(),
    INGEST_BOX_OPTIONS['markdown-folder'],
  ),
  /** Is it in the project already?: whether a file is new, or one that the project holds. */
  'in-the-project': ingestBox(
    source.settings.pick({ field: true, movedFiles: true }).strict(),
    INGEST_BOX_OPTIONS['in-the-project'],
  ),
  /** The rules: a box for each rule that classifies a file. */
  rules: frame(IN_RULES, 'fixed', { wires: [] }),
  /** Split into sections: whether a new file comes in as its sections, each with its section type. */
  'split-into-sections': ingestBox(
    source.settings.pick({ newFileAs: true }).strict(),
    INGEST_BOX_OPTIONS['split-into-sections'],
  ),
  /** Give each thing a style: the style of each Markdown construct of a new file. */
  'give-each-a-style': ingestBox(
    source.settings.pick({ mapping: true }).strict(),
    INGEST_BOX_OPTIONS['give-each-a-style'],
  ),
  /** Make the documents: a document of each section of a new file. */
  'make-the-documents': ingestBox(
    source.settings.pick({ destination: true }).strict(),
    INGEST_BOX_OPTIONS['make-the-documents'],
  ),
  /**
   * Find where each change came from: the place and the style of each change in a changed file, and
   * the place and the title's case of each new heading.
   */
  'find-where-each-change-came-from': ingestBox(
    source.settings
      .pick({ fittingStyle: true, originalStyle: true, newTitleCase: true, newHeadingPlace: true })
      .strict(),
    INGEST_BOX_OPTIONS['find-where-each-change-came-from'],
  ),
  /** Changes that can not go back: the changes of a file that map back to no document. */
  'changes-that-cannot-go-back': ingestBox(none, INGEST_BOX_OPTIONS['changes-that-cannot-go-back']),
  /** Put it in the project: the changed text in its documents, with a snapshot of each. */
  'put-it-in-the-project': ingestBox(none, INGEST_BOX_OPTIONS['put-it-in-the-project']),
};

/**
 * The wires of the Ingest stage. Every file goes to the rules, which give a file that the project
 * holds its section type too. From there, a new file goes on to Make the documents. A changed file
 * goes to Put it in the project.
 */
const INGEST_WIRES: readonly FixedWire[] = [
  ['markdown-folder', 'in-the-project'],
  ['in-the-project', 'rules'],
  ['rules', 'split-into-sections', 'new-file'],
  ['split-into-sections', 'give-each-a-style', 'new-file'],
  ['give-each-a-style', 'make-the-documents', 'new-file'],
  ['in-the-project', 'find-where-each-change-came-from', 'changed-file'],
  ['find-where-each-change-came-from', 'changes-that-cannot-go-back', 'changed-file'],
  ['changes-that-cannot-go-back', 'put-it-in-the-project', 'changed-file'],
];

/** What Before ingest holds. */
const IN_BEFORE_INGEST = {
  /** One step of a person's own before or after the ingest. */
  'ingest-script': box(ingestScriptSettings, 'one-way', {}, { settingsIn: 'graph', ...REPEATS }),
};

/** What After ingest holds. */
export const IN_AFTER_INGEST = {
  ...IN_BEFORE_INGEST,
  /**
   * Check the round trip: whether the project compiles again to the files that came in. It changes
   * nothing, and has a switch of its own.
   */
  'check-the-round-trip': box(roundTripSettings, 'both', {}, { ...ALWAYS, settingsIn: 'graph' }),
};

/** The stages of the Ingest tab before Your project, which the Compile tab shares. */
export const INGEST_TAB = {
  /** Input files: the tree of the folder that the ingest reads. */
  'input-files': ingestBox(none, {}),
  /** Before ingest: the steps of a person's own that run before the ingest. */
  'before-ingest': frame(IN_BEFORE_INGEST, 'move'),
  /** Ingest: the ingest's own steps, from the folder to the project. */
  ingest: frame(IN_INGEST, 'fixed', { wires: INGEST_WIRES }),
  /** After ingest: the steps of a person's own that run after it, then Check the round trip. */
  'after-ingest': frame(IN_AFTER_INGEST, 'move'),
};
