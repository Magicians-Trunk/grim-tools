/** What the blocks of each page were as its file last came in or went out, for the record. */
import {
  isMarkdownFile,
  markdownText,
  textBytes,
  textRecord,
  utf8Text,
  whyNotUtf8,
} from 'scriv-tools';
import type { TextRecords } from 'scriv-tools';
import { hashOf } from '../run/hash-of.ts';
import { itemTimes } from './item-times.ts';
import { lastCommit, pulledItems } from './pulled-items.ts';
import { stillMade } from './made-items.ts';
import { readMade, readTexts, withRecord, readWritten, writeWritten } from './written-record.ts';
import type { PageText, WrittenPlace } from './written-record.ts';
import { projectState } from './written-state.ts';

/** What the record has of the blocks of each page, by the path of its file from the folder. */
export type PageTexts = ReadonlyMap<string, PageText>;

/** Each page that the record has anew: what it had, if anything, and what it has. */
export type TextsChanged = ReadonlyMap<
  string,
  {
    /** What the record had of the page. None where it had nothing. */
    was: PageText | undefined;
    /** What the record has of the page now. */
    now: PageText;
  }
>;

/** How many digits of the hash of a file say that its bytes are the same. */
const HASH_DIGITS = 16;

/** What of a page the record says besides when. */
type PageBlocks = Pick<PageText, 'text' | 'of'>;

/** What the record keeps of each file whose text the project has as a whole. It keeps none that is no Markdown, or is not in UTF-8. */
export async function blocksOf(
  held: PageTexts,
  files: Iterable<readonly [string, string | Uint8Array]>,
): Promise<Map<string, PageBlocks>> {
  const blocks = new Map<string, PageBlocks>();
  for (const [file, content] of files) {
    const bytes = typeof content === 'string' ? textBytes(content) : content;
    if (!isMarkdownFile(file) || whyNotUtf8(bytes) !== undefined) {
      continue;
    }
    const of = (await hashOf(bytes)).slice(0, HASH_DIGITS);
    const had = held.get(file);
    // The blocks of a page take far longer to hash than its bytes, and most pages stay as they were.
    const text = had?.of === of ? had.text : textRecord(file, markdownText(utf8Text(bytes).text));
    blocks.set(file, { text, of });
  }
  return blocks;
}

/** What the disk and git say of the project as the record hears of a page. */
async function moment({ scriv, folder, fileSystem }: WrittenPlace) {
  const times = [...(await itemTimes(scriv, fileSystem)).values()];
  const commit = await lastCommit(folder, fileSystem);
  return {
    at: times.reduce((last, each) => Math.max(last, each), 0),
    ...(commit === undefined ? {} : { commit }),
  };
}

/**
 * The blocks of the pages, with those of some files as they are now, once the project and the files are
 * saved.
 *
 * @param held - What the record has.
 * @param blocks - The files that came in or went out, by their paths from the folder.
 */
export async function withTexts(
  place: WrittenPlace,
  held: PageTexts,
  blocks: ReadonlyMap<string, PageBlocks>,
): Promise<{ all: PageTexts; changed: TextsChanged }> {
  const now = await moment(place);
  const anew = new Map([...blocks].map(([file, each]) => [file, { ...each, ...now }]));
  return {
    all: new Map([...held, ...anew]),
    changed: new Map([...anew].map(([file, each]) => [file, { was: held.get(file), now: each }])),
  };
}

const isSame = (one: PageText | undefined, other: PageText) =>
  one !== undefined &&
  one.text === other.text &&
  one.of === other.of &&
  one.at === other.at &&
  one.commit === other.commit;

/**
 * The blocks of the pages as they were before some files came in, once the project is back as it was. A
 * page that the record has otherwise since, as after a compile, stays.
 *
 * @returns None where nothing goes back.
 */
export async function withoutTexts(
  place: WrittenPlace,
  held: PageTexts,
  changed: TextsChanged,
): Promise<PageTexts | undefined> {
  const back = [...changed].filter(([file, { now }]) => isSame(held.get(file), now));
  if (back.length === 0) {
    return undefined;
  }
  const { at } = await moment(place);
  const all = new Map(held);
  for (const [file, { was }] of back) {
    if (was === undefined) {
      all.delete(file);
      continue;
    }
    const { saving, ...before } = was;
    // The mark of the save has the items that something wrote before. The undo wrote the others.
    all.set(file, saving === undefined ? before : { ...before, at });
  }
  return all;
}

/**
 * Keeps, right before a save takes files in, that the record does not have them. The record of the save
 * takes the mark away. Where a computer stops between the two, the mark says that the record is old.
 *
 * @param files - The files, by their paths from the folder.
 * @throws Error When nothing can write the record, so that nothing is saved.
 */
export const markSaving = (place: WrittenPlace, files: readonly string[]): Promise<void> =>
  withRecord(place, async () => {
    const all = await readTexts(place);
    const held = files.filter((file) => all.has(file));
    const [had, made] = [await readMade(place), await stillMade(place)];
    if (held.length === 0 && made.size === had.size) {
      return;
    }
    const state = await projectState(place);
    const times = await itemTimes(place.scriv, place.fileSystem);
    for (const file of held) {
      const { saving, written = [], ...page } = all.get(file)!;
      if (saving !== undefined && saving !== state) {
        // An earlier save ended with no record, so nothing knows the text of before.
        all.delete(file);
        continue;
      }
      const since = [...times].filter(([, time]) => time > page.at).map(([id]) => id);
      all.set(file, { ...page, written: [...new Set([...written, ...since])], saving: state });
    }
    await writeWritten(place, await readWritten(place), { last: 'stays', texts: all, made });
  });

/**
 * Takes the marks of `markSaving` away where the project is as it was before the save, so that the save
 * never wrote it: it failed, or a person stopped it.
 */
export const endSaving = (place: WrittenPlace): Promise<void> =>
  withRecord(place, async () => {
    const all = await readTexts(place);
    const marked = [...all].filter(([, { saving }]) => saving !== undefined);
    const state = marked.length === 0 ? undefined : await projectState(place);
    const ended = marked.filter(([, { saving }]) => saving === state);
    for (const [file, { saving: _, ...had }] of ended) {
      all.set(file, had);
    }
    if (ended.length > 0) {
      await writeWritten(place, await readWritten(place), { last: 'stays', texts: all });
    }
  });

/**
 * What the record has of each file as it last came in or went out, with what makes it unsure: a save that
 * ended with no record, a change of git's, and each later write of an item.
 */
export async function lastTexts(place: WrittenPlace): Promise<TextRecords> {
  const texts = await readTexts(place);
  const times = await itemTimes(place.scriv, place.fileSystem);
  const first = Math.min(...[...texts.values()].map(({ at }) => at));
  const pulled = await pulledItems(place, texts);
  const state = await projectState(place);
  const made = await stillMade(place);
  return {
    files: Object.fromEntries(
      [...texts].map(([file, { text, at, written, saving }]) => {
        const unsure = saving === undefined || saving === state ? pulled.get(file) : 'all';
        return [file, { text, at, ...(written && { written }), ...(unsure && { unsure }) }];
      }),
    ),
    written: Object.fromEntries([...times].filter(([, time]) => time > first)),
    ...(made.size > 0 ? { made: [...made.keys()] } : {}),
  };
}
