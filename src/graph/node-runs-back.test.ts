import { describe, expect, it } from 'vite-plus/test';
import { fixtureModel } from '../../test/fixture-project.ts';
import { fixtureGraph, ingestScript, makeProject, nodeOf, post, pre } from '../../test/graphs.ts';
import { bypassNode, scriptNode } from './change-graph.ts';
import { collapseNodes } from './collapse-graph.ts';
import type { CompileGraph } from './compile-graph.ts';
import type { MovingNode } from './moving-node.ts';
import { isGroup } from './compile-graph.ts';
import { readGraph, writeGraph } from './graph-json.ts';
import { everyNode } from './levels.ts';
import { nodesRunBack } from './node-runs-back.ts';
import { scrivenerGraph } from './scrivener-graph.ts';

/** Runs back both ways, with nothing lost. */
const BOTH = { runsBack: 'both', noWayBack: [] };

/** Runs back in part, for these reasons alone. */
const inPart = (...reasons: string[]) => ({
  runsBack: 'part',
  noWayBack: reasons.map((reason) => ({ reason })),
});

/** Runs one way, for this reason. */
const oneWay = (reason: string) => ({ runsBack: 'one-way', noWayBack: [{ reason }] });

/** How a node of a graph runs back. */
const backOf = (graph: CompileGraph, id: string) => nodesRunBack(graph).get(id);

/** How the node with this ID runs back in Scrivener's graph of the fixture. */
const inFixture = (id: string) => backOf(fixtureGraph(), id);

/** How the node with this ID runs back in a graph that holds no settings of the project. */
const stored = (id: string) => backOf(readGraph(writeGraph(fixtureGraph())), id);

/** How a node of After Compile runs back, beside these others of its stage. */
function afterCompile(nodes: Record<string, MovingNode>, id = 'after-compile') {
  const graph = fixtureGraph();
  Object.assign(graph.nodes['after-compile'].nodes, nodes);
  return backOf(graph, id);
}

/** A script in a step's place. */
const SCRIPT = { tool: '/bin/stand-in', arguments: [], environment: {}, shell: false };

describe('nodesRunBack', () => {
  it("runs a node of a person's own tool one way, and one that makes a project", () => {
    expect(afterCompile({ mine: post() }, 'mine')).toEqual(oneWay('own-tool'));
    expect(afterCompile({ made: makeProject() }, 'made')).toEqual(oneWay('makes-project'));
    const graph = fixtureGraph();
    graph.nodes['before-compile'].nodes.mine = pre();
    expect(backOf(graph, 'mine')).toEqual(oneWay('own-tool'));
  });

  it('runs a frame back as its boxes do, and gives each reason of theirs once', () => {
    expect(afterCompile({})).toEqual(BOTH);
    expect(afterCompile({ a: post(), b: post() })).toEqual(oneWay('own-tool'));
    expect(afterCompile({ a: post(), b: { ...post(), bypassed: true } })).toEqual(
      inPart('own-tool'),
    );
    expect(inFixture('settings')!.noWayBack).toContainEqual({ reason: 'smart-punctuation' });
  });

  it('says of each frame no more and no less than its boxes say', () => {
    const graph = fixtureGraph();
    const back = nodesRunBack(graph);
    const frames = everyNode(graph).flatMap(([id, node]) =>
      back.has(id) && isGroup(node) ? [{ said: back.get(id)!, node }] : [],
    );
    for (const { said, node } of frames) {
      const boxes = everyNode(node)
        .filter(([, held]) => !isGroup(held))
        .map(([each]) => back.get(each)!);
      expect(said.runsBack === 'both').toBe(boxes.every((box) => box.runsBack === 'both'));
      expect(wordsOf([said])).toEqual(wordsOf(boxes));
    }
    expect(back.get('text-to-markdown')!.noWayBack).toContainEqual({ reason: 'image' });
    expect(back.get('assemble-binder')).toEqual(inPart('items-left-out'));
  });

  it('runs Assemble Binder back both ways where its boxes leave no document out', () => {
    const graph = fixtureGraph();
    Object.assign(nodeOf(graph, 'included-documents').settings!, { scope: 'All' });
    Object.assign(nodeOf(graph, 'contents').settings!, { documents: {} });
    expect(backOf(graph, 'assemble-binder')).toEqual(BOTH);
  });

  it("runs a step one way with a script in its place, whatever the step's settings say", () => {
    for (const id of ['project-replacements', 'write', 'section-type:T-SECTION', 'metadata']) {
      const graph = scriptNode(fixtureGraph(), id, SCRIPT);
      expect(backOf(graph, id)).toEqual(oneWay('own-tool'));
    }
    const off = bypassNode(
      scriptNode(fixtureGraph(), 'transformations', SCRIPT),
      'transformations',
      true,
    );
    expect(backOf(off, 'transformations')).toEqual(BOTH);
  });

  it("gives each box of a frame with a script the tool's answer, but for one that is a step of its own", () => {
    const back = nodesRunBack(scriptNode(fixtureGraph(), 'text-to-markdown', SCRIPT));
    expect(back.get('text-to-markdown')).toEqual(oneWay('own-tool'));
    expect(back.get('rich-text')).toEqual(oneWay('own-tool'));
    expect(back.get('footnotes-comments')).toEqual(BOTH);
    const styles = nodesRunBack(scriptNode(fixtureGraph(), 'styles', SCRIPT));
    expect(styles.get('style:Heading 1')).toEqual(oneWay('own-tool'));
  });

  it('gives no answer for a node of the Ingest tab, which only reads files in', () => {
    const graph = fixtureGraph();
    graph.nodes['before-ingest'].nodes.fetch = ingestScript();
    const back = nodesRunBack(graph);
    const { 'before-ingest': before, 'after-ingest': after, ingest } = graph.nodes;
    const reads = [before, after, ingest].flatMap((frame) => everyNode(frame).map(([id]) => id));
    expect(reads).toContain('fetch');
    expect(reads).toContain('find-where-each-change-came-from');
    for (const id of ['input-files', 'before-ingest', 'ingest', 'after-ingest', ...reads]) {
      expect(back.has(id)).toBe(false);
    }
    expect(back.get('project')).toEqual(BOTH);
  });

  it('runs a box back as its type does where the graph holds no settings of it', () => {
    expect(stored('project-replacements')).toEqual({ runsBack: 'part', noWayBack: [] });
    expect(stored('metadata')).toEqual(inPart('metadata-block'));
    expect(stored('general-options')).toEqual({ runsBack: 'part', noWayBack: [] });
    expect(stored('section-type:T-HEADING')).toEqual(inPart('layout-text'));
    expect(stored('footnotes-comments')!.noWayBack).toEqual([]);
    expect(stored('style:Heading 1')).toEqual({ runsBack: 'part', noWayBack: [] });
    expect(stored('links')!.noWayBack).toEqual([]);
  });

  it('names the text that General Options leaves out', () => {
    const none = { removeComments: false, removeAnnotations: false, removeFootnotes: false };
    expect(changed('general-options', { ...none, deleteStruckThrough: false })).toEqual(BOTH);
    expect(
      changed('general-options', { ...none, deleteStruckThrough: false, removeComments: true }),
    ).toEqual({ runsBack: 'part', noWayBack: [{ reason: 'left-out', option: 'removeComments' }] });
  });

  it('runs the metadata back both ways where the compile writes no block', () => {
    expect(changed('metadata', { block: false })).toEqual(BOTH);
  });
});

/** A format that uses no style of its own for a purpose. */
const STYLE_USES = {
  blockQuoteStyle: '',
  codeBlockStyle: '',
  codeSpanStyle: '',
  captionStyle: 'gone',
};

/** Styles, whose format has these styles, each with what it writes before its text. */
async function stylesOf(prefixes: Record<string, string>, codeBlock = '') {
  const graph = await scrivenerGraph(await fixtureModel());
  const { nodes } = graph.nodes.styles;
  nodes['styles-general'].nodes['style-uses'].settings = {
    ...STYLE_USES,
    codeBlockStyle: codeBlock,
  };
  nodes['your-styles'].nodes = Object.fromEntries(
    Object.entries(prefixes).map(([name, prefix]) => [
      `style:${name}`,
      {
        type: 'style' as const,
        bypassed: false,
        settings: {
          id: `S-${name}`,
          name,
          type: name === 'Term' ? ('Char' as const) : ('Para' as const),
          prefix,
          suffix: '',
          paraPrefix: '',
          deleteText: false,
          rawMarkup: false,
        },
      },
    ]),
  );
  return graph;
}

describe('how Styles runs back', () => {
  it('gives the frames each style whose text cannot come back, as the boxes say it', async () => {
    const graph = await stylesOf({ Note: '> ', Aside: '> ', Plain: '', Term: '_' });
    for (const id of ['styles', 'your-styles']) {
      expect(backOf(graph, id)).toEqual({
        runsBack: 'part',
        noWayBack: [
          { reason: 'styles-alike', styles: ['Note', 'Aside'], opening: '> ' },
          { reason: 'style-unmarked', style: 'Plain' },
          { reason: 'style-unclosed', style: 'Term' },
        ],
      });
    }
  });

  it('gives the box of a style what the format makes of it beside the others', async () => {
    const graph = await stylesOf({ Code: '', Note: '> ', Aside: '> ', Plain: '' }, 'S-Code');
    const back = nodesRunBack(graph);
    const alike = { reason: 'styles-alike', styles: ['Note', 'Aside'], opening: '> ' };
    expect(back.get('style:Code')).toEqual(BOTH);
    expect(back.get('style:Note')).toEqual({ runsBack: 'part', noWayBack: [alike] });
    expect(back.get('style:Aside')).toEqual({ runsBack: 'part', noWayBack: [alike] });
    expect(back.get('style:Plain')).toEqual({
      runsBack: 'part',
      noWayBack: [{ reason: 'style-unmarked', style: 'Plain' }],
    });
  });

  it('runs a style one way where the compile leaves its text out, and in part once skipped, with no mark', async () => {
    const graph = await stylesOf({ Gone: '> ' });
    Object.assign(nodeOf(graph, 'style:Gone').settings!, { deleteText: true });
    expect(nodesRunBack(graph).get('style:Gone')).toEqual({
      runsBack: 'one-way',
      noWayBack: [{ reason: 'style-left-out', style: 'Gone' }],
    });
    expect(backOf(bypassNode(graph, 'style:Gone', true), 'style:Gone')).toEqual({
      runsBack: 'part',
      noWayBack: [{ reason: 'style-unmarked', style: 'Gone' }],
    });
  });

  it('says of a style that the format writes nothing for that its text has no mark', async () => {
    const graph = await stylesOf({ List: '' });
    Object.assign(nodeOf(graph, 'style:List').settings!, { unwritten: true });
    expect(nodesRunBack(graph).get('style:List')).toEqual({
      runsBack: 'part',
      noWayBack: [{ reason: 'style-unmarked', style: 'List' }],
    });
  });

  it('says of the style for captions that only a table or an image marks it', async () => {
    const graph = await stylesOf({ Caption: '', Plain: '' });
    nodeOf(graph, 'style-uses').settings = { ...STYLE_USES, captionStyle: 'S-Caption' };
    expect(backOf(graph, 'style:Caption')).toEqual({
      runsBack: 'part',
      noWayBack: [{ reason: 'caption-unmarked', style: 'Caption' }],
    });
    expect(backOf(graph, 'style:Plain')).toEqual({
      runsBack: 'part',
      noWayBack: [{ reason: 'style-unmarked', style: 'Plain' }],
    });
  });
});

/** How a box of the fixture runs back once its settings have these changes. */
function changed(id: string, settings: Record<string, unknown>) {
  const graph = fixtureGraph();
  Object.assign(nodeOf(graph, id).settings!, settings);
  return nodesRunBack(graph).get(id);
}

/** The settings of a layout that writes the text of a document alone. */
const PLAIN_LAYOUT = {
  prefix: '',
  suffix: '',
  titles: false,
  blankLine: '',
  partStyles: {},
  characterStyles: {},
};

/** The reasons that some nodes give, each once. */
const wordsOf = (nodes: { noWayBack: object[] }[]) =>
  new Set(nodes.flatMap(({ noWayBack }) => noWayBack.map((no) => JSON.stringify(no))));

/** How the layout of the fixture's pages runs back, with these settings beside its text. */
const layoutWith = (own: object) => changed('layout:L-TEXT', { ...PLAIN_LAYOUT, ...own });

/** The separators of a kind of document, with this one between two of them. */
const between = (type: string, text = '') => ({
  before: 'Single',
  beforeText: '',
  between: type,
  betweenText: text,
  after: 'None',
  afterText: '',
});

/** How a section type runs back, by its layout with these settings, and by its own. */
function sectionWith(layout: object, settings: object = {}) {
  const graph = fixtureGraph();
  Object.assign(nodeOf(graph, 'layout:L-TEXT').settings!, PLAIN_LAYOUT, layout);
  Object.assign(nodeOf(graph, 'section-type:T-SECTION').settings!, settings);
  return backOf(graph, 'section-type:T-SECTION');
}

/** How the notes run back, by the switches of General Options, which can be skipped. */
function notesWith(settings: object, skip = false) {
  const graph = fixtureGraph();
  Object.assign(nodeOf(graph, 'general-options').settings!, settings);
  return backOf(bypassNode(graph, 'general-options', skip), 'footnotes-comments');
}

/** How a box of the fixture runs back once it is skipped. */
const skipped = (id: string) => backOf(bypassNode(fixtureGraph(), id, true), id);

describe('how each box runs back', () => {
  it('gives a reason for each box that does not run back both ways', () => {
    const back = nodesRunBack(fixtureGraph());
    const silent = everyNode(fixtureGraph())
      .filter(([id, node]) => back.has(id) && !isGroup(node))
      .map(([id]) => ({ id, ...back.get(id)! }))
      .filter(({ runsBack, noWayBack }) => runsBack !== 'both' && noWayBack.length === 0);
    expect(silent).toEqual([]);
  });

  it('names the documents that a box of Assemble Binder leaves out, where it leaves some', () => {
    expect(changed('compile-group', {})).toEqual(BOTH);
    expect(changed('compile-group', { group: { kind: 'draft' } })).toEqual(BOTH);
    expect(changed('compile-group', { group: { kind: 'selection', ids: [] } })).toEqual(
      inPart('items-left-out'),
    );
    expect(changed('included-documents', { scope: 'All' })).toEqual(BOTH);
    expect(changed('included-documents', { scope: 'Included' })).toEqual(inPart('items-left-out'));
    expect(changed('filter', { filter: undefined })).toEqual(BOTH);
    expect(changed('filter', { filter: { kind: 'label' } })).toEqual(inPart('items-left-out'));
    expect(changed('contents', { documents: { A: true, B: true } })).toEqual(BOTH);
    expect(changed('contents', { documents: { A: true, B: false } })).toEqual(
      inPart('items-left-out'),
    );
    expect(changed('matter', {})).toEqual(BOTH);
  });

  it('names what a layout writes of its own, and each setting that loses words', () => {
    expect(changed('layout:L-TEXT', PLAIN_LAYOUT)).toEqual(BOTH);
    for (const own of [
      { metadata: true },
      { titlePrefix: 'Part ' },
      { titleSuffix: '.' },
      { prefix: '* * *' },
      { suffix: '* * *' },
    ]) {
      expect(changed('layout:L-TEXT', { ...PLAIN_LAYOUT, ...own })).toEqual(inPart('layout-text'));
    }
    const lossy = { uppercasedWords: 3, blankLine: '* * *', partStyles: { text: 'Body' } };
    expect(layoutWith({ ...lossy, overrideFormatting: true })).toEqual(
      inPart('uppercased-words', 'blank-line-text', 'text-style'),
    );
    expect(layoutWith({ partStyles: { text: '' }, overrideFormatting: true })).toEqual(BOTH);
    expect(layoutWith({ characterStyles: { text: 'Code' }, overrideFormatting: true })).toEqual(
      inPart('text-style'),
    );
    expect(layoutWith({ ...lossy, overrideFormatting: false })).toEqual(
      inPart('uppercased-words', 'blank-line-text'),
    );
  });

  it('leaves out the title, the synopsis and the notes, and names what a title loses', () => {
    expect(layoutWith({ synopsis: true, notes: true, titleCase: 'Uppercase' })).toEqual(BOTH);
    expect(layoutWith({ titles: true })).toEqual(inPart('heading-level'));
    expect(layoutWith({ titles: true, hashCount: 0 })).toEqual(BOTH);
    expect(layoutWith({ titles: true, runIn: true })).toEqual(BOTH);
    expect(layoutWith({ titles: true, titleCase: 'Uppercase' })).toEqual(
      inPart('heading-level', 'title-case'),
    );
  });

  it('names a separator that writes a text, in Separators and in a layout with its own', () => {
    const plain = {
      folderSeparators: between('Double'),
      textSeparators: between('Custom', '\n\n'),
    };
    expect(changed('separators', plain)).toEqual(BOTH);
    for (const own of [
      { folderSeparators: between('PageBreak') },
      { textSeparators: between('Custom', '~ ~') },
      { textSeparators: { ...between('Single'), before: 'Custom', beforeText: '~ ~' } },
      { textSeparators: { ...between('Single'), after: 'PageBreak' } },
    ]) {
      expect(changed('separators', { ...plain, ...own })).toEqual(inPart('separator'));
    }
    for (const at of ['separatorBefore', 'separatorBetween', 'separatorAfter']) {
      const own = { ...PLAIN_LAYOUT, [at]: 'PageBreak' };
      expect(changed('layout:L-TEXT', own)).toEqual(BOTH);
      expect(changed('layout:L-TEXT', { ...own, ownSeparators: true })).toEqual(
        inPart('separator'),
      );
    }
  });

  it("gives a section type its layout's own reasons", () => {
    expect(sectionWith({ blankLine: '#' })).toEqual(inPart('blank-line-text'));
    expect(sectionWith({ titles: true })).toEqual(inPart('heading-level'));
    expect(sectionWith({}, { ownText: false })).toEqual(BOTH);
    // A picture alone as a prefix is no text that the layout's box shows.
    expect(sectionWith({}, { ownText: true })).toEqual(inPart('layout-text'));
    expect(sectionWith({ titles: true }, { layout: undefined })).toEqual(BOTH);
  });

  it('names the text that the format puts at the end of the file', () => {
    expect(changed('write', { documentSuffix: '' })).toEqual(BOTH);
    expect(changed('write', { documentSuffix: undefined })).toEqual(BOTH);
    expect(changed('write', { documentSuffix: 'THE END' })).toEqual(inPart('document-suffix'));
  });

  it('names the notes that the text keeps, by the switches of General Options', () => {
    const removed = { removeAnnotations: true, removeComments: true, removeFootnotes: false };
    expect(notesWith(removed)).toEqual(BOTH);
    expect(notesWith({ ...removed, removeAnnotations: false })).toEqual(inPart('kept-annotations'));
    expect(notesWith({ ...removed, removeComments: false })).toEqual(inPart('kept-comments'));
    expect(notesWith(removed, true)).toEqual(inPart('kept-annotations', 'kept-comments'));
  });

  it('names what the layouts share that no document gives', () => {
    const none = { includeSubtitles: false, placeholderTitles: false };
    expect(changed('shared-layout', none)).toEqual(BOTH);
    expect(changed('shared-layout', { includeSubtitles: true, placeholderTitles: true })).toEqual(
      inPart('subtitles', 'placeholder-titles'),
    );
  });

  it('names what Text to Markdown writes with no mark', () => {
    expect(changed('rich-text', { convertRichText: true })).toEqual(inPart('looks-unmarked'));
    expect(changed('rich-text', { convertRichText: false })).toEqual(inPart('looks-left-out'));
    expect(changed('tables-and-lists', { convertLists: true })).toEqual(inPart('joined-cell'));
    expect(changed('tables-and-lists', { convertLists: false })).toEqual(inPart('tables-as-text'));
    const links = { convertLinks: true, removeHyperlinks: false, updateTitleLinks: false };
    expect(changed('links', links)).toEqual(BOTH);
    expect(changed('links', { ...links, convertLinks: false })).toEqual(inPart('links-as-words'));
    expect(changed('links', { ...links, removeHyperlinks: true })).toEqual(
      inPart('links-as-words'),
    );
    expect(changed('links', { ...links, updateTitleLinks: true })).toEqual(inPart('title-links'));
    expect(inFixture('images')).toEqual(inPart('image'));
  });

  it('runs a box back both ways that changes nothing of the text', () => {
    const back = nodesRunBack(fixtureGraph());
    for (const id of ['markup', 'style-uses', 'processing']) {
      expect(back.get(id)).toEqual(BOTH);
    }
  });

  it('runs the counts and the table of contents one way, and one that is off both ways', () => {
    expect(nodesRunBack(fixtureGraph()).get('statistics')).toEqual(oneWay('counts'));
    expect(changed('table-of-contents', { generate: true })).toEqual(oneWay('contents-list'));
    expect(changed('table-of-contents', { generate: false })).toEqual(BOTH);
  });

  it('runs a skipped box back as the compile without its settings does', () => {
    expect(skipped('placeholders')).toEqual(BOTH);
    expect(skipped('rich-text')).toEqual(inPart('looks-left-out'));
    expect(skipped('tables-and-lists')).toEqual(inPart('tables-as-text'));
    expect(skipped('links')).toEqual(inPart('links-as-words'));
    expect(skipped('table-of-contents')).toEqual(oneWay('contents-list'));
    expect(skipped('footnotes-comments')).toEqual({
      runsBack: 'part',
      noWayBack: ['removeAnnotations', 'removeComments', 'removeFootnotes'].map((option) => ({
        reason: 'left-out',
        option,
      })),
    });
  });

  it('runs a box in a skipped group back as a skipped one', () => {
    const { graph, id } = collapseNodes(fixtureGraph(), ['placeholders'], 'Mine');
    expect(backOf(graph, id)).toEqual(oneWay('placeholders'));
    expect(backOf(bypassNode(graph, id, true), 'placeholders')).toEqual(BOTH);
  });
});
