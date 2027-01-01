/** The styles that stop the compile on a part of a layout, so that a person knows before a choice. */
import {
  compileFormat,
  fileTypeFor,
  FileTypeError,
  subtitleEnds,
  titleLine,
  UnsupportedError,
} from 'scriv-tools';
import type {
  CompileFormat,
  FileType,
  FoundFormat,
  LayoutPart,
  PartStyle,
  PartStyles,
  Project,
} from 'scriv-tools';

/** The parts whose own style alone can stop the compile. */
const STOPPING_PARTS = [
  'title',
  'titlePrefix',
  'titleSuffix',
  'text',
  'subtitles',
] as const satisfies LayoutPart[];

/** A part whose own style alone can stop the compile. */
type StoppingPart = (typeof STOPPING_PARTS)[number];

/**
 * By a layout's ID and a part of it, the ID of each style that the compile stops on there, or `''` for
 * no paragraph style. On the title, on what stands around it and on the subtitles, that is always. On
 * the text, it is where the text holds a table.
 */
export type StoppingStyles = Record<string, Partial<Record<LayoutPart, string[]>>>;

/** A compile format's layout. */
type Layout = CompileFormat['layouts'] extends ReadonlyMap<string, infer Held> ? Held : never;

/** A style that a person can choose for a part, or none with no name. */
interface Choice {
  id: string;
  name?: string;
  type?: string;
}

/** What a read gives, or none where the compile stops on it. */
function unlessStopped<Read>(read: () => Read): Read | undefined {
  try {
    return read();
  } catch (failed) {
    if (failed instanceof UnsupportedError || failed instanceof FileTypeError) {
      return undefined;
    }
    throw failed;
  }
}

/** Whether the compile stops on a layout's title line with these styles. */
const stopsTitle = (layout: Layout, styles: PartStyles, format: CompileFormat): boolean =>
  unlessStopped(() =>
    titleLine({ ...layout, styles }, format, { hasTitle: layout.includeTitles }),
  ) === undefined;

/** Whether a layout writes its subtitles, which it does only between two parts or more. */
const hasSubtitles = (
  { includeSynopsis, includeNotes, includeText }: Layout,
  { includeSubtitles }: CompileFormat,
) => includeSubtitles && [includeSynopsis, includeNotes, includeText].filter(Boolean).length > 1;

/** Whether the compile stops on a layout's subtitles with these styles. */
const stopsSubtitles = (layout: Layout, styles: PartStyles, format: CompileFormat): boolean =>
  hasSubtitles(layout, format) &&
  unlessStopped(() => subtitleEnds({ ...layout, styles }, { format })) === undefined;

/** Whether a style writes a prefix or a suffix, for which the compile has no place in a table. */
function hasEnds({ styles }: CompileFormat, name: string | undefined): boolean {
  const { prefix = '', suffix = '' } = styles.get(name ?? '') ?? {};
  return `${prefix}${suffix}` !== '';
}

/**
 * The styles of a format that the compile would stop on, were they on a part of a layout, by the
 * compile's own check. A paragraph style goes on a part in place of all that it has, and a character
 * style around the paragraph style that it has.
 *
 * @param project - The project.
 * @param found - The format.
 * @param type - The file type of the compile. By default, the one of a compile that asks for none.
 * @returns The styles by layout and part. None for a format that the compile stops on anyway.
 */
export function stoppingStyles(
  project: Project,
  found: FoundFormat,
  type?: FileType,
): StoppingStyles {
  const format = unlessStopped(() => compileFormat(found, fileTypeFor(project, found, type)));
  if (!format) {
    return {};
  }
  const choices: Choice[] = [{ id: '' }, ...(found.model.styles ?? [])];
  const stops: StoppingStyles = {};
  for (const [layoutId, layout] of format.layouts) {
    const stopsOn = (part: StoppingPart, { name, type: kind }: Choice) => {
      const isCharacter = kind === 'Char';
      if (part === 'text') {
        return !isCharacter && layout.includeText && hasEnds(format, name);
      }
      const { [part]: held, ...others } = layout.styles;
      const stopsIn = (own: PartStyle) =>
        (part === 'subtitles' ? stopsSubtitles : stopsTitle)(
          layout,
          { ...others, [part]: own },
          format,
        );
      if (!isCharacter) {
        return stopsIn(name === undefined ? {} : { paragraph: name });
      }
      // The paragraph style of the part stays, and can stop the compile whatever goes around it.
      const paragraph = held?.paragraph === undefined ? {} : { paragraph: held.paragraph };
      return !stopsIn(paragraph) && stopsIn({ ...paragraph, character: name! });
    };
    stops[layoutId] = Object.fromEntries(
      STOPPING_PARTS.map((part) => [
        part,
        choices.filter((style) => stopsOn(part, style)).map(({ id }) => id),
      ]),
    );
  }
  return stops;
}
