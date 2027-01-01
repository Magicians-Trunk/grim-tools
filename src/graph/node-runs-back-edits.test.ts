/** What the boxes say of their steps, held to what the uncompile does with a change to the file. */
import { newStyleDesign } from 'scriv-tools';
import type { FormatDesign, LayoutDesign, StyleDesign } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { edited } from '../../test/edited-file.ts';
import type { Made } from '../../test/edited-file.ts';
import { post } from '../../test/graphs.ts';
import { bypassNode, scriptNode } from './change-graph.ts';

/** A script in a step's place. */
const SCRIPT = { tool: '/bin/stand-in', arguments: [], environment: {}, shell: false };

/** Puts one text in place of another, once. */
const put = (was: string, now: string) => (text: string) => text.replace(was, now);

/** The reasons of a box, by their names. */
const reasonsOf = (back: Awaited<ReturnType<typeof edited>>['back'], id: string) =>
  back.get(id)!.noWayBack.map(({ reason }) => reason);

/** A box that says why, an edit that stays out by it, and one beside it that comes back. */
interface Case {
  made: Made;
  /** The boxes that give the reason. */
  boxes: string[];
  reason: string;
  out: [was: string, now: string];
  back: [was: string, now: string];
}

const separators = (text: string): FormatDesign['textSeparators'] => ({
  before: 'Custom',
  beforeText: text,
  between: 'Custom',
  betweenText: text,
  after: 'None',
  afterText: '',
});

/** An inline annotation, as Scrivener stores one. */
const ANNOTATION = String.raw`\{\\Scrv_annot \\color=\{\\R=1.0\\G=0.0\\B=0.0\} \\text=my note\\end_Scrv_annot\}`;

/** An image, on a paragraph of its own. */
const IMAGE = String.raw`Intro\
\
{\*\shppict{\pict {\*\nisusfilename chart}\picw1\pich1\picwgoal40\pichgoal40\jpegblip ffd8}}\
\
after`;

/** A table of one column, whose second cell holds two paragraphs. */
const TABLE = String.raw`\trowd\cellx2160\pard\intbl head\cell\row\trowd\cellx2160\pard\intbl one\
two\cell\row\pard after`;

/** A link to the page itself. */
const LINK = String.raw`See {\field{\*\fldinst{HYPERLINK "scrivlnk://INTRO"}}{\fldrslt Intro}} here`;

/** A paragraph of the page in its first style. */
const STYLED = '<$Scr_Ps::0>text a<!$Scr_Ps::0>';

const marked = (more: Partial<StyleDesign> = {}): StyleDesign => ({
  ...newStyleDesign('Marked', 'Para'),
  id: 'F-MARKED',
  prefix: '| ',
  ...more,
});

/** A format of these styles, which it uses for no purpose. */
const withStyles = (...styles: StyleDesign[]): Partial<FormatDesign> => ({
  styles,
  blockQuoteStyle: '',
  codeBlockStyle: '',
  codeSpanStyle: '',
});

/** Two styles that write the same before a run of paragraphs. */
const ALIKE = withStyles(marked(), marked({ name: 'Block Quote', id: 'F-QUOTE' }));

/** A layout whose sample of the text is in a style. */
const IN_STYLE: Made = {
  format: withStyles(marked()),
  layout: { partStyles: { title: '', titlePrefix: '', titleSuffix: '', text: 'F-MARKED' } },
};

const titled: Partial<LayoutDesign> = { titles: true };
const subtitled: Made = {
  files: { 'synopsis.txt': 'Syn here' },
  layout: { ...titled, synopsis: true },
  format: { includeSubtitles: true },
};
const row = (replace: string, more: object = {}): Made => ({
  page: 'The cat sat',
  choices: { replacements: [{ replace, with: 'dog', caseSensitive: true, ...more }] },
});

const CASES: Record<string, Case> = {
  'a separator': {
    made: { format: { textSeparators: separators('\n~ ~\n') } },
    boxes: ['separators', 'join-and-write'],
    reason: 'separator',
    out: ['~ ~', '+ +'],
    back: ['Plain', 'New'],
  },
  "a layout's own separator": {
    made: {
      layout: {
        ownSeparators: true,
        separatorBefore: 'Custom',
        separatorBeforeText: '\n~ ~\n',
        separatorBetween: 'Custom',
        separatorBetweenText: '\n~ ~\n',
      },
    },
    boxes: ['layout:L-TEXT', 'section-type:T-SECTION'],
    reason: 'separator',
    out: ['~ ~', '+ +'],
    back: ['Plain', 'New'],
  },
  'the Document suffix': {
    made: { format: { documentSuffix: '\n\nTHE END' } },
    boxes: ['write'],
    reason: 'document-suffix',
    out: ['THE END', 'FIN'],
    back: ['Plain', 'New'],
  },
  'an annotation that the text keeps': {
    made: { page: `Word ${ANNOTATION} here`, choices: { removeAnnotations: false } },
    boxes: ['footnotes-comments', 'text-to-markdown'],
    reason: 'kept-annotations',
    out: ['my note', 'my remark'],
    back: ['here', 'there'],
  },
  'an annotation that a skipped General Options keeps': {
    made: {
      page: `Word ${ANNOTATION} here`,
      graph: (graph) => bypassNode(graph, 'general-options', true),
    },
    boxes: ['footnotes-comments'],
    reason: 'kept-annotations',
    out: ['my note', 'my remark'],
    back: ['here', 'there'],
  },
  'an image that goes': {
    made: { page: IMAGE },
    boxes: ['images', 'text-to-markdown'],
    reason: 'image',
    out: ['![][chart]\n\n', ''],
    back: ['after', 'later'],
  },
  'an image of another file': {
    made: { page: IMAGE },
    boxes: ['images'],
    reason: 'image',
    out: ['chart.jpg', 'map.jpg'],
    back: ['after', 'later'],
  },
  "a heading's level": {
    made: { layout: titled },
    boxes: ['layout:L-TEXT', 'section-type:T-SECTION'],
    reason: 'heading-level',
    out: ['## Intro', '#### Intro'],
    back: ['## Intro', '## Outro'],
  },
  'a title prefix': {
    made: { layout: { ...titled, titlePrefix: 'Part ' } },
    boxes: ['layout:L-TEXT', 'section-type:T-SECTION'],
    reason: 'layout-text',
    out: ['Part Intro', 'Chapter Intro'],
    back: ['Part Intro', 'Part Outro'],
  },
  'the case of a title': {
    made: { layout: { ...titled, titleCase: 'Uppercase' } },
    boxes: ['layout:L-TEXT', 'section-type:T-SECTION'],
    reason: 'title-case',
    out: ['INTRO', 'OUTRO'],
    back: ['Plain', 'New'],
  },
  'first words in capitals': {
    made: { layout: { uppercasedWords: 1 } },
    boxes: ['layout:L-TEXT', 'section-type:T-SECTION'],
    reason: 'uppercased-words',
    out: ['PLAIN', 'BARE'],
    back: ['words', 'terms'],
  },
  'a text for each empty line': {
    made: { page: 'One\\\n\\\ntwo', layout: { blankLine: '#' } },
    boxes: ['layout:L-TEXT', 'section-type:T-SECTION'],
    reason: 'blank-line-text',
    out: ['\n#\n', '\n\n'],
    back: ['two', 'too'],
  },
  'a subtitle': {
    made: subtitled,
    boxes: ['shared-layout'],
    reason: 'subtitles',
    out: ['**Synopsis**', '**Summary**'],
    back: ['Syn here', 'Syn now'],
  },
  'the first words of a document that has them as its title': {
    made: { layout: titled, format: { placeholderTitles: true } },
    boxes: ['shared-layout'],
    reason: 'placeholder-titles',
    out: ['First line\nmore', 'Other line\nmore'],
    back: ['# First line\n\n', '# A title\n\n'],
  },
  'strikethrough, with rich text on': {
    made: { choices: { convertRichText: true } },
    boxes: ['rich-text'],
    reason: 'looks-unmarked',
    out: ['words', '~~words~~'],
    back: ['words', '**words**'],
  },
  'bold, with rich text off': {
    made: { choices: { convertRichText: false } },
    boxes: ['rich-text'],
    reason: 'looks-left-out',
    out: ['words', '**words**'],
    back: ['words', 'terms'],
  },
  'bold, with Rich text to Markdown skipped': {
    made: {
      choices: { convertRichText: true },
      graph: (graph) => bypassNode(graph, 'rich-text', true),
    },
    boxes: ['rich-text'],
    reason: 'looks-left-out',
    out: ['words', '**words**'],
    back: ['words', 'terms'],
  },
  'a table cell of two paragraphs': {
    made: { page: TABLE },
    boxes: ['tables-and-lists'],
    reason: 'joined-cell',
    out: ['two', 'ten'],
    back: ['head', 'top'],
  },
  'a link with the prefix of its title': {
    made: {
      page: LINK,
      choices: { convertLinks: true },
      layout: { ...titled, titlePrefix: 'Part ' },
      format: { updateTitleLinks: true },
    },
    boxes: ['links'],
    reason: 'title-links',
    out: ['[Part Intro', '[Part Outro'],
    back: ['here', 'there'],
  },
  'new text that two styles alike both fit': {
    made: { page: 'text a', format: ALIKE },
    boxes: ['style:Marked', 'your-styles', 'styles'],
    reason: 'styles-alike',
    out: ['text a', 'text a\n\n| text c'],
    back: ['text a', 'text b'],
  },
  'a curly quote': {
    made: { format: { removeSmartPunctuation: true } },
    boxes: ['transformations'],
    reason: 'smart-punctuation',
    out: ['words', '“words”'],
    back: ['words', 'terms'],
  },
  "a placeholder's value": {
    made: { page: 'By <$projecttitle> here' },
    boxes: ['placeholders'],
    reason: 'placeholders',
    out: ['Fixture', 'Other'],
    back: ['here', 'there'],
  },
  'a count': {
    made: { page: 'It has <$wc> words here' },
    boxes: ['statistics'],
    reason: 'counts',
    out: ['has 0', 'has 9'],
    back: ['here', 'there'],
  },
  'the table of contents': {
    made: { page: 'Before\\\n<$toc>\\\nafter' },
    boxes: ['table-of-contents'],
    reason: 'contents-list',
    out: ['[First line]', '[Other line]'],
    back: ['after', 'later'],
  },
  'words that a regular expression finds': {
    made: row('c.t', { regex: true }),
    boxes: ['project-replacements'],
    reason: 'regular-expression',
    out: ['sat', 'cat sat'],
    back: ['sat', 'ran'],
  },
  'words that a row takes out': {
    made: row('cat ', { with: '' }),
    boxes: ['project-replacements'],
    reason: 'removes-text',
    out: ['sat', 'cat sat'],
    back: ['sat', 'ran'],
  },
  'words that a row finds in any capitals': {
    made: row('cat', { caseSensitive: false }),
    boxes: ['project-replacements'],
    reason: 'any-case',
    out: ['sat', 'Cat sat'],
    back: ['sat', 'ran'],
  },
  'words that a tool wrote': {
    made: {
      tool: put('Plain', 'Tooled'),
      graph: (graph) => {
        graph.nodes['after-compile'].nodes.mine = post();
        return graph;
      },
    },
    boxes: ['mine', 'after-compile'],
    reason: 'own-tool',
    out: ['Tooled', 'Changed'],
    back: ['more', 'less'],
  },
};

describe('a box and the uncompile', () => {
  it.each(Object.entries(CASES))('say the same of %s', async (_, given) => {
    const stays = await edited(given.made, put(...given.out));
    for (const box of given.boxes) {
      expect(reasonsOf(stays.back, box)).toContain(given.reason);
    }
    expect(stays.changes.length).toBeGreaterThan(0);
    expect(stays.changes).not.toContainEqual([]);
    expect(stays.set.items).toEqual([]);
    const comes = await edited(given.made, put(...given.back));
    expect(comes.changes).toEqual([[]]);
    expect(comes.set.items).toHaveLength(1);
  });

  it('say that the title, the synopsis and the notes of a layout come back', async () => {
    const made: Made = {
      files: { 'synopsis.txt': 'Syn here', 'notes.rtf': String.raw`{\rtf1\ansi Note here}` },
      layout: { titles: true, runIn: true, synopsis: true, notes: true },
    };
    for (const [was, now] of [
      ['Intro', 'Outro'],
      ['Syn here', 'Syn now'],
      ['Note here', 'Note now'],
    ] as const) {
      const { changes, back } = await edited(made, put(was, now));
      expect(changes).toEqual([[]]);
      expect(back.get('layout:L-TEXT')).toEqual({ runsBack: 'both', noWayBack: [] });
      expect(back.get('section-type:T-SECTION')).toEqual({ runsBack: 'both', noWayBack: [] });
    }
  });

  it("say that a script stands in a step's place, through which the page's words come back", async () => {
    const made: Made = {
      page: String.raw`Say \u8220?words\u8221? here`,
      format: { removeSmartPunctuation: true },
      // The script leaves the quotes as they are.
      script: { step: 'transformations', prints: 'late-placeholders' },
      graph: (graph) => scriptNode(graph, 'transformations', SCRIPT),
    };
    const { compiled, changes, back, page } = await edited(made, put('here', 'there'));
    expect(compiled).toContain('Say “words” here');
    expect(changes).toEqual([[]]);
    expect(page).toBe('Say “words” there');
    expect(back.get('transformations')).toEqual({
      runsBack: 'one-way',
      noWayBack: [{ reason: 'own-tool' }],
    });
  });

  it('say that a caption comes back under its table', async () => {
    const caption = { ...marked({ prefix: '' }), id: 'F-CAPTION' };
    const page = String.raw`\trowd\cellx2160\pard\intbl head\cell\row\trowd\cellx2160\pard\intbl one\cell\row\pard ${STYLED}`;
    const {
      changes,
      back,
      page: text,
    } = await edited(
      {
        page,
        styles: ['S-MARKED'],
        format: { ...withStyles(caption), captionStyle: 'F-CAPTION' },
      },
      put('[text a]', '[text b]'),
    );
    expect(changes).toEqual([[]]);
    expect(text).toBe('head\none\ntext b');
    expect(reasonsOf(back, 'style:Marked')).toEqual(['caption-unmarked']);
  });

  it('say that new text under a style with no mark comes back with no style', async () => {
    const made: Made = { page: STYLED, styles: ['S-BULLETS'], format: withStyles() };
    const { changes, back, page } = await edited(made, put('text a', 'text a\n\ntext c'));
    expect(changes).toEqual([[]]);
    expect(page).toBe('text a\n\ntext c');
    expect(reasonsOf(back, 'style:Bullet List')).toEqual(['style-unmarked']);
  });

  it('say that new text comes back where one of two styles alike compiles to the file', async () => {
    // Marked writes its mark once for the two paragraphs, so the new one is a Block Quote.
    const made: Made = { page: STYLED, styles: ['S-MARKED'], format: ALIKE };
    const { set, back } = await edited(made, put('| text a', '| text a\n\n| text c'));
    expect(reasonsOf(back, 'style:Marked')).toContain('styles-alike');
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([undefined]);
    expect(set.items).toHaveLength(1);
  });

  it('say that new text stays out where a layout puts text in a style', async () => {
    const { compiled, changes, back } = await edited(
      { ...IN_STYLE, layout: { ...IN_STYLE.layout, overrideFormatting: true } },
      put('| Plain words', '| Plain words\n\ncut\n\n| New words'),
    );
    expect(compiled).toContain('| Plain words');
    expect(changes).toEqual([['text-style'], ['text-style']]);
    expect(reasonsOf(back, 'layout:L-TEXT')).toEqual(['text-style']);
    expect(reasonsOf(back, 'section-type:T-SECTION')).toEqual(['text-style']);
  });

  it('say that new text comes back where Override text and notes formatting is off', async () => {
    const { compiled, changes, back, page } = await edited(
      IN_STYLE,
      put('Plain words', 'Plain words\n\nNew words'),
    );
    expect(compiled).not.toContain('|');
    expect(changes).toEqual([[]]);
    expect(page).toBe('Plain words\n\nNew words');
    expect(back.get('layout:L-TEXT')).toEqual({ runsBack: 'both', noWayBack: [] });
    expect(back.get('section-type:T-SECTION')).toEqual({ runsBack: 'both', noWayBack: [] });
  });

  it('say that a replacement row with nothing to find changes nothing', async () => {
    const { changes, back } = await edited(row('', { with: '' }), put('cat', 'cow'));
    expect(changes).toEqual([[]]);
    expect(back.get('project-replacements')).toEqual({ runsBack: 'both', noWayBack: [] });
  });
});
