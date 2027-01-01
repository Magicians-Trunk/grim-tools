/** The styles that stop the compile on a part, held against what the compile itself does. */
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { newFormat, newLayoutDesign, newStyleDesign, setFormatDesign } from 'scriv-tools';
import type { FoundFormat, LayoutDesign, Project } from 'scriv-tools';
import { fixtureModel } from '../../test/fixture-project.ts';
import { stoppingStyles } from './stopping-styles.ts';

/** A style that writes text, one that writes some before each paragraph, one plain, one of characters. */
const HASHES = { ...newStyleDesign('Hashes', 'Para'), prefix: '# ' };
const LINES = { ...newStyleDesign('Lines', 'Para'), paraPrefix: '| ' };
const PLAIN = newStyleDesign('Plain', 'Para');
const SPAN = { ...newStyleDesign('Span', 'Char'), prefix: '*' };
const GONE = { ...newStyleDesign('Gone', 'Char'), deleteText: true };

let project: Project;
let made = 0;

beforeAll(async () => {
  ({ project } = await fixtureModel());
});

/** A format with the styles and one layout, whose title has hashes but for these changes. */
async function formatWith(
  changed: Partial<LayoutDesign>,
  includeSubtitles = false,
): Promise<FoundFormat> {
  made += 1;
  const found = await newFormat(project, `Format ${made}`);
  const layout = { ...newLayoutDesign('Text'), id: 'L', titles: true, hashCount: 2, ...changed };
  await setFormatDesign(project, found, {
    styles: [HASHES, LINES, PLAIN, SPAN, GONE],
    layouts: [layout],
    includeSubtitles,
  });
  return found;
}

const stopping = async (changed: Partial<LayoutDesign> = {}, includeSubtitles = false) =>
  stoppingStyles(project, await formatWith(changed, includeSubtitles)).L!;
const styled = (partStyles: LayoutDesign['partStyles']) => ({
  partStyles: { title: '', titlePrefix: '', titleSuffix: '', text: '', ...partStyles },
});

describe('the styles that stop the compile on a part of a layout', () => {
  it('are those on the subtitles that write more than the ends of a paragraph style', async () => {
    const several = { synopsis: true, text: true };
    expect((await stopping(several, true)).subtitles).toEqual([LINES.id, SPAN.id, GONE.id]);
    expect((await stopping({ text: true, synopsis: false }, true)).subtitles).toEqual([]);
    expect((await stopping(several)).subtitles).toEqual([]);
  });

  it('are the character styles that delete a whole title with no hashes', async () => {
    expect((await stopping({ hashCount: 0 })).title).toEqual([GONE.id]);
  });

  it('are those that write text beside the hashes of a title, and no character style', async () => {
    expect((await stopping()).title).toEqual([HASHES.id, LINES.id]);
  });

  it('are none on a prefix that the layout does not write', async () => {
    const { titlePrefix } = await stopping();
    expect(titlePrefix).toEqual([]);
    const written = await stopping({ titlePrefix: 'Part ', hashCount: 0 });
    expect(written.titlePrefix).toEqual([HASHES.id, LINES.id]);
  });

  it('go by the styles of the other parts of the title, with none a choice that can stop too', async () => {
    const { titlePrefix, title } = await stopping({
      hashCount: 0,
      titlePrefix: 'Part ',
      ...styled({ title: HASHES.id, titlePrefix: HASHES.id }),
    });
    expect(titlePrefix).toEqual(['', LINES.id, PLAIN.id]);
    expect(title).toEqual(['', LINES.id, PLAIN.id]);
  });

  it('are those with a prefix or a suffix on a text, which can hold a table', async () => {
    expect((await stopping()).text).toEqual([HASHES.id]);
    expect((await stopping({ text: false })).text).toEqual([]);
  });

  it('are none in a format with no styles', async () => {
    const found = await formatWith({});
    delete found.model.styles;
    expect(stoppingStyles(project, found).L).toEqual({
      title: [],
      titlePrefix: [],
      titleSuffix: [],
      text: [],
      subtitles: [],
    });
  });

  it('are none of a format that the compile stops on whatever its styles are', async () => {
    const found = await formatWith({});
    found.model.supportedTypes = ['docx'];
    expect(stoppingStyles(project, found)).toEqual({});
  });

  it('are none of a format that has several file types, with nothing to choose one', async () => {
    const found = await formatWith({});
    found.model.supportedTypes = ['mmd-html', 'pandoc-epub'];
    expect(stoppingStyles(project, found)).toEqual({});
    // The type that the caller gives chooses one.
    expect(stoppingStyles(project, found, 'mmd-html').L!.text).toEqual([HASHES.id]);
  });

  it('keep a fault of the read itself in sight', async () => {
    const found = await formatWith({});
    Object.defineProperty(found.model, 'mmd', {
      get: () => {
        throw new TypeError('made up');
      },
    });
    expect(() => stoppingStyles(project, found)).toThrow('made up');
  });
});
