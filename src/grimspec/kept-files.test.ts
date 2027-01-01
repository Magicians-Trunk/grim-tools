import { describe, expect, it } from 'vite-plus/test';
import {
  aboveOf,
  besideProject,
  ignoringToo,
  insideProject,
  inWindow,
  isKeptBeside,
  isOneComputers,
  isWindowView,
  JOURNAL_FILE,
  journalAside,
  ownFilesIgnored,
  ownFolderIn,
  pathInGrimspec,
  POST_OUTPUT_FOLDER,
  PREVIEW_FOLDER,
  PROPOSALS,
  SCRIPTS,
  UNCOMPILE_FOLDER,
  uncompileIgnored,
  WINDOW_VIEWS,
  WRITTEN_FILES,
} from './kept-files.ts';

describe('the files a .grimspec keeps beside its project', () => {
  it('are a feature file at its top, a proposal, or a script, by their paths from the project', () => {
    expect(besideProject('grimspec.styles.json')).toBe('../grimspec.styles.json');
    expect(PROPOSALS).toBe('../proposals');
    expect(SCRIPTS).toBe('../scripts');
    const kept = [
      '../grimspec.spelling.json',
      '../grimspec.compile-graph.json',
      '../grimspec.compile.json',
      '../proposals/fix.patch',
      '../proposals/fix.marks.json',
      '../scripts/4EF6',
    ];
    expect(kept.filter(isKeptBeside)).toEqual(kept);
  });

  it('are no other file of the .grimspec, its .scriv or its repository', () => {
    const others = [
      'grimspec.spelling.json',
      'Files/Data/A/content.rtf',
      '../notes.txt',
      '../grimspec.json',
      '../grimspec.Spelling.json',
      '../grimspec.spelling.json.grimspec-saving.tmp',
      '../proposals',
      '../proposals/',
      '../proposals/old/fix.patch',
      '../scripts/old/4EF6',
      '../p.scriv/p.scrivx',
      '../.git/HEAD',
      '../../grimspec.spelling.json',
      '..',
      ...WINDOW_VIEWS.map((view) => `../grimspec.${view}.json`),
      '../grimspec.save-journal.json',
      '../preview/p.md',
    ];
    expect(others.filter(isKeptBeside)).toEqual([]);
  });

  it('go by their paths inside the .grimspec', () => {
    expect(pathInGrimspec('../proposals/fix.patch')).toBe('proposals/fix.patch');
    expect(pathInGrimspec('../grimspec.stitch.json')).toBe('grimspec.stitch.json');
  });
});

describe("the copies of an uncompile, which a .grimspec holds while the graph's tools run", () => {
  it("are in a folder at its top, which the .grimspec's .gitignore ignores, under the person's own lines", () => {
    expect(UNCOMPILE_FOLDER).toBe('uncompile');
    const ignoring = '# The copies that an uncompile runs the tools on\n/uncompile/\n';
    expect(uncompileIgnored('')).toBe(ignoring);
    expect(uncompileIgnored('/build')).toBe(`/build\n${ignoring}`);
    expect(uncompileIgnored(`/build\n${ignoring}`)).toBeUndefined();
  });
});

describe('the own folder of each .scriv that a .grimspec beside them tracks', () => {
  it('goes under views/, by its path from the .grimspec without the parts that go up or its ending', () => {
    expect(ownFolderIn('../Guide.scriv')).toBe('views/Guide');
    expect(ownFolderIn('../../packages/a/Guide.SCRIV')).toBe('views/packages/a/Guide');
    expect(ownFolderIn('docs/Notes.scriv')).toBe('views/docs/Notes');
  });
});

describe("the files of a .grimspec that are one computer's", () => {
  const OWN = [
    ...WINDOW_VIEWS.map((view) => `grimspec.${view}.json`),
    'views/Guide/grimspec.tabs.json',
    JOURNAL_FILE,
    journalAside(12),
    `${POST_OUTPUT_FOLDER}/lint.txt`,
    `${PREVIEW_FOLDER}/README.md`,
    `${UNCOMPILE_FOLDER}/run/a.md`,
    WRITTEN_FILES,
  ];

  it('are those, and no file of the project', () => {
    expect(OWN.filter((file) => !isOneComputers(file))).toEqual([]);
    const shared = [
      'grimspec.words.json',
      'proposals/fix.patch',
      'grimspec.scriv.json',
      'a/preview/b',
    ];
    expect(shared.filter(isOneComputers)).toEqual([]);
  });

  it('have a view for each part of the window, and no other', () => {
    expect(WINDOW_VIEWS.every(isWindowView)).toBe(true);
    expect(isWindowView('spelling')).toBe(false);
  });

  it("are each on the .gitignore's list, under the person's own lines", () => {
    const list = ownFilesIgnored('')!;
    const lines = list.split('\n');
    for (const file of OWN) {
      const listed = lines.some(
        (line) =>
          line === `/${file}` ||
          (line.endsWith('/') && `/${file}`.startsWith(line)) ||
          (line.endsWith('.*') && `/${file}`.startsWith(line.slice(0, -1))),
      );
      expect([file, listed]).toEqual([file, true]);
    }
    expect(ownFilesIgnored('/build')).toBe(`/build\n${list}`);
    expect(ownFilesIgnored(list)).toBeUndefined();
  });

  it('go on the list where an older one lacks them, and two lists join', () => {
    const list = ownFilesIgnored('')!;
    const [first, ...others] = list.trimEnd().split('\n');
    expect(ownFilesIgnored(`${first}\n`)).toBe(`${[first, ...others].join('\n')}\n`);
    expect(ignoringToo('/a', '/b\n\n/a\n')).toBe('/a\n/b\n');
    expect(ignoringToo('/a\n/b\n', '/b\n')).toBeUndefined();
  });
});

describe('where the window holds the files of a project and its .grimspec', () => {
  it('is the folder above a path, or none at the top', () => {
    expect(aboveOf('/Guide.grimspec/Guide.scriv')).toBe('/Guide.grimspec');
    expect(aboveOf('/Guide.scriv')).toBe('');
  });

  it('holds a file of the project under its folder, and one the .grimspec keeps beside it', () => {
    const dir = '/Guide.grimspec/Guide.scriv';
    expect(inWindow(dir, 'Files/a.rtf')).toBe('/Guide.grimspec/Guide.scriv/Files/a.rtf');
    expect(inWindow(dir, '../proposals/fix.patch')).toBe('/Guide.grimspec/proposals/fix.patch');
  });

  it('gives back the path inside the project of each', () => {
    const dir = '/Guide.grimspec/Guide.scriv';
    expect(insideProject(dir, '/Guide.grimspec/Guide.scriv/Files/a.rtf')).toBe('Files/a.rtf');
    expect(insideProject(dir, '/Guide.grimspec/proposals/fix.patch')).toBe(
      '../proposals/fix.patch',
    );
  });
});
