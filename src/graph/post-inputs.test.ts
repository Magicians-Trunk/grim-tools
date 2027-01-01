import { describe, expect, it } from 'vite-plus/test';
import { artifactFile, outputSetByHand, postInputFiles } from './post-inputs.ts';
import type { PostSources } from './post-inputs.ts';
import { stepOutput } from 'scriv-tools';

const SOURCES: PostSources = {
  savedAs: '/out/Novel (2).md',
  outputFolder: '/out',
  listed: ['Novel (2).md', 'Novel 2.md', 'notes/a.txt', 'notes/b.txt', 'site/index.html'],
  outputs: new Map([
    ['write', stepOutput({ written: ['/out/README.md', '/out/docs/install.md', '/out/map.png'] })],
    ['site', stepOutput({ written: ['/out/site/index.html'] })],
  ]),
  printed: new Map([['/bin/sources.sh', stepOutput({ written: ['/src/api.md'] })]]),
};

describe("a post node's input files", () => {
  it('are none for a node with no inputs', () => {
    expect(postInputFiles([], SOURCES)).toEqual([]);
  });

  it("are each source's files, in the order of the sources, each file once", () => {
    const files = postInputFiles(
      [
        { script: '/bin/sources.sh' },
        { node: 'site' },
        { node: 'write', pattern: '**/*.md' },
        { files: ['site/index.html'] },
      ],
      SOURCES,
    );
    expect(files).toEqual([
      '/src/api.md',
      '/out/site/index.html',
      '/out/README.md',
      '/out/docs/install.md',
    ]);
  });

  it('take a path set by hand as it is, and a pattern set by hand from the listed files', () => {
    const files = postInputFiles(
      [{ files: ['<$outputname>.md', 'notes/*.txt', 'new.md'] }],
      SOURCES,
    );
    expect(files).toEqual([
      '/out/Novel (2).md',
      '/out/notes/a.txt',
      '/out/notes/b.txt',
      '/out/new.md',
    ]);
  });

  it('take nothing from a node or a script that made no artifact', () => {
    expect(postInputFiles([{ node: 'lint' }, { script: '/bin/none.sh' }], SOURCES)).toEqual([]);
  });
});

describe("a post node's output artifact", () => {
  it('is in a file under the output folder, with <$outputname> filled in', () => {
    expect(artifactFile('<$outputname>.json', SOURCES)).toBe('/out/Novel (2).json');
    expect(artifactFile('/elsewhere/step.json', SOURCES)).toBe('/elsewhere/step.json');
  });

  it('names the files set by hand that the tool made, and keeps other placeholders', () => {
    expect(
      outputSetByHand(['<$outputname>.md', 'site/*.html', '<$title>.pdf'], SOURCES, SOURCES.listed),
    ).toEqual(
      stepOutput({ written: ['/out/Novel (2).md', '/out/site/index.html', '/out/<$title>.pdf'] }),
    );
  });
});
