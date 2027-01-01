import { describe, expect, it } from 'vite-plus/test';
import {
  compileModel,
  countSettingsSchema,
  NEW_PROJECT_CONTENTS,
  readPlaceholders,
} from 'scriv-tools';
import { fixtureModel, modelWithPage, ordered } from '../../test/fixture-project.ts';
import { fixtureGraph } from '../../test/graphs.ts';
import { bypassNode } from '../graph/change-graph.ts';
import { collapseNodes } from '../graph/collapse-graph.ts';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import { skippedBoxes, withoutSkipped } from './skipped-boxes.ts';

/** The compile's options: the author, and a time that stays the same. */
const OPTIONS = { author: 'Ada', now: new Date(0) };

/** The fixture's graph, which skips these boxes. */
const skipping = (...ids: string[]) =>
  ids.reduce((graph, id) => bypassNode(graph, id, true), fixtureGraph());

/** The fixture's model, whose format and settings turn on what the boxes of the graph hold. */
async function fullModel(): Promise<GrimSpecModel> {
  const model = await fixtureModel();
  Object.assign(model.format, {
    usePandocSyntax: true,
    updateTitleLinks: true,
    annotationPrefix: '[',
    annotationSuffix: ']',
    commentFormat: readPlaceholders('{<$cmt>}'),
    paragraphSpacing: true,
  });
  Object.assign(model.settings.text, {
    convertLinks: true,
    deleteStruckThrough: true,
    removeAnnotations: false,
    removeComments: false,
    removeFootnotes: false,
    richText: { escape: true },
  });
  return model;
}

describe('the model without the settings of a skipped box', () => {
  it('stays as it is where the graph skips no box that holds settings', async () => {
    const model = await fullModel();
    expect(withoutSkipped(model, fixtureGraph())).toEqual(model);
    expect(withoutSkipped(model, skipping('placeholders', 'metadata'))).toEqual(model);
  });

  it.each([
    [
      'general-options',
      {},
      {
        removeAnnotations: false,
        removeComments: false,
        removeFootnotes: false,
        deleteStruckThrough: false,
      },
    ],
    ['rich-text', {}, { richText: undefined }],
    ['tables-and-lists', {}, { convertLists: false }],
    ['links', { updateTitleLinks: false }, { convertLinks: false }],
    [
      'footnotes-comments',
      {},
      { removeAnnotations: true, removeComments: true, removeFootnotes: true },
    ],
    ['transformations', { paragraphSpacing: false }, {}],
  ])('leaves out those of %s alone', async (id, format, text) => {
    const model = await fullModel();
    const { settings, format: designed } = structuredClone({
      settings: model.settings,
      format: model.format,
    });
    const left = withoutSkipped(model, skipping(id));
    expect(left.format).toEqual({ ...model.format, ...format });
    expect(left.settings).toEqual({
      ...model.settings,
      text: { ...model.settings.text, ...text },
    });
    expect(model.settings).toEqual(settings);
    expect(model.format).toEqual(designed);
  });

  it('leaves out those of Statistics and of the Table of Contents, each alone', async () => {
    const model = await fullModel();
    const statistics = countSettingsSchema.parse(
      Object.fromEntries(Object.keys(countSettingsSchema.shape).map((key) => [key, true])),
    );
    model.format.statistics = statistics;
    model.settings.contents = { ...NEW_PROJECT_CONTENTS, depth: 1, flat: true };
    const { statistics: _statistics, ...format } = model.format;
    const uncounted = withoutSkipped(model, skipping('statistics'));
    expect(uncounted.format).toEqual(format);
    expect(uncounted.settings).toEqual(model.settings);
    const unlisted = withoutSkipped(model, skipping('table-of-contents'));
    expect(unlisted.format).toEqual(model.format);
    expect(unlisted.settings).toEqual({
      ...model.settings,
      contents: NEW_PROJECT_CONTENTS,
    });
    expect(model.settings.contents.depth).toBe(1);
  });

  it('converts tables and lists by their own option once the conversion of rich text is out', async () => {
    const model = await fullModel();
    expect(withoutSkipped(model, skipping('rich-text')).settings.text.convertLists).toBe(true);
    const both = withoutSkipped(model, skipping('rich-text', 'tables-and-lists'));
    expect(both.settings.text.convertLists).toBe(false);
    delete model.settings.text.richText;
    model.settings.text.convertLists = false;
    expect(withoutSkipped(model, skipping('rich-text')).settings.text.convertLists).toBe(false);
  });

  it('leaves out a skipped style, and no other', async () => {
    const model = await fullModel();
    const left = withoutSkipped(model, skipping('style:Marked'));
    expect([...left.format.styles.keys()]).toEqual(
      [...model.format.styles.keys()].filter((name) => name !== 'Marked'),
    );
    expect(model.format.styles.has('Marked')).toBe(true);
  });

  it.each(['blockQuoteStyle', 'codeBlockStyle', 'codeSpanStyle', 'captionStyle'] as const)(
    'leaves out the %s that names a skipped style, and no other role',
    async (role) => {
      const model = await fullModel();
      model.format[role] = 'Marked';
      const { [role]: _named, ...kept } = model.format;
      expect(withoutSkipped(model, skipping('style:Marked')).format).toEqual({
        ...kept,
        styles: new Map([...model.format.styles].filter(([name]) => name !== 'Marked')),
      });
      expect(model.format[role]).toBe('Marked');
    },
  );

  it('leaves out those of a box in a skipped group, at every depth', async () => {
    const model = await fullModel();
    const inner = collapseNodes(fixtureGraph(), ['transformations'], 'Inner');
    const outer = collapseNodes(inner.graph, ['late-placeholders', inner.id], 'Outer');
    const skipped = bypassNode(outer.graph, outer.id, true);
    expect(withoutSkipped(model, skipped).format.paragraphSpacing).toBe(false);
    expect(skippedBoxes(skipped)).toEqual(['transformations']);
    expect(withoutSkipped(model, outer.graph)).toEqual(model);
  });
});

describe('the skipped boxes', () => {
  it('are those whose settings the model leaves out, not a step that the order turns off', () => {
    expect(skippedBoxes(fixtureGraph())).toEqual([]);
    expect(skippedBoxes(skipping('links', 'placeholders', 'style:Marked'))).toEqual([
      'style:Marked',
      'links',
    ]);
  });
});

describe('a compile by a graph that skips a box', () => {
  it('runs as the project compiles without the settings of the box', async () => {
    const model = await modelWithPage('a * b');
    model.settings.text.richText = { escape: true };
    const escaped = await compileModel(ordered(model, fixtureGraph()), OPTIONS);
    const skipped = await compileModel(ordered(model, skipping('rich-text')), OPTIONS);
    expect(escaped).toBe(await compileModel(model, OPTIONS));
    expect(skipped).toBe(await compileModel(await modelWithPage('a * b'), OPTIONS));
    expect(skipped).not.toBe(escaped);
  });

  it("writes no count, and a new project's table of contents, where their boxes are skipped", async () => {
    const model = await modelWithPage(String.raw`<$wc> words\par <$toc>`);
    model.settings.contents = { ...NEW_PROJECT_CONTENTS, generate: false };
    model.format.statistics = countSettingsSchema.parse({
      ...Object.fromEntries(Object.keys(countSettingsSchema.shape).map((key) => [key, false])),
      allText: true,
    });
    const whole = await compileModel(ordered(model, fixtureGraph()), OPTIONS);
    expect(whole).toMatch(/^[1-9]\d* words/mu);
    expect(whole).not.toContain('<$toc>');
    expect(whole).not.toContain('[First line]');
    const uncounted = await compileModel(ordered(model, skipping('statistics')), OPTIONS);
    expect(uncounted).toMatch(/^0 words/mu);
    const unlisted = await compileModel(ordered(model, skipping('table-of-contents')), OPTIONS);
    expect(unlisted).not.toContain('<$toc>');
    expect(unlisted).toMatch(/^[-*] \[First line\]/mu);
  });

  it('writes the text of a skipped block quote style with no mark of a quote', async () => {
    const model = await modelWithPage('<$Scr_Ps::0>Quoted<!$Scr_Ps::0>', ['S-QUOTE']);
    const whole = await compileModel(ordered(model, fixtureGraph()), OPTIONS);
    expect(whole).toContain('> Quoted');
    const skipped = await compileModel(ordered(model, skipping('style:Block Quote')), OPTIONS);
    expect(skipped).toBe(whole.replace('> Quoted', 'Quoted'));
  });

  it('writes no reference to a footnote, and no annotation, where their box is skipped', async () => {
    const model = await modelWithPage(
      String.raw`One\{\\Scrv_fn=a note\\end_Scrv_fn\} two\{\\Scrv_annot \\color=\{\\R=1.0\\G=0.0\\B=0.0\} \\text= three\\end_Scrv_annot\}`,
    );
    Object.assign(model.settings.text, { removeFootnotes: false, removeAnnotations: false });
    const whole = await compileModel(ordered(model, fixtureGraph()), OPTIONS);
    expect(whole).toContain('One[^cf1] two three');
    expect(whole).toContain('[^cf1]: a note');
    const skipped = await compileModel(ordered(model, skipping('footnotes-comments')), OPTIONS);
    expect(skipped).toContain('One two\n');
    expect(skipped).not.toContain('[^');
    expect(skipped).not.toContain('three');
  });
});
