/**
 * The model that a compile takes when its graph skips a box: the settings of each skipped box are
 * left out, so the compile runs as if the project set none of them. A setting that another box goes
 * by too stays. A box that is a step of its own is off in the order of the steps too.
 */
import { NEW_PROJECT_CONTENTS, readCompileChoices } from 'scriv-tools';
import type { ScrivenerModel } from 'scriv-tools';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { everyNodeOff } from '../graph/levels.ts';
import { namedBy } from '../graph/node-ids.ts';
import type { NodeTypeName } from '../graph/stage-catalog.ts';

/** The compile's settings of the text, which most boxes of Text to Markdown hold some of. */
type Text = ScrivenerModel['settings']['text'];

/** The model with some of its format's settings changed. */
const withFormat = (
  model: ScrivenerModel,
  change: Partial<ScrivenerModel['format']>,
): ScrivenerModel => ({ ...model, format: { ...model.format, ...change } });

/** The model with some of its settings of the text changed. */
const withText = (model: ScrivenerModel, change: Partial<Text>): ScrivenerModel => ({
  ...model,
  settings: { ...model.settings, text: { ...model.settings.text, ...change } },
});

/**
 * The model with no conversion of rich text, which converts tables and lists with it. The format
 * keeps Use Pandoc syntax, since the metadata, the contents and the links between files go by it.
 */
function withoutRichText(model: ScrivenerModel): ScrivenerModel {
  const { richText, ...text } = model.settings.text;
  const convertLists =
    richText === undefined ? text.convertLists : readCompileChoices(model.project).convertLists;
  return { ...model, settings: { ...model.settings, text: { ...text, convertLists } } };
}

/** The model whose format has no Statistics settings. */
function withoutStatistics(model: ScrivenerModel): ScrivenerModel {
  const { statistics: _statistics, ...format } = model.format;
  return { ...model, format };
}

/** The model without the settings of each box that holds some the steps' order does not turn off. */
const WITHOUT: { readonly [Type in NodeTypeName]?: (model: ScrivenerModel) => ScrivenerModel } = {
  'general-options': (model) =>
    withText(model, {
      removeFootnotes: false,
      removeComments: false,
      removeAnnotations: false,
      deleteStruckThrough: false,
    }),
  // Tables and lists comes after it in the graph, so a skip of both converts no list.
  'rich-text': withoutRichText,
  'tables-and-lists': (model) => withText(model, { convertLists: false }),
  links: (model) =>
    withFormat(withText(model, { convertLinks: false }), { updateTitleLinks: false }),
  // It comes after General Options in the graph, so a skip of both removes the notes. The step that
  // writes the footnotes is off, so a reference left in the text would lead nowhere.
  'footnotes-comments': (model) =>
    withText(model, { removeFootnotes: true, removeComments: true, removeAnnotations: true }),
  // The counts of a format with no Statistics settings are 0.
  statistics: withoutStatistics,
  transformations: (model) => withFormat(model, { paragraphSpacing: false }),
  'table-of-contents': (model) => ({
    ...model,
    settings: { ...model.settings, contents: NEW_PROJECT_CONTENTS },
  }),
};

/** The settings of a format that name the style of a Markdown role. */
const STYLE_ROLES = [
  'blockQuoteStyle',
  'codeBlockStyle',
  'codeSpanStyle',
  'captionStyle',
] as const satisfies readonly (keyof ScrivenerModel['format'])[];

/** The model whose format writes nothing for a style, by the ID of the style's box, in any role. */
function withoutStyle(model: ScrivenerModel, box: string): ScrivenerModel {
  const name = namedBy('style', box);
  const format = { ...model.format, styles: new Map(model.format.styles) };
  format.styles.delete(name);
  for (const role of STYLE_ROLES) {
    if (format[role] === name) {
      delete format[role];
    }
  }
  return { ...model, format };
}

/**
 * The IDs of the skipped boxes whose settings the model leaves out, in the graph's order. A box in a
 * skipped group is skipped with it.
 */
export const skippedBoxes = (graph: CompileGraph): string[] =>
  everyNodeOff(graph)
    .filter(([, { type }, off]) => off && (type === 'style' || type in WITHOUT))
    .map(([id]) => id);

/**
 * The model without the settings of each box that the graph skips.
 *
 * @param model - The model to compile.
 * @param graph - The compile graph.
 * @returns The model as it is, when the graph skips no box that holds settings.
 */
export function withoutSkipped<Model extends ScrivenerModel>(
  model: Model,
  graph: CompileGraph,
): Model {
  const left = everyNodeOff(graph)
    .filter(([, , off]) => off)
    .reduce<ScrivenerModel>(
      (kept, [id, { type }]) =>
        type === 'style' ? withoutStyle(kept, id) : (WITHOUT[type]?.(kept) ?? kept),
      model,
    );
  return { ...model, settings: left.settings, format: left.format };
}
