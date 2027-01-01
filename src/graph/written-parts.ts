/** The parts of a section that a layout writes, whose styles then count in the output. */
import { OVERRIDDEN } from 'scriv-tools';
import type { FormatDesign, LayoutDesign, LayoutPart } from 'scriv-tools';

/** The parts that take a subtitle, where a section has more than one of them. */
const SUBTITLED = ['synopsis', 'notes', 'text'] as const satisfies readonly LayoutPart[];

/**
 * The parts of a section that a layout writes in the style it gives them. The text and the notes
 * take a style only with Override text and notes formatting on (L&L manual 24.2.3, Override Text and
 * Notes Formatting). A title's prefix and suffix make a heading also where the layout leaves the
 * title out, but one of only spaces takes no style. A section takes subtitles where the format has them on and the layout writes more than
 * one of the parts that take one.
 *
 * @param layout - The layout.
 * @param format - Whether the format inserts subtitles between text elements.
 * @returns The parts, in the order of the layout's Formatting tab.
 */
export function writtenParts(
  layout: LayoutDesign,
  { includeSubtitles }: Pick<FormatDesign, 'includeSubtitles'>,
): LayoutPart[] {
  const isStyled = (part: LayoutPart) => layout.overrideFormatting || !OVERRIDDEN.has(part);
  const written: [part: LayoutPart, isWritten: boolean][] = [
    ['title', layout.titles],
    ['titlePrefix', layout.titlePrefix.trim() !== ''],
    ['titleSuffix', layout.titleSuffix.trim() !== ''],
    ['metadata', layout.metadata],
    ['synopsis', layout.synopsis],
    ['subtitles', includeSubtitles && SUBTITLED.filter((part) => layout[part]).length > 1],
    ['text', layout.text && isStyled('text')],
    ['notes', layout.notes && isStyled('notes')],
  ];
  return written.flatMap(([part, isWritten]) => (isWritten ? [part] : []));
}
