import { targetFileField, textBytes } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureGraph } from '../../test/graphs.ts';
import { fixtureModel } from '../../test/fixture-project.ts';
import { AFTER_INGEST, ROUND_TRIP } from '../graph/levels.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { compareWithFolder, compileRoundTrip, roundTripTime } from './round-trip.ts';
import type { UnseenChange } from './round-trip.ts';

/** The fixture's graph with these settings of Check the round trip. */
function graphWith(settings?: NodeSettings<typeof ROUND_TRIP>) {
  const graph = fixtureGraph();
  Object.assign(graph.nodes[AFTER_INGEST].nodes[ROUND_TRIP]!, { settings });
  return graph;
}

describe('roundTripTime', () => {
  it.each<[NodeSettings<typeof ROUND_TRIP> | undefined, ReturnType<typeof roundTripTime>]>([
    [undefined, 'after-save'],
    [{}, 'after-save'],
    [{ stopBeforeSave: true }, 'before-save'],
    [{ compileAgain: false }, undefined],
    [{ compileAgain: false, stopBeforeSave: true }, undefined],
  ])('with %j is %s', (settings, time) => {
    expect(roundTripTime(graphWith(settings))).toBe(time);
  });
});

/** Compares one compiled file with what the folder holds of it. */
async function compared(content: string | Uint8Array, held: string | undefined) {
  return await comparedIn([['a', content]], held === undefined ? {} : { a: textBytes(held) });
}

/** Compares compiled files with a folder. Each file of the folder came in, unless `cameIn` says so. */
async function comparedIn(
  compiled: [file: string, content: string | Uint8Array][],
  folder: Record<string, Uint8Array>,
  cameIn = Object.keys(folder),
) {
  return await compareWithFolder(
    compiled.map(([file, content]) => ({ file, content })),
    { cameIn, read: async (file) => folder[file] },
  );
}

describe('compareWithFolder', () => {
  it.each<[string, string, UnseenChange[]]>([
    ['other line endings', 'One.\r\nTwo.\r\n', ['lineEnds']],
    ['another line ending in one place', 'One.\r\nTwo.\n', ['lineEnds']],
    ['a byte order mark', '\uFEFFOne.\nTwo.\n', ['byteOrderMark']],
    ['blank lines and spaces at its end', 'One.\nTwo. \n\n  \n', ['end']],
    ['no line ending at its end', 'One.\nTwo.', ['end']],
    ['all of them', '\uFEFFOne.\r\nTwo.', ['lineEnds', 'byteOrderMark', 'end']],
  ])(
    'counts a file with %s as no difference, and names what a write changes',
    async (_, held, kinds) => {
      expect(await compared('One.\nTwo.\n', held)).toEqual({
        same: 0,
        unseen: [{ file: 'a', kinds }],
        differs: [],
      });
    },
  );

  it('counts a file as the same where each byte is', async () => {
    const same = { same: 1, unseen: [], differs: [] };
    expect(await compared('One.\nTwo.\n', 'One.\nTwo.\n')).toEqual(same);
  });

  it('gives the first line that differs, and both texts as it compares them', async () => {
    expect(await compared('One.\n2.\nThree.\n', 'One.\r\nTwo.\r\n')).toEqual({
      same: 0,
      unseen: [{ file: 'a', kinds: ['lineEnds'] }],
      differs: [
        {
          file: 'a',
          cameIn: 'One.\nTwo.',
          compiled: 'One.\n2.\nThree.',
          first: { line: 2, was: 'Two.', now: '2.' },
        },
      ],
    });
  });

  it('gives an image that is another one, with no text, and counts one that is the same', async () => {
    expect(await compared(textBytes('new'), 'old')).toEqual({
      same: 0,
      unseen: [],
      differs: [{ file: 'a' }],
    });
    expect(await compared(textBytes('old'), 'old')).toEqual({ same: 1, unseen: [], differs: [] });
  });

  it('names each file that came in and that the compile does not write, with that reason', async () => {
    const folder = { 'a.md': textBytes('One.'), 'sub/b.md': textBytes('Two.') };
    expect(await comparedIn([['./a.md', 'One.']], folder)).toEqual({
      same: 1,
      unseen: [],
      differs: [{ file: 'sub/b.md', why: 'The compile of the project does not write this file.' }],
    });
    expect(await comparedIn([], folder)).toMatchObject({ same: 0, differs: [{}, {}] });
  });

  it('leaves out a compiled file that did not come in and that the folder does not hold', async () => {
    expect(await compared('x', undefined)).toEqual({ same: 0, unseen: [], differs: [] });
  });

  it('names a file that came in and that the folder no longer holds', async () => {
    expect(await comparedIn([['a.md', 'One.']], {}, ['a.md'])).toEqual({
      same: 0,
      unseen: [],
      differs: [{ file: 'a.md', why: 'The folder no longer holds this file.' }],
    });
  });

  it('compares a file of the folder that did not come in, and none outside it', async () => {
    const folder = {
      'a.md': textBytes('Old.'),
      '../README.md': textBytes('Old.'),
      '/top.md': textBytes('Old.'),
    };
    const compiled = Object.keys(folder).map((file): [string, string] => [file, 'New.']);
    const { same, differs } = await comparedIn(compiled, folder, []);
    expect({ same, files: differs.map(({ file }) => file) }).toEqual({ same: 0, files: ['a.md'] });
  });

  it('counts a file that is not in UTF-8 as one that differs, with the reason', async () => {
    const damaged = 'Caf\uFFFD.\n';
    const latin = Uint8Array.from([0x43, 0x61, 0x66, 0xe9, 0x2e, 0x0a]);
    const wide = Uint8Array.from([0xff, 0xfe, 0x43, 0x00]);
    expect(
      await comparedIn(
        [
          ['a.md', damaged],
          ['b.md', 'C'],
        ],
        { 'a.md': latin, 'b.md': wide },
      ),
    ).toEqual({
      same: 0,
      unseen: [],
      differs: [
        {
          file: 'a.md',
          why: "The check can't compare this file, since it is not in UTF-8. Save it in UTF-8.",
        },
        {
          file: 'b.md',
          why: "The check can't compare this file, since it is in UTF-16, not in UTF-8. Save it in UTF-8.",
        },
      ],
    });
  });
});

describe('compileRoundTrip', () => {
  it('compiles the project to the files that its field names, in the folder', async () => {
    const model = await fixtureModel();
    const field = targetFileField(model.project)!;
    expect(await compileRoundTrip(model, '/docs', { field })).toEqual([
      { file: '/docs/intro.md', content: expect.stringContaining('Hello "world"') },
    ]);
  });
});
