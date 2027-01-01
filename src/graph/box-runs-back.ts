/** How a box of a compile graph runs back whose own settings say what is lost. */
import { stepRunsBack } from 'scriv-tools';
import type { StepSettings } from 'scriv-tools';
import type { GraphNode } from './compile-graph.ts';
import type { BoxNoWayBack, NodeNoWayBack, NodeRunsBack } from './no-way-back.ts';
import { layoutNodeId } from './node-ids.ts';
import type { NodeSettings } from './stage-catalog.ts';

/** A reason that says all by its name. */
type LossReason = BoxNoWayBack['reason'] | 'items-left-out' | 'layout-text';

/** What some boxes read of others. */
export interface Read {
  /** The settings of each layout, by the ID of its box, where the graph holds them. */
  layouts: ReadonlyMap<string, NodeSettings<'layout'> | undefined>;
  /** General Options, whose settings say which notes the text keeps. */
  options: Extract<GraphNode, { type: 'general-options' }>;
  /** The settings of the Styles step, where the graph holds them. */
  styles: StepSettings<'styles'> | undefined;
  /** The ID of the style for captions. */
  captionStyle: string | undefined;
}

/** Runs back both ways, with nothing lost. */
export const BOTH: NodeRunsBack = { runsBack: 'both', noWayBack: [] };

/** Runs back in part for these reasons, or both ways with none. */
export const inPart = (noWayBack: NodeNoWayBack[]): NodeRunsBack =>
  noWayBack.length === 0 ? BOTH : { runsBack: 'part', noWayBack };

/** Runs back in part for the reasons whose setting holds, or both ways where none does. */
export const lostBy = (losses: readonly (readonly [boolean, LossReason])[]): NodeRunsBack =>
  inPart(losses.flatMap(([holds, reason]) => (holds ? [{ reason }] : [])));

/** Whether any of these is a text, not only spaces and empty lines. */
const holdsText = (...texts: string[]) => texts.some((text) => text.trim() !== '');

/** Whether a separator writes a text, and not only empty lines. */
const separates = (type: NodeSettings<'layout'>['separatorAfter'], text: string) =>
  type === 'PageBreak' || (type === 'Custom' && holdsText(text));

/** Whether some of the separators of a kind of document write a text. */
const anySeparates = (of: NodeSettings<'separators'>['textSeparators']) =>
  separates(of.before, of.beforeText) ||
  separates(of.between, of.betweenText) ||
  separates(of.after, of.afterText);

/** What a layout writes that no document gives back. */
const layoutBack = (layout: NodeSettings<'layout'>) =>
  lostBy([
    [
      layout.metadata ||
        holdsText(layout.titlePrefix, layout.titleSuffix, layout.prefix, layout.suffix),
      'layout-text',
    ],
    // A title that runs into the text, or one of no hashes, shows no level.
    [layout.titles && !layout.runIn && layout.hashCount !== 0, 'heading-level'],
    [layout.titles && layout.titleCase !== 'Normal', 'title-case'],
    [layout.uppercasedWords > 0, 'uppercased-words'],
    [layout.blankLine !== '', 'blank-line-text'],
    // The compile takes the text's styles only with Override text and notes formatting on.
    [
      layout.overrideFormatting && Boolean(layout.partStyles.text || layout.characterStyles.text),
      'text-style',
    ],
    [
      layout.ownSeparators &&
        (separates(layout.separatorBefore, layout.separatorBeforeText) ||
          separates(layout.separatorBetween, layout.separatorBetweenText) ||
          separates(layout.separatorAfter, layout.separatorAfterText)),
      'separator',
    ],
  ]);

/**
 * How a section type runs back: as its layout does. The step knows of a text that the layout's box
 * does not show, such as a picture alone as its prefix.
 */
function sectionBack(settings: NodeSettings<'section-type'>, { layouts }: Read): NodeRunsBack {
  const layout = layouts.get(layoutNodeId(settings.layout ?? ''));
  const back = layout === undefined ? BOTH : layoutBack(layout);
  return back === BOTH ? stepRunsBack({ bypassed: false, type: 'layout', settings }) : back;
}

/**
 * The notes that the text keeps. A skipped General Options removes none. A graph that holds the
 * settings of one box holds those of each.
 */
const notesBack = ({ options: { bypassed, settings } }: Read): NodeRunsBack =>
  lostBy([
    [bypassed || !settings!.removeAnnotations, 'kept-annotations'],
    [bypassed || !settings!.removeComments, 'kept-comments'],
  ]);

/**
 * How a box runs back whose own settings say what is lost, or none for a box of another type, or one
 * whose settings the graph does not hold.
 */
export function boxBack(node: GraphNode, read: Read): NodeRunsBack | undefined {
  if (!('settings' in node) || node.settings === undefined) {
    return undefined;
  }
  switch (node.type) {
    case 'compile-group':
      return lostBy([[(node.settings.group?.kind ?? 'draft') !== 'draft', 'items-left-out']]);
    case 'included-documents':
      return lostBy([[node.settings.scope !== 'All', 'items-left-out']]);
    case 'filter':
      return lostBy([[node.settings.filter !== undefined, 'items-left-out']]);
    case 'contents':
      return lostBy([[Object.values(node.settings.documents).includes(false), 'items-left-out']]);
    case 'section-type':
      return sectionBack(node.settings, read);
    case 'shared-layout':
      return lostBy([
        [node.settings.includeSubtitles, 'subtitles'],
        [node.settings.placeholderTitles, 'placeholder-titles'],
      ]);
    case 'layout':
      return layoutBack(node.settings);
    case 'rich-text':
      return lostBy([[true, node.settings.convertRichText ? 'looks-unmarked' : 'looks-left-out']]);
    case 'tables-and-lists':
      return lostBy([[true, node.settings.convertLists ? 'joined-cell' : 'tables-as-text']]);
    case 'links':
      return lostBy([
        [!node.settings.convertLinks || node.settings.removeHyperlinks, 'links-as-words'],
        [node.settings.updateTitleLinks, 'title-links'],
      ]);
    case 'footnotes-comments':
      return notesBack(read);
    case 'table-of-contents':
      return node.settings.generate
        ? { runsBack: 'one-way', noWayBack: [{ reason: 'contents-list' }] }
        : BOTH;
    case 'separators':
      return lostBy([
        [
          anySeparates(node.settings.folderSeparators) ||
            anySeparates(node.settings.textSeparators),
          'separator',
        ],
      ]);
    case 'write':
      return lostBy([[holdsText(node.settings.documentSuffix ?? ''), 'document-suffix']]);
    default:
      return undefined;
  }
}
