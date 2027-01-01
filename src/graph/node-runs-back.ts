/**
 * Whether each node of a compile graph runs back, from the compiled text to the project: what
 * becomes of a person's change to a compiled file at that step. A step runs back as scriv-tools
 * says, by its settings and those of the boxes that it goes by. A frame runs back as its boxes do. A
 * node that runs a person's own tool runs forward only, and so does one that makes a project. The
 * nodes of the Ingest tab only read files in, so they have no answer.
 */
import { stepRunsBack } from 'scriv-tools';
import type { StepSettings } from 'scriv-tools';
import { BOTH, boxBack, inPart, lostBy } from './box-runs-back.ts';
import type { Read } from './box-runs-back.ts';
import { isGroup } from './compile-graph.ts';
import type { CompileGraph, GraphNode, GroupNode, Level } from './compile-graph.ts';
import { INGEST_TAB } from './ingest-stages.ts';
import type { NodeNoWayBack, NodeRunsBack } from './no-way-back.ts';
import { namedBy } from './node-ids.ts';
import { runsBackTogether } from './runs-back-together.ts';
import { nodeType } from './stage-catalog.ts';
import type { NodeSettings } from './stage-catalog.ts';

/** Runs a person's own tool. */
const OWN_TOOL: NodeRunsBack = { runsBack: 'one-way', noWayBack: [{ reason: 'own-tool' }] };

/** The type of a character style, as a format gives it. */
const CHARACTER = 'Char';

/** Each reason once: two boxes of one type can give the same one. */
const eachOnce = (reasons: readonly NodeNoWayBack[]): NodeNoWayBack[] => [
  ...new Map(reasons.map((reason) => [JSON.stringify(reason), reason])).values(),
];

/** How a frame runs back, as its nodes do together, with why each part of them cannot. */
const frameBack = (nodes: readonly NodeRunsBack[]): NodeRunsBack => ({
  runsBack: runsBackTogether(nodes.map(({ runsBack }) => runsBack)),
  noWayBack: eachOnce(nodes.flatMap((node) => node.noWayBack)),
});

/** The options that leave text out of the compile, which are the settings of General Options. */
const textOptions = (settings: NodeSettings<'general-options'>): StepSettings<'options'> => ({
  ...settings,
  convertLists: false,
  convertLinks: false,
});

/** The settings of the Styles step, from the boxes of the stage, or none where a box holds none. */
function stylesSettings({ nodes }: Extract<GroupNode, { type: 'styles' }>) {
  const uses = nodes['styles-general'].nodes['style-uses'].settings;
  const designs = Object.values(nodes['your-styles'].nodes)
    .filter(({ bypassed, settings }) => !bypassed && settings?.unwritten !== true)
    .map(({ settings }) => settings);
  const known = designs.filter((design) => design !== undefined);
  if (uses === undefined || known.length < designs.length) {
    return undefined;
  }
  const nameOf = (id: string) => known.find((design) => design.id === id)?.name;
  const named = Object.entries(uses).map(([use, id]) => [use, nameOf(id)] as const);
  const styles: StepSettings<'styles'>['styles'] = Object.fromEntries(
    known.map(({ name, type, prefix, suffix, paraPrefix, deleteText, rawMarkup }) => [
      name,
      {
        prefix,
        suffix,
        paraPrefix,
        deleteText,
        rawMarkup,
        paragraphOnly: type === 'Para',
        ...(type === CHARACTER ? { characterOnly: true as const } : {}),
      },
    ]),
  );
  return { styles, ...Object.fromEntries(named.filter(([, name]) => name !== undefined)) };
}

/** How the box of a style runs back, by its marks beside those of the other styles. */
function styleBack(
  settings: NodeSettings<'style'> | undefined,
  { styles, captionStyle }: Read,
): NodeRunsBack {
  if (settings === undefined || styles === undefined) {
    return { runsBack: nodeType('style').runsBack, noWayBack: [] };
  }
  const { id, name, unwritten } = settings;
  if (unwritten) {
    return inPart([{ reason: 'style-unmarked', style: name }]);
  }
  const own = stepRunsBack({ bypassed: false, type: 'styles', settings: styles })
    .noWayBack.filter(
      (no) => ('style' in no && no.style === name) || ('styles' in no && no.styles.includes(name)),
    )
    .map((no) =>
      no.reason === 'style-unmarked' && id === captionStyle
        ? { reason: 'caption-unmarked' as const, style: name }
        : no,
    );
  return settings.deleteText ? { runsBack: 'one-way', noWayBack: own } : inPart(own);
}

/** How a box that is on, with no script in its place, runs back. */
function settledBack(node: GraphNode, read: Read): NodeRunsBack {
  switch (node.type) {
    case 'pre':
    case 'post':
      return OWN_TOOL;
    case 'make-project':
      return { runsBack: 'one-way', noWayBack: [{ reason: 'makes-project' }] };
    case 'style':
      return styleBack(node.settings, read);
    case 'general-options':
      return stepRunsBack({
        bypassed: false,
        type: 'options',
        settings: node.settings && textOptions(node.settings),
      });
    case 'project-replacements':
    case 'format-replacements':
      return stepRunsBack({ bypassed: false, type: node.type, settings: node.settings });
    case 'transformations':
      return stepRunsBack({ bypassed: false, type: 'punctuation', settings: node.settings });
    case 'metadata':
      // A step that writes no block says all that it does in the names for the placeholders.
      return node.settings?.block === false
        ? BOTH
        : stepRunsBack({ bypassed: false, type: 'metadata' });
    case 'statistics':
      return { runsBack: 'one-way', noWayBack: [{ reason: 'counts' }] };
    case 'images':
      return inPart([{ reason: 'image' }]);
    // Matter compiles as any document does, and the marks of a style that the format uses for a
    // purpose are the style's own. The compile runs no Processing, and only a compile to Plain Text
    // reads Markup.
    case 'matter':
    case 'style-uses':
    case 'processing':
    case 'markup':
      return BOTH;
  }
  const settled = boxBack(node, read);
  if (settled !== undefined) {
    return settled;
  }
  const { step, runsBack } = nodeType(node.type);
  return step === undefined
    ? { runsBack, noWayBack: [] }
    : stepRunsBack({ bypassed: false, type: step });
}

/**
 * How a skipped box runs back. The compile runs as if the project set none of its settings. So text
 * that the box converts comes out as words alone, and a style writes no mark.
 */
function skippedBack(id: string, { type }: GraphNode): NodeRunsBack {
  switch (type) {
    case 'rich-text':
      return lostBy([[true, 'looks-left-out']]);
    case 'tables-and-lists':
      return lostBy([[true, 'tables-as-text']]);
    case 'links':
      return lostBy([[true, 'links-as-words']]);
    case 'footnotes-comments':
      return inPart([
        { reason: 'left-out', option: 'removeAnnotations' },
        { reason: 'left-out', option: 'removeComments' },
        { reason: 'left-out', option: 'removeFootnotes' },
      ]);
    case 'table-of-contents':
      return { runsBack: 'one-way', noWayBack: [{ reason: 'contents-list' }] };
    case 'style':
      return inPart([{ reason: 'style-unmarked', style: namedBy('style', id) }]);
    default:
      return BOTH;
  }
}

/** Whether a script stands in for a node's step. */
const hasScript = (node: GraphNode) => 'script' in node && node.script !== undefined;

/** What holds a node: whether it is off, and whether a script stands in for its step. */
interface Around {
  off: boolean;
  scripted: boolean;
}

/** How a node and each node in it run back, by ID, the node itself last. */
function nodeBack(
  id: string,
  node: GraphNode,
  read: Read,
  around: Around,
): [id: string, back: NodeRunsBack][] {
  const off = around.off || node.bypassed;
  const scripted = !off && hasScript(node);
  if (isGroup(node)) {
    const inside = Object.entries<GraphNode>(node.nodes).map(([each, held]) =>
      nodeBack(each, held, read, { off, scripted: scripted || around.scripted }),
    );
    const back = scripted ? OWN_TOOL : frameBack(inside.map((held) => held.at(-1)![1]));
    return [...inside.flat(), [id, back]];
  }
  // A script in a frame's place does the work of its boxes, but for one that is a step of its own.
  if (scripted || (around.scripted && nodeType(node.type).step === undefined)) {
    return [[id, OWN_TOOL]];
  }
  return [[id, off ? skippedBack(id, node) : settledBack(node, read)]];
}

/** What the boxes of a graph read of its other boxes. */
function readOf({ nodes: { layouts, settings, styles } }: CompileGraph): Read {
  return {
    layouts: new Map(
      Object.entries(layouts.nodes['your-layouts'].nodes).map(([id, node]) => [id, node.settings]),
    ),
    options: settings.nodes['text-to-markdown'].nodes['general-options'],
    styles: stylesSettings(styles),
    captionStyle: styles.nodes['styles-general'].nodes['style-uses'].settings?.captionStyle,
  };
}

/**
 * Whether each node of a graph runs back, by its ID, and why each part of it that cannot run back
 * cannot. A node with a script in its step's place runs a person's own tool. A skipped box runs back
 * as the compile without its settings does. A node whose settings the graph does not hold runs back
 * as its type does.
 *
 * @param graph - The compile graph.
 * @returns How each node runs back, frames and stages included. The nodes of the Ingest tab only
 *   read files in, so the map holds none of them.
 */
export function nodesRunBack(graph: CompileGraph): Map<string, NodeRunsBack> {
  const read = readOf(graph);
  const compiled: Level['nodes'] = Object.fromEntries(
    Object.entries(graph.nodes).filter(([id]) => !(id in INGEST_TAB)),
  );
  return new Map(
    Object.entries(compiled).flatMap(([id, node]) =>
      nodeBack(id, node, read, { off: false, scripted: false }),
    ),
  );
}
