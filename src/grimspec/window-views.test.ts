import * as path from 'node:path';
import { memoryFiles, textBytes } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { readView, readViews, viewEntry, viewFile, writeView } from './window-views.ts';

/** The folder that keeps the views: the `.scriv`'s own folder in a `.grimspec` beside it. */
const KEEPER = '/work/Guide.grimspec/views/Guide';

/** Files in memory with these views kept, each by its text. */
const keeping = (views: Record<string, string>) =>
  memoryFiles(
    Object.entries(views).map(([view, text]) => [
      `${KEEPER}/grimspec.${view}.json`,
      textBytes(text),
    ]),
  ).promises;

describe('how a window shows its project, which a folder keeps on one computer', () => {
  it('reads one part from its file', async () => {
    const files = keeping({ layout: '{"side":"left"}' });
    expect(await readView(files, KEEPER, 'layout')).toEqual({ side: 'left' });
  });

  it('is nothing where the file is not there, or is no JSON', async () => {
    const files = keeping({ tabs: '{no' });
    expect(await readView(files, KEEPER, 'tabs')).toBeUndefined();
    expect(await readView(files, KEEPER, 'window')).toBeUndefined();
  });

  it('reads each part it keeps, by name', async () => {
    const files = keeping({ diff: '{"commits":true}', minimap: 'no', window: '[1,2]' });
    expect(await readViews(files, KEEPER)).toEqual([
      ['window', [1, 2]],
      ['diff', { commits: true }],
    ]);
  });

  it('writes one part to its file, and no .gitignore', async () => {
    const written: [string, string][] = [];
    const at = {
      paths: path.posix,
      async write(file: string, text: string) {
        written.push([file, text]);
      },
    };
    await writeView(at, KEEPER, 'layout', { side: 'left', open: true });
    expect(written).toEqual([
      [viewFile(KEEPER, 'layout', path.posix), '{\n  "open": true,\n  "side": "left"\n}\n'],
    ]);
  });

  it('gives one part as its file, by the name at the top of a .grimspec', () => {
    expect(viewEntry('layout', { side: 'left' })).toEqual([
      'grimspec.layout.json',
      textBytes('{\n  "side": "left"\n}\n'),
    ]);
  });
});
