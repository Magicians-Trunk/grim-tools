import { createProject, memoryFiles, openInMemory, readModel, textBytes } from 'scriv-tools';
import type { FileReads } from 'scriv-tools';
import { expect, it } from 'vite-plus/test';
import { GRIMSPEC_STYLE, inKeptMarkdownStyle, keptFile } from './feature-files.ts';

/** The project's folder in the window. */
const DIR = '/Alone.scriv';

it('leaves the style of a `.scriv` with no `.grimspec` to Scrivener, until it keeps one', async () => {
  const files = memoryFiles();
  const { dir } = await createProject('/', 'Alone', 'Mac', files);
  const model = await readModel(await openInMemory(dir, files));
  const styleOf = async (reads: FileReads, isAlone?: boolean) =>
    (await inKeptMarkdownStyle(model, reads, DIR, isAlone)).format.markdown;
  const none = memoryFiles().promises;
  expect(await styleOf(none, true)).toBeUndefined();
  expect(await styleOf(none)).toEqual(GRIMSPEC_STYLE);
  const kept = textBytes('{"markdown":{"listMark":"-"}}');
  const dashed = memoryFiles([[keptFile(DIR, 'compile'), kept]]).promises;
  expect(await styleOf(dashed)).toEqual({ ...GRIMSPEC_STYLE, listMark: '-' });
  // Only a `.grimspec` sets a table apart from the next section.
  const own = { ...GRIMSPEC_STYLE, listMark: '-', tablesApart: false };
  expect(await styleOf(dashed, true)).toEqual(own);
});
