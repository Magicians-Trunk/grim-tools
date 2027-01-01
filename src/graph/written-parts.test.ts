import { describe, expect, it } from 'vite-plus/test';
import { newLayoutDesign } from 'scriv-tools';
import type { LayoutDesign } from 'scriv-tools';
import { writtenParts } from './written-parts.ts';

/** A layout that writes nothing, but for these changes. */
const layout = (changed: Partial<LayoutDesign>): LayoutDesign => ({
  ...newLayoutDesign('Text'),
  titles: false,
  metadata: false,
  synopsis: false,
  text: false,
  notes: false,
  ...changed,
});
const PLAIN = { includeSubtitles: false };

describe('the parts that a layout writes in a style', () => {
  it('are those that it includes', () => {
    expect(writtenParts(layout({}), PLAIN)).toEqual([]);
    expect(writtenParts(layout({ titles: true, metadata: true, synopsis: true }), PLAIN)).toEqual([
      'title',
      'metadata',
      'synopsis',
    ]);
  });

  it('hold the text and the notes only with Override text and notes formatting on', () => {
    const both = { text: true, notes: true };
    expect(writtenParts(layout(both), PLAIN)).toEqual([]);
    expect(writtenParts(layout({ ...both, overrideFormatting: true }), PLAIN)).toEqual([
      'text',
      'notes',
    ]);
  });

  it('hold a title prefix and suffix also where the layout leaves the title out', () => {
    const around = { titlePrefix: 'Chapter ', titleSuffix: '.' };
    expect(writtenParts(layout(around), PLAIN)).toEqual(['titlePrefix', 'titleSuffix']);
  });

  it('hold no title prefix or suffix of only spaces, which takes no style', () => {
    const spaces = { titles: true, titlePrefix: '  ', titleSuffix: '\n ' };
    expect(writtenParts(layout(spaces), PLAIN)).toEqual(['title']);
  });

  it('hold the subtitles where the format has them and more than one part takes one', () => {
    const subtitled = { includeSubtitles: true };
    expect(writtenParts(layout({ synopsis: true, metadata: true }), subtitled)).not.toContain(
      'subtitles',
    );
    const two = layout({ synopsis: true, text: true });
    expect(writtenParts(two, subtitled)).toEqual(['synopsis', 'subtitles']);
    expect(writtenParts(two, PLAIN)).toEqual(['synopsis']);
  });
});
