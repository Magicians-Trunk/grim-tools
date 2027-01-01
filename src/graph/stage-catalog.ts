/**
 * The catalog of the compile graph: the stages and boxes of the Ingest tab and of the Compile tab,
 * in the order that each tab shows them, and the group that a person makes. Each box gives the
 * schema of its settings, the options of Scrivener's compile or of the ingest that it holds, whether
 * its step runs back, and whether the compile or the ingest can skip it. A stage or a frame gives
 * the types that it holds. The schemas are parts of scriv-tools' own: the compile's choices, the format's design,
 * the steps, and the rules of the ingest.
 */
import {
  compileChoicesSchema,
  compileGroupSchema,
  formatDesignSchema,
  itemChangeSchema,
  layoutDesignSchema,
  STEP_CATALOG,
  styleDesignSchema,
} from 'scriv-tools';
import type { SectionTypes } from 'scriv-tools';
import { z } from 'zod';
import { BOX_OPTIONS } from './box-options.ts';
import { INGEST_BOX_OPTIONS } from './ingest-box-options.ts';
import { IN_AFTER_INGEST, IN_INGEST, IN_RULES, INGEST_TAB } from './ingest-stages.ts';
import { makeProjectSettings } from './make-project-settings.ts';
import { ALWAYS, box, chained, frame, none, REPEATS } from './node-type.ts';
import type { BoxType, NodeType } from './node-type.ts';
import { postSettings } from './post-settings.ts';
import { SETTING_DEFAULTS, withDefaults } from './setting-defaults.ts';
import { IN_SETTINGS, IN_SETTINGS_GROUPS, SETTINGS_WIRES } from './settings-stage.ts';

/** The default section types, by the kind and the level of a document. */
const sectionTypes = z.strictObject({
  /** The project's section types. */
  definitions: z.array(
    z.strictObject({
      /** The section type's ID. */
      id: z.string(),
      /** The section type's name. */
      name: z.string(),
    }),
  ),
  /** The section type that a document takes by its kind, for each level from the first down. */
  levels: z.strictObject({
    /** For folders. */
    folders: z.array(z.string()),
    /** For documents with documents beneath them. */
    containers: z.array(z.string()),
    /** For documents with none beneath them. */
    files: z.array(z.string()),
  }),
}) satisfies z.ZodType<SectionTypes>;

/** How each document gets its section type: by its own choice, or by the structure. */
const documentTypes = sectionTypes.extend({
  /** The section types that a document sets itself, by its binder ID, for each one that does. */
  items: z.record(z.string(), itemChangeSchema.pick({ section: true, subdocumentSection: true })),
});

/** The Draft's documents, each with its Include in Compile. */
const contentsList = z.strictObject({
  /** Whether each document has Include in Compile on, by the document's binder ID. */
  documents: z.record(z.string(), itemChangeSchema.shape.include.unwrap()),
});

/** A step of a person's own, whose settings the graph's file keeps. */
const ownStep = () => box(postSettings, 'one-way', {}, { settingsIn: 'graph', ...REPEATS });

const choices = compileChoicesSchema;
const design = formatDesignSchema;

/** What Before Compile holds. */
const IN_BEFORE_COMPILE = {
  /** One step of a person's own before the compile, which can change the project. */
  pre: ownStep(),
};

/** What Assemble Binder holds. */
const IN_ASSEMBLE_BINDER = {
  /** What to compile. */
  'compile-group': box(
    choices
      .pick({ includeGroupText: true, includeSelectionDescendants: true, treatAsComplete: true })
      .extend({
        /** The part of the project to compile. With none, the compile takes the one that the project keeps. */
        group: compileGroupSchema.optional(),
        /** Whether the project keeps its compile group, which the next compile starts from. */
        keepsGroup: z.boolean(),
      }),
    STEP_CATALOG.contents.runsBack,
    BOX_OPTIONS['compile-group'],
    { ...ALWAYS, inGraph: ['group'] },
  ),
  /** Include in Compile: the documents that go in by their own switch. */
  'included-documents': box(
    choices.pick({ scope: true }),
    STEP_CATALOG.contents.runsBack,
    BOX_OPTIONS['included-documents'],
    ALWAYS,
  ),
  /** The filter of the contents. */
  filter: box(
    choices.pick({ filter: true }),
    STEP_CATALOG.contents.runsBack,
    BOX_OPTIONS.filter,
    ALWAYS,
  ),
  /** Front and back matter. */
  matter: box(
    STEP_CATALOG.contents.settings
      .pick({ frontMatter: true, backMatter: true })
      .extend({
        /** Whether the front matter is for the compile's own file type. */
        lockFrontMatter: z.boolean(),
        /** Whether the back matter is for the compile's own file type. */
        lockBackMatter: z.boolean(),
      })
      .strict(),
    STEP_CATALOG.contents.runsBack,
    BOX_OPTIONS.matter,
    ALWAYS,
  ),
  /** Contents: the list of the Draft's documents. */
  contents: box(contentsList, STEP_CATALOG.contents.runsBack, BOX_OPTIONS.contents, ALWAYS),
};

/** What General in Sections holds. */
const IN_SECTIONS_GENERAL = {
  /** How a document gets its type. */
  'section-types': box(
    documentTypes,
    STEP_CATALOG['section-types'].runsBack,
    BOX_OPTIONS['section-types'],
    { ...ALWAYS, step: 'section-types' },
  ),
};

/** What Your sections holds. */
const IN_YOUR_SECTIONS = {
  /** One section type, with the layout that the format gives it. */
  'section-type': box(
    STEP_CATALOG.layout.settings.strict(),
    STEP_CATALOG.layout.runsBack,
    BOX_OPTIONS['section-type'],
    { ...ALWAYS, ...REPEATS, step: 'layout' },
  ),
};

/** What Sections holds. */
const IN_SECTIONS = {
  /** General, in Sections. */
  'sections-general': frame(IN_SECTIONS_GENERAL, 'unordered'),
  /** Your sections: a box for each section type of the project. */
  'your-sections': frame(IN_YOUR_SECTIONS, 'unordered'),
};

/** What General in Layouts holds. */
const IN_LAYOUTS_GENERAL = {
  /** What all layouts share. */
  'shared-layout': box(
    design.pick({
      includeSubtitles: true,
      notesBeforeText: true,
      addClosingHashes: true,
      placeholderTitles: true,
      plainPlaceholderTitles: true,
    }),
    STEP_CATALOG.layout.runsBack,
    BOX_OPTIONS['shared-layout'],
    ALWAYS,
  ),
};

/** What Your layouts holds. */
const IN_YOUR_LAYOUTS = {
  /** One layout of the format. */
  layout: box(layoutDesignSchema, STEP_CATALOG.layout.runsBack, BOX_OPTIONS.layout, {
    ...ALWAYS,
    ...REPEATS,
  }),
};

/** What Layouts holds. */
const IN_LAYOUTS = {
  /** General, in Layouts. */
  'layouts-general': frame(IN_LAYOUTS_GENERAL, 'unordered'),
  /** Your layouts: a box for each layout of the format. */
  'your-layouts': frame(IN_YOUR_LAYOUTS, 'unordered'),
};

/** What General in Styles holds. */
const IN_STYLES_GENERAL = {
  /** What the format uses styles for. */
  'style-uses': box(
    design.pick({
      blockQuoteStyle: true,
      codeBlockStyle: true,
      codeSpanStyle: true,
      captionStyle: true,
    }),
    STEP_CATALOG.styles.runsBack,
    BOX_OPTIONS['style-uses'],
    ALWAYS,
  ),
};

/** What Your styles holds. */
const IN_YOUR_STYLES = {
  /**
   * One style of the format, or one that only the project has. The compile takes what it writes for
   * a style from the format's style of that name (L&L manual 24.5, Styles), so a style that only the
   * project has holds `unwritten`, and the format writes nothing for it.
   */
  style: box(
    styleDesignSchema.extend({
      /** Only the project has the style, so the format writes nothing for it. */
      unwritten: z.literal(true).optional(),
    }),
    STEP_CATALOG.styles.runsBack,
    BOX_OPTIONS.style,
    REPEATS,
  ),
};

/** What Styles holds. */
const IN_STYLES = {
  /** General, in Styles. */
  'styles-general': frame(IN_STYLES_GENERAL, 'unordered'),
  /** Your styles: a box for each style of the format, then for each that only the project has. */
  'your-styles': frame(IN_YOUR_STYLES, 'unordered'),
};

/** What After Compile holds. */
const IN_AFTER_COMPILE = {
  /** One step of a person's own after the compile. */
  post: ownStep(),
  /** Make Project: a Scrivener project, made from the Markdown files that the node takes. */
  'make-project': box(makeProjectSettings, 'one-way', {}, { settingsIn: 'graph', ...REPEATS }),
};

/** The stages of the Compile tab, in order. */
const STAGES = {
  /** Your project: the project that the compile reads. */
  project: box(none, STEP_CATALOG.source.runsBack, INGEST_BOX_OPTIONS.project, {
    ...ALWAYS,
    step: 'source',
  }),
  /** Before Compile: the steps of a person's own that run before the compile. */
  'before-compile': frame(IN_BEFORE_COMPILE, 'move'),
  /** Assemble Binder: which documents go in. */
  'assemble-binder': frame(IN_ASSEMBLE_BINDER, 'unordered', { step: 'contents' }),
  /** Sections: how each document gets its section type, and the layout of each type. */
  sections: frame(IN_SECTIONS, 'unordered'),
  /** Layouts: what each layout writes. */
  layouts: frame(IN_LAYOUTS, 'unordered'),
  /** Styles: what each style writes. */
  styles: frame(IN_STYLES, 'unordered', { step: 'styles' }),
  /** Settings: the rest of the settings of the compile and the format, in four groups. */
  settings: frame(IN_SETTINGS, 'fixed', { wires: SETTINGS_WIRES }),
  /** After Compile: the steps of a person's own that run on what the compile wrote. */
  'after-compile': frame(IN_AFTER_COMPILE, 'move'),
  /** Output files: the tree of the files that the compile writes. */
  'output-files': box(none, STEP_CATALOG.write.runsBack, {}, ALWAYS),
};

/** The settings of a group of steps that a person makes. */
const groupSettings = z.strictObject({
  /** The group's name. */
  name: z.string(),
});

/** What a person makes in a frame whose steps move. */
const PERSONS = {
  /**
   * A group of steps of one frame, next to each other in one chain, which a person names. It takes
   * one place in the order of the frame.
   */
  group: {
    ...box(groupSettings, 'part', {}, { settingsIn: 'graph', ...REPEATS }),
    /** A person opens the group to see its steps. */
    kind: 'group',
    /** The steps of the group can change places. */
    stepOrder: 'move',
  } satisfies BoxType<typeof groupSettings>,
} as const;

/** Every type of node of the compile graph: the stages, then what each of them holds. */
export const STAGE_CATALOG = {
  ...INGEST_TAB,
  ...IN_AFTER_INGEST,
  ...IN_INGEST,
  ...IN_RULES,
  ...STAGES,
  ...IN_BEFORE_COMPILE,
  ...IN_ASSEMBLE_BINDER,
  ...IN_SECTIONS,
  ...IN_SECTIONS_GENERAL,
  ...IN_YOUR_SECTIONS,
  ...IN_LAYOUTS,
  ...IN_LAYOUTS_GENERAL,
  ...IN_YOUR_LAYOUTS,
  ...IN_STYLES,
  ...IN_STYLES_GENERAL,
  ...IN_YOUR_STYLES,
  ...IN_SETTINGS,
  ...IN_SETTINGS_GROUPS,
  ...IN_AFTER_COMPILE,
  ...PERSONS,
} satisfies Record<string, NodeType>;

/** The name of a type of node of the compile graph. */
export type NodeTypeName = keyof typeof STAGE_CATALOG;

/** A node type's settings. */
export type NodeSettings<T extends NodeTypeName> = z.infer<(typeof STAGE_CATALOG)[T]['settings']>;

/** The types of the catalog, by their names, with the fields that every type has. */
const TYPES = new Map<string, NodeType>(Object.entries(STAGE_CATALOG));

/** A type of the catalog, by its name, with the fields that every type has. */
export const nodeType = (name: string): NodeType => TYPES.get(name)!;

/** The stages of the Compile tab, in order. */
export const COMPILE_STAGES: readonly string[] = Object.keys(STAGES);

/** The stages of the Ingest tab, in order. Its last stage, Your project, is the Compile tab's first. */
export const INGEST_STAGES: readonly string[] = [...Object.keys(INGEST_TAB), COMPILE_STAGES[0]!];

/** The stages of the graph, from the files that the ingest reads to those that the compile writes. */
export const GRAPH_STAGES: readonly string[] = [...Object.keys(INGEST_TAB), ...COMPILE_STAGES];

/** The graph itself, as a frame that holds the stages, in one chain. */
export const GRAPH_FRAME: Pick<NodeType, 'holds' | 'stepOrder' | 'wires'> = {
  holds: GRAPH_STAGES,
  stepOrder: 'fixed',
  wires: chained(GRAPH_STAGES),
};

/** One type of node of the compile graph, with its settings as JSON Schema. */
export interface NodeTypeSchema extends Omit<NodeType, 'settings'> {
  /** The node's settings, as JSON Schema, with the default of each key that has one. */
  settings: z.core.JSONSchema.BaseSchema;
}

/** The defaults of a type's settings, by the type's name. */
const DEFAULTS = new Map<string, Readonly<Record<string, unknown>>>(
  Object.entries(SETTING_DEFAULTS),
);

/** The catalog as JSON Schema, by the type's name, for editors and agents to read. */
export const stageCatalogJsonSchema = (): Record<string, NodeTypeSchema> =>
  Object.fromEntries(
    Object.entries<NodeType>(STAGE_CATALOG).map(([name, type]) => [
      name,
      { ...type, settings: withDefaults(z.toJSONSchema(type.settings), DEFAULTS.get(name) ?? {}) },
    ]),
  );
