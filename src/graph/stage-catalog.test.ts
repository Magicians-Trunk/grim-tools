import {
  classifyRuleSchema,
  INGEST_OPTIONS,
  noFieldReason,
  SETTINGS,
  STEP_CATALOG,
  STEP_TYPES,
} from 'scriv-tools';
import type {
  IngestCodeKey,
  IngestOption,
  IngestOptionId,
  SettingEntry,
  SettingId,
} from 'scriv-tools';
import type { BoxOptions } from './box-options.ts';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureGraph } from '../../test/graphs.ts';
import { everyNode } from './levels.ts';
import {
  COMPILE_STAGES,
  GRAPH_FRAME,
  INGEST_STAGES,
  nodeType,
  STAGE_CATALOG,
  stageCatalogJsonSchema,
} from './stage-catalog.ts';
import type { NodeType } from './node-type.ts';

const TYPES = Object.entries<NodeType>(STAGE_CATALOG);

/** The type of this name, with the fields that every type has. */
const typeOf = (name: string): NodeType => new Map(TYPES).get(name)!;

/** The names of the types under one, down to the boxes. */
const under = (name: string): string[] =>
  typeOf(name).holds.flatMap((held) => [held, ...under(held)]);

/** Each option of each box, with the box and the keys of its settings that hold the option. */
const HELD = TYPES.flatMap(([box, { options }]) =>
  Object.entries(options).map(([id, keys]) => ({ box, id, keys })),
);

/** The boxes that hold an option, by its ID. */
const boxesOf = (id: string): string[] =>
  HELD.filter((held) => held.id === id).map(({ box }) => box);

/** Each option of the register that no box holds, with its entry. */
const OFF_THE_GRAPH: [string, SettingEntry][] = [...SETTINGS].filter(
  ([id]) => boxesOf(id).length === 0,
);

/** Each stage and frame, with the order of its steps, how it runs back, and who keeps it. */
const FRAMES = {
  'before-ingest': ['move', 'one-way', 'graph'],
  'after-ingest': ['move', 'part', 'graph'],
  ingest: ['fixed', 'both', 'graph'],
  rules: ['fixed', 'both', 'graph'],
  group: ['move', 'part', 'graph'],
  'before-compile': ['move', 'one-way', 'graph'],
  'assemble-binder': ['unordered', 'part', 'scrivener'],
  sections: ['unordered', 'part', 'scrivener'],
  layouts: ['unordered', 'part', 'scrivener'],
  styles: ['unordered', 'part', 'scrivener'],
  settings: ['fixed', 'part', 'scrivener'],
  'after-compile': ['move', 'one-way', 'graph'],
  'sections-general': ['unordered', 'both', 'scrivener'],
  'your-sections': ['unordered', 'part', 'scrivener'],
  'layouts-general': ['unordered', 'part', 'scrivener'],
  'your-layouts': ['unordered', 'part', 'scrivener'],
  'styles-general': ['unordered', 'part', 'scrivener'],
  'your-styles': ['unordered', 'part', 'scrivener'],
  'text-to-markdown': ['unordered', 'part', 'scrivener'],
  'fill-in-and-replace': ['move', 'part', 'scrivener'],
  'around-the-text': ['unordered', 'part', 'scrivener'],
  'join-and-write': ['fixed', 'part', 'scrivener'],
};

/** The box of the options of each pane, by the name of its file in the register and the pane. */
const BOX_OF_PANE: Record<string, string> = {
  'contents: Contents tab': 'compile-group',
  'contents: Contents tab, Filter': 'filter',
  'contents: Contents tab, Front & Back Matter': 'matter',
  'metadata: Contents tab and Metadata tab': 'included-documents',
  'section-types: Inspector, Metadata': 'section-types',
  'section-types: Project Settings, Section Types, Default Types by Structure': 'section-types',
  'section-types: Layout Preview, Assign Section Layouts': 'section-type',
  'section-layouts: Section Layouts, gear button': 'shared-layout',
  'section-layouts: Section Layouts, content columns': 'layout',
  'section-layouts: Section Layouts, Formatting tab': 'layout',
  'section-layouts: Section Layouts, Formatting tab, paintbrush button': 'layout',
  'section-layouts: Section Layouts, Title Options tab': 'layout',
  'section-layouts: Section Layouts, New Pages tab': 'layout',
  'section-layouts: Section Layouts, Prefix tab': 'layout',
  'section-layouts: Section Layouts, Suffix tab': 'layout',
  'section-layouts: Section Layouts, Formatting, Prefix and Suffix tabs': 'layout',
  'section-layouts: Section Layouts, Settings tab': 'layout',
  'markdown-options: MultiMarkdown and Pandoc Options': 'style-uses',
  'styles: Styles': 'style',
  'general-options: General Options tab': 'general-options',
  'text-to-markdown: General Options tab': 'rich-text',
  'text-to-markdown: Format menu, Paragraph': 'rich-text',
  'markdown-options: Processing': 'rich-text',
  'text-to-markdown: Document text, lists': 'tables-and-lists',
  'text-to-markdown: Document text, tables': 'tables-and-lists',
  'tables: Tables': 'tables-and-lists',
  'text-to-markdown: Document text, images': 'images',
  'text-to-markdown: Document text, links': 'links',
  'title-links: Document Title Links': 'links',
  'title-links: Links in the text': 'links',
  'footnotes-comments: Footnotes & Comments': 'footnotes-comments',
  'text-to-markdown: Document text, footnotes': 'footnotes-comments',
  'text-to-markdown: Document text, comments and annotations': 'footnotes-comments',
  'text-to-markdown: Project Settings, Formatting tab': 'footnotes-comments',
  'plain-text: Markup': 'markup',
  'statistics: Statistics': 'statistics',
  'placeholders-items: Placeholders': 'placeholders',
  'placeholders-numbers: Placeholders': 'placeholders',
  'placeholders-pages: Placeholders': 'placeholders',
  'placeholders-project: Placeholders': 'placeholders',
  'replacements: Replacements tab, Project Replacements': 'project-replacements',
  'replacements: Format, Replacements pane': 'project-replacements',
  'replacements: Replacements': 'format-replacements',
  'transformations: Transformations': 'transformations',
  'plain-text: Transformations': 'transformations',
  'text-to-markdown: Document text, scripts': 'transformations',
  'metadata: Metadata tab': 'metadata',
  'metadata: Metadata tab, Markdown metadata': 'metadata',
  'markdown-options: Metadata': 'metadata',
  'table-of-contents: Table of Contents': 'table-of-contents',
  'separators: Separators': 'separators',
  'file-types: Supported File Types': 'write',
  'text-layout: Text Layout': 'write',
  'plain-text: Text Layout': 'write',
  'markdown-options: LaTeX Options': 'write',
  'processing: Processing': 'processing',
};

/** The options that are in another box than the rest of their pane, or in two. */
const OTHER_BOXES: Record<string, string[]> = {
  'contents/include-in-compile': ['included-documents', 'contents'],
  'contents/scope-included': ['included-documents'],
  'contents/scope-excluded': ['included-documents'],
  'contents/scope-all': ['included-documents'],
  'section-types/as-is': ['included-documents', 'section-type'],
  'markdown-options/html-compatible': ['rich-text'],
  'text-to-markdown/tables': ['tables-and-lists'],
  'footnotes-comments/endnotes-marker': ['placeholders'],
  'table-of-contents/contents': ['placeholders'],
  'separators/use-default': ['layout'],
  'separators/layout-before': ['layout'],
  'separators/layout-between': ['layout'],
  'separators/layout-after': ['layout'],
  'separators/placeholders': ['layout'],
  'separators/blank-line': ['layout'],
  'separators/ignore-styled-blank-lines': ['layout'],
};

/** The keys that no option sets: those that name what a box is for. */
const KEYS_WITH_NO_OPTION = [
  'check-the-round-trip compileAgain',
  'check-the-round-trip stopBeforeSave',
  'by-path match',
  'by-front-matter match',
  'by-shape match',
  'by-paragraph-start match',
  'group name',
  'section-type sectionType',
  'section-type ownText',
  'section-type unused',
  'metadata block',
  'layout id',
  'layout name',
  'style id',
  'style unwritten',
  'write targetFileField',
  'write leftFiles',
];

/** Each key of the settings of each box, after the name of the box. */
const settingsKeys = TYPES.flatMap(([box, { settings }]) =>
  Object.keys(settings.shape).map((key) => ({ box, key })),
);

/** The boxes of the Ingest tab before Your project, in the catalog's order. */
const INGEST_BOXES = ['input-files', ...under('ingest').filter((name) => name !== 'rules')];

/** The box of each kind of rule. */
const RULES = ['by-path', 'by-front-matter', 'by-shape', 'by-paragraph-start'];

/** The boxes of the Ingest tab, Your project too, which hold the options of the ingest. */
const INGEST_TAB_BOXES = [...INGEST_BOXES, 'project'];

/** Each option of the list of ingest options, with its entry. */
const LISTED: [IngestOptionId, IngestOption][] = [...INGEST_OPTIONS];

/** The code keys of the Source step's settings, its moved files and its rules. */
const SOURCE_KEY = /^source\/(?<key>\w+)(?:\/\w+)?$/u;
const RULE_KEY = /^rule\/[\w-]+\/(?<key>\w+)$/u;

/**
 * The key of a box's settings that holds a code key of the list of ingest options. The command's
 * arguments and the ingest's own settings are in no box's settings.
 */
function settingsKeyOf(code: IngestCodeKey): string[] {
  const key = SOURCE_KEY.exec(code)?.groups?.key ?? RULE_KEY.exec(code)?.groups?.key;
  return key === undefined ? [] : [key];
}

/** The box of each step that the list names as the group of a rule of the ingest. */
const BOX_OF_GROUP: Record<string, string> = {
  'Is it in the project already?': 'in-the-project',
  'Changes that can not go back': 'changes-that-cannot-go-back',
  'Put it in the project': 'put-it-in-the-project',
};

/** Each option of the list that the boxes hold with no field. */
const LISTED_WITH_NO_FIELD = LISTED.filter(([id]) =>
  HELD.some((held) => held.id === id && held.keys.length === 0),
);

describe('the stages of the Ingest tab', () => {
  it('come in the order that the tab shows them, and end at the project that the Compile tab reads', () => {
    const before = ['input-files', 'before-ingest', 'ingest', 'after-ingest'];
    expect(INGEST_STAGES).toEqual([...before, 'project']);
    expect(GRAPH_FRAME.holds).toEqual([...before, ...COMPILE_STAGES]);
  });

  it('hold the steps of the ingest in order, from the folder to the project', () => {
    expect(typeOf('ingest').holds).toEqual([
      'markdown-folder',
      'in-the-project',
      'rules',
      'split-into-sections',
      'give-each-a-style',
      'make-the-documents',
      'find-where-each-change-came-from',
      'changes-that-cannot-go-back',
      'put-it-in-the-project',
    ]);
    expect(typeOf('rules').holds).toEqual(RULES);
  });

  it('send every file to the rules, a new one to its documents, and a changed one to the project', () => {
    const way = (taken: string) =>
      typeOf('ingest')
        .wires.filter(([, , on]) => on === taken)
        .map(([from, to]) => `${from} -> ${to}`);
    expect(way('new-file')).toEqual([
      'rules -> split-into-sections',
      'split-into-sections -> give-each-a-style',
      'give-each-a-style -> make-the-documents',
    ]);
    expect(way('changed-file')).toEqual([
      'in-the-project -> find-where-each-change-came-from',
      'find-where-each-change-came-from -> changes-that-cannot-go-back',
      'changes-that-cannot-go-back -> put-it-in-the-project',
    ]);
    expect(typeOf('ingest').wires.filter(([, , on]) => on === undefined)).toEqual([
      ['markdown-folder', 'in-the-project'],
      ['in-the-project', 'rules'],
    ]);
  });

  it.each([
    ['by-path', { match: 'path', pattern: 'reference/*.md', sectionType: 'T-SECTION' }],
    ['by-front-matter', { match: 'front-matter', field: 'model', sectionType: 'T-AGENT' }],
    ['by-shape', { match: 'shape', shape: ['h1', 'text'], sectionType: 'T-SECTION' }],
    ['by-paragraph-start', { match: 'prefix', text: '> **Note:** ', style: 'Note' }],
  ])('give %s the settings of a rule of its kind, and no other', (name, rule) => {
    expect(typeOf(name).settings.parse(rule)).toEqual(classifyRuleSchema.parse(rule));
    const others = RULES.filter((other) => other !== name);
    expect(others.filter((other) => typeOf(other).settings.safeParse(rule).success)).toEqual([]);
  });

  it("hold each of scriv-tools' settings of the ingest in one box", () => {
    const keys = INGEST_BOXES.filter((name) => !RULES.includes(name)).flatMap((name) =>
      Object.keys(typeOf(name).settings.shape),
    );
    expect([...keys, 'rules'].toSorted()).toEqual(
      Object.keys(STEP_CATALOG.source.settings.shape).toSorted(),
    );
  });
});

describe('the stages of the Compile tab', () => {
  it('come in the order that the tab shows them', () => {
    expect(COMPILE_STAGES).toEqual([
      'project',
      'before-compile',
      'assemble-binder',
      'sections',
      'layouts',
      'styles',
      'settings',
      'after-compile',
      'output-files',
    ]);
  });

  it.each([
    ['settings', ['text-to-markdown', 'fill-in-and-replace', 'around-the-text', 'join-and-write']],
    [
      'fill-in-and-replace',
      [
        'statistics',
        'placeholders',
        'project-replacements',
        'format-replacements',
        'late-placeholders',
        'transformations',
      ],
    ],
    ['join-and-write', ['separators', 'write', 'processing']],
    ['before-compile', ['pre']],
    ['after-compile', ['post', 'make-project']],
    ['sections', ['sections-general', 'your-sections']],
    ['layouts', ['layouts-general', 'your-layouts']],
    ['styles', ['styles-general', 'your-styles']],
  ])('hold the steps of %s in order', (name, steps) => {
    expect(typeOf(name).holds).toEqual(steps);
  });

  it('hold every type of the catalog once', () => {
    const drawn = GRAPH_FRAME.holds.flatMap((stage) => [stage, ...under(stage)]);
    // A person makes a group in a frame whose steps move, so no frame holds one of its own.
    // Before ingest and After ingest both hold a step of a person's own.
    const types = [...TYPES.map(([name]) => name), 'ingest-script'];
    expect([...drawn, 'group'].toSorted()).toEqual(types.toSorted());
  });

  it("are the nodes of Scrivener's graph, each in the frame that holds its type", () => {
    const graph = fixtureGraph();
    expect(Object.keys(graph.nodes)).toEqual(GRAPH_FRAME.holds);
    for (const [id, node] of everyNode(graph)) {
      const inside = 'nodes' in node ? Object.values(node.nodes).map(({ type }) => type) : [];
      const held = nodeType(node.type).holds.filter((name) => !typeOf(name).repeats);
      expect([id, inside.filter((name) => !typeOf(name).repeats)]).toEqual([id, held]);
      expect([id, typeOf(node.type).holds]).toEqual([id, expect.arrayContaining(inside)]);
    }
  });

  it('say of each frame the order of its steps, how it runs back, and who keeps its settings', () => {
    const frames = TYPES.filter(([, { kind }]) => kind === 'group').map(
      ([name, { stepOrder, runsBack, settingsIn }]) => [name, [stepOrder, runsBack, settingsIn]],
    );
    expect(Object.fromEntries(frames)).toEqual(FRAMES);
  });

  it('skip only the steps of a person, the rules, the styles and the steps of Settings', () => {
    const skipped = TYPES.filter(([, { canSkip }]) => canSkip).map(([name]) => name);
    const always = ['separators', 'write', 'processing'];
    // A box with no settings and no step of its own has nothing for the compile to leave out.
    const empty = ['images', 'markup'];
    const steps = under('settings').filter(
      (name) => typeOf(name).kind !== 'group' && ![...always, ...empty].includes(name),
    );
    expect(skipped.toSorted()).toEqual(
      [
        'group',
        'ingest-script',
        'pre',
        'post',
        'make-project',
        'style',
        ...RULES,
        ...steps,
      ].toSorted(),
    );
  });

  it('keep in the graph the steps of a person, the settings of the ingest, and the compile group', () => {
    const own = TYPES.filter(
      ([, { kind, settingsIn }]) => kind !== 'group' && settingsIn === 'graph',
    );
    expect(own.map(([name]) => name).toSorted()).toEqual(
      [
        ...INGEST_BOXES,
        'ingest-script',
        'check-the-round-trip',
        'pre',
        'post',
        'make-project',
      ].toSorted(),
    );
    const some = TYPES.filter(([, { inGraph }]) => inGraph.length > 0);
    expect(some.map(([name, { inGraph }]) => [name, inGraph])).toEqual([
      ['compile-group', ['group']],
      ['placeholders', ['language']],
      ['write', ['leftFiles']],
    ]);
  });
});

describe('the steps of the compile', () => {
  it('are each one node of the catalog, but for the Render step, whose parts are', () => {
    const steps = TYPES.flatMap(([, { step }]) => (step === undefined ? [] : [step]));
    expect(steps.toSorted()).toEqual([...STEP_TYPES].toSorted());
  });

  it('run back as scriv-tools says', () => {
    const steps = TYPES.filter(([, { step, kind }]) => step !== undefined && kind !== 'group');
    for (const [name, { step, runsBack }] of steps) {
      expect([name, runsBack]).toEqual([name, STEP_CATALOG[step!].runsBack]);
    }
  });
});

describe("the options of the register of Scrivener's compile", () => {
  it('each have a box, unless the register says that they change nothing in the text', () => {
    const changing = OFF_THE_GRAPH.filter(([, { state }]) => state.is !== 'no effect');
    expect(changing.map(([id]) => id)).toEqual([]);
  });

  it('each have a reason in the register where no box holds them', () => {
    const unexplained = OFF_THE_GRAPH.filter(([, entry]) => noFieldReason(entry) === undefined);
    expect(unexplained.map(([id]) => id)).toEqual([]);
  });

  it('are all that the boxes of the Compile tab hold', () => {
    const compiling = HELD.filter(({ box }) => !INGEST_TAB_BOXES.includes(box));
    expect(compiling.filter(({ id }) => !SETTINGS.has(id))).toEqual([]);
  });

  it('are each in the box of their pane, but for the exceptions', () => {
    const held = [...SETTINGS].filter(([id]) => boxesOf(id).length > 0);
    const boxes = held.map(([id]) => [id, boxesOf(id).toSorted()]);
    const expected = held.map(([id, { pane }]) => [
      id,
      OTHER_BOXES[id]?.toSorted() ?? [BOX_OF_PANE[`${id.split('/')[0]}: ${pane}`]],
    ]);
    expect(boxes).toEqual(expected);
  });

  it('fill each box, but for those that show what no option sets', () => {
    const empty = TYPES.filter(
      ([, { kind, options }]) => kind !== 'group' && Object.keys(options).length === 0,
    );
    expect(empty.map(([name]) => name).toSorted()).toEqual(
      [
        'input-files',
        'ingest-script',
        'check-the-round-trip',
        'pre',
        'late-placeholders',
        'post',
        'make-project',
        'output-files',
      ].toSorted(),
    );
  });
});

describe('the field of an option', () => {
  it('is in the settings of its box', () => {
    const lost = HELD.filter(({ box, keys }) =>
      keys.some((key) => !(key in typeOf(box).settings.shape)),
    );
    expect(lost).toEqual([]);
  });

  it('is there for each option of the register with no reason for none, and for no other', () => {
    const options = [...SETTINGS];
    const needing = options.filter(([, entry]) => noFieldReason(entry) === undefined);
    const having = options.filter(([id]) =>
      HELD.some((held) => held.id === id && held.keys.length),
    );
    expect(having.map(([id]) => id)).toEqual(needing.map(([id]) => id));
  });

  it('has an option for each key of the settings, but for the keys that no option sets', () => {
    // A person's own steps hold no option.
    const own = ['ingest-script', 'pre', 'post', 'make-project'];
    const unset = settingsKeys.filter(
      ({ box, key }) =>
        !own.includes(box) && !HELD.some((held) => held.box === box && held.keys.includes(key)),
    );
    expect(unset.map(({ box, key }) => `${box} ${key}`).toSorted()).toEqual(
      KEYS_WITH_NO_OPTION.toSorted(),
    );
  });
});

describe('the options of the list of ingest options', () => {
  it('each have a box of the Ingest tab, unless the list says that they change no ingest', () => {
    const wrong = LISTED.filter(
      ([id, { state }]) => boxesOf(id).length > 0 === (state.is === 'no effect'),
    );
    expect(wrong.map(([id]) => id)).toEqual([]);
  });

  it('are all that the boxes of the Ingest tab hold', () => {
    const ingesting = HELD.filter(({ box }) => INGEST_TAB_BOXES.includes(box));
    const listed = new Set<string>(INGEST_OPTIONS.keys());
    expect(ingesting.filter(({ id }) => !listed.has(id))).toEqual([]);
    const elsewhere = LISTED.flatMap(([id]) => boxesOf(id)).filter(
      (box) => !INGEST_TAB_BOXES.includes(box),
    );
    expect(elsewhere).toEqual([]);
  });

  it('are each in one box', () => {
    const twice = LISTED.filter(([id]) => boxesOf(id).length > 1);
    expect(twice.map(([id]) => id)).toEqual([]);
  });

  it('have a field only where the ingest takes them', () => {
    const fielded = LISTED.filter(([id]) => !LISTED_WITH_NO_FIELD.some(([other]) => other === id));
    const untaken = fielded.filter(
      ([id, { state }]) => boxesOf(id).length > 0 && state.is !== 'taken',
    );
    expect(untaken.map(([id]) => id)).toEqual([]);
  });

  it('have a reason in the list where they have no field', () => {
    const unexplained = LISTED_WITH_NO_FIELD.filter(
      ([, { state, noField }]) => state.is === 'taken' && noField === undefined,
    );
    expect(unexplained.map(([id]) => id)).toEqual([]);
  });

  it('are in the keys of the settings that the list says hold them', () => {
    const taken = LISTED.flatMap(([id, { state }]) =>
      state.is === 'taken' ? [{ id, at: state.at }] : [],
    );
    const held = taken.map(({ id }) => [id, HELD.find((row) => row.id === id)!.keys.toSorted()]);
    const said = taken.map(({ id, at }) => [
      id,
      [...new Set(at.flatMap(settingsKeyOf))].toSorted(),
    ]);
    expect(held).toEqual(said);
  });

  it('have no field where the list gives a reason for none', () => {
    const fielded = LISTED.filter(([id, { noField }]) =>
      HELD.some((held) => held.id === id && noField !== undefined && held.keys.length > 0),
    );
    expect(fielded.map(([id]) => id)).toEqual([]);
  });

  it('are each, for a rule of the ingest, in the box of the step that the list names', () => {
    const rules = LISTED.filter(([, { place }]) => place === 'ingest-rule');
    expect(rules.map(([id]) => [id, boxesOf(id)])).toEqual(
      rules.map(([id, { group }]) => [id, [BOX_OF_GROUP[group]]]),
    );
  });

  it.each([
    ['scrivener-sync/sync-on-open', 'markdown-folder'],
    ['scrivener-sync/paragraph-spacing', 'markdown-folder'],
    ['scrivener-sync/sync-inline-notes', 'markdown-folder'],
    ['scrivener-sync/sync-remove-stylesheet', 'find-where-each-change-came-from'],
    ['ingest/format', 'project'],
    ['ingest/file-type', 'project'],
  ])('put %s in %s, the box of the step that it changes', (id, box) => {
    expect(boxesOf(id)).toEqual([box]);
  });

  it('are no options of a box of the Compile tab', () => {
    // @ts-expect-error An option of the ingest is no option of the register.
    const compiling: BoxOptions<string, SettingId> = { 'ingest/folder': ['folder'] };
    expect(Object.keys(compiling)).toEqual(['ingest/folder']);
  });
});

describe('the settings of a box', () => {
  it("take the project's metadata as the compile panel holds it, and the format's beside it", () => {
    const given = {
      projectTitle: 'Notes',
      abbreviatedTitle: '',
      author: '',
      forename: '',
      surname: '',
      metadata: [{ key: 'Title', value: '<$projecttitle>' }],
      formatMetadata: [{ key: 'Class', value: 'book' }],
      projectMetadataAt: 1,
    };
    expect(typeOf('metadata').settings.parse(given)).toEqual(given);
  });

  it('take a compile group', () => {
    const given = {
      includeGroupText: false,
      includeSelectionDescendants: false,
      treatAsComplete: false,
      keepsGroup: true,
      group: { kind: 'container', id: 'ONE' },
    };
    expect(typeOf('compile-group').settings.parse(given)).toEqual(given);
  });

  it.each(TYPES.map(([name]) => name))('refuse a key that %s does not have', (name) => {
    const { error } = typeOf(name).settings.safeParse({ notASetting: 1 });
    expect(error?.message).toContain('notASetting');
  });

  it('are none for the project, which shows counts', () => {
    expect(typeOf('project').settings.parse({})).toEqual({});
  });
});

describe("the catalog's JSON Schema", () => {
  it('gives each type its settings as JSON Schema, with what the catalog says of it', () => {
    const schemas = stageCatalogJsonSchema();
    expect(Object.keys(schemas)).toEqual(TYPES.map(([name]) => name));
    expect(schemas['general-options']).toMatchObject({
      kind: 'step',
      settingsIn: 'scrivener',
      canSkip: true,
      runsBack: 'part',
      options: { 'general-options/remove-footnotes': ['removeFootnotes'] },
      settings: { type: 'object', properties: { removeFootnotes: { type: 'boolean' } } },
    });
    expect(schemas['fill-in-and-replace']).toMatchObject({ kind: 'group', stepOrder: 'move' });
  });
});
