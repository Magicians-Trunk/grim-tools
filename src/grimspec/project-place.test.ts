import * as fs from 'node:fs';
import * as path from 'node:path';
import { disk } from '@magicians/filesystem/disk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { newFolder, writeFiles, writeProject } from '../../test/disk-project.ts';
import { GrimSpecContentsError, NotTrackedError } from './grimspec-format.ts';
import { projectPlace, projectsOf } from './project-place.ts';
import { placeOf, SCRIV_LIST, trackedIn } from './scriv-list.ts';
import { NotAListError } from './track-scriv.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** Writes the list of a `.grimspec`, with these entries. */
function writeList(grimspec: string, scriv: unknown): void {
  writeFiles([[path.join(grimspec, SCRIV_LIST), JSON.stringify({ scriv })]]);
}

/** A `.scriv`, and a `.grimspec` beside it that tracks it. */
function beside() {
  const top = newFolder();
  const scriv = writeProject(path.join(top, 'Guide.scriv'));
  const grimspec = path.join(top, 'Guide.grimspec');
  writeList(grimspec, [{ relative: '../Guide.scriv' }]);
  return { top, scriv, grimspec };
}

describe('projectPlace', () => {
  it('finds the .scriv at the top of a .grimspec, and the .grimspec around a .scriv or .scrivx', async () => {
    const grimspec = path.join(newFolder(), 'Book.grimspec');
    const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
    // A file with the name of a .scriv is no project.
    writeFiles([[path.join(grimspec, 'Notes.scriv'), '']]);
    for (const input of [grimspec, scriv, path.join(scriv, 'Fixture.scrivx')]) {
      expect(await projectPlace(input, disk)).toEqual({ scriv, grimspec });
    }
  });

  it('finds the .scriv that a .grimspec beside it tracks', async () => {
    const { scriv, grimspec } = beside();
    expect(await projectPlace(grimspec, disk)).toEqual({ scriv, grimspec });
  });

  it('gives a .scriv in no .grimspec none, unless the call names the one beside it', async () => {
    const { scriv, grimspec } = beside();
    expect(await projectPlace(scriv, disk)).toEqual({ scriv, grimspec: undefined });
    expect(await projectPlace(scriv, disk, grimspec)).toEqual({ scriv, grimspec });
  });

  it('takes a .scriv that a link leads to as the one that the .grimspec tracks', async () => {
    const { top, scriv, grimspec } = beside();
    const link = path.join(top, 'Link.scriv');
    fs.symlinkSync(scriv, link);
    expect(await projectPlace(link, disk, grimspec)).toEqual({ scriv: link, grimspec });
  });

  it('finds a tracked .scriv where another one on the list is gone', async () => {
    const { scriv, grimspec } = beside();
    writeList(grimspec, [{ relative: '../Gone.scriv' }, { relative: '../Guide.scriv' }]);
    expect(await projectPlace(scriv, disk, grimspec)).toEqual({ scriv, grimspec });
  });

  it('finds the .grimspec around the real .scriv, where a link leads to it or to the .grimspec', async () => {
    const top = newFolder();
    const grimspec = path.join(top, 'Book.grimspec');
    const scriv = writeProject(path.join(grimspec, 'Book.scriv'));
    const linked = path.join(top, 'Link.scriv');
    fs.symlinkSync(scriv, linked);
    const around = path.join(top, 'Link');
    fs.symlinkSync(grimspec, around);
    const inside = path.join(around, 'Book.scriv');
    for (const [input, found] of [
      [linked, linked],
      [path.join(linked, 'Fixture.scrivx'), linked],
      [inside, inside],
    ] as const) {
      expect(await projectPlace(input, disk)).toEqual({ scriv: found, grimspec });
    }
  });

  it('refuses a folder beside the .scriv that does not track it, or is not there', async () => {
    const { top, scriv, grimspec } = beside();
    const other = writeProject(path.join(top, 'Other.scriv'));
    await expect(projectPlace(other, disk, grimspec)).rejects.toThrow(
      new NotTrackedError(grimspec, other),
    );
    const gone = path.join(top, 'Gone.grimspec');
    await expect(projectPlace(scriv, disk, gone)).rejects.toThrow(new NotTrackedError(gone, scriv));
  });

  it('leaves a path where nothing is for the open to refuse', async () => {
    const { top, grimspec } = beside();
    for (const name of ['Gone.scriv', 'Gone.grimspec']) {
      const gone = path.join(top, name);
      const place = { scriv: gone, grimspec: undefined };
      expect(await projectPlace(gone, disk)).toEqual(place);
      expect(await projectPlace(gone, disk, grimspec)).toEqual(place);
    }
  });

  it('stops on a .grimspec with no .scriv, or with more than one, and names each', async () => {
    const top = newFolder();
    const empty = path.join(top, 'Empty.grimspec');
    writeProject(path.join(empty, 'inner', 'Book.scriv'));
    await expect(projectPlace(empty, disk)).rejects.toThrow(
      `${empty} holds no Scrivener project, and its list tracks none.`,
    );
    const two = path.join(top, 'Two.grimspec');
    const [b, a] = ['B.scriv', 'A.scriv'].map((name) => writeProject(path.join(two, name)));
    const stopped = projectPlace(two, disk);
    await expect(stopped).rejects.toThrow(GrimSpecContentsError);
    await expect(stopped).rejects.toMatchObject({
      message: `${two} has more than one Scrivener project: ${a}, ${b}.`,
      grimspec: two,
      projects: [a, b],
    });
  });
});

describe('projectsOf', () => {
  it('gives each .scriv once: those that the .grimspec holds, then those that it tracks', async () => {
    const { top, scriv, grimspec } = beside();
    const held = writeProject(path.join(grimspec, 'Held.scriv'));
    writeList(grimspec, [
      { relative: '../Guide.scriv' },
      { relative: 'Held.scriv' },
      { relative: '../Gone.scriv' },
    ]);
    expect(await projectsOf(grimspec, disk)).toEqual([held, scriv, path.join(top, 'Gone.scriv')]);
  });

  it('stops on a list that is no list, and names its .grimspec', async () => {
    const { grimspec } = beside();
    const list = path.join(grimspec, SCRIV_LIST);
    writeFiles([[list, '{']]);
    await expect(projectsOf(grimspec, disk)).rejects.toThrow(new NotAListError(grimspec));
  });
});

describe('the list of a .grimspec', () => {
  it('counts an entry that is no path for none, and a list of another shape as empty', () => {
    const entries = [{ relative: '../a.scriv', absolute: '/a.scriv' }, { relative: '../b.scriv' }];
    const wrong = [null, 'a', { absolute: '/c.scriv' }, { relative: '../d.scriv', absolute: 1 }];
    expect(trackedIn(JSON.stringify({ scriv: [...wrong, ...entries] }))).toEqual(entries);
    expect(trackedIn('{}')).toEqual([]);
    expect(trackedIn('null')).toEqual([]);
  });

  it('finds a .scriv by its full path where nothing is at its path from the .grimspec', async () => {
    const { scriv, grimspec } = beside();
    const places = { files: disk, paths: path };
    const moved = { relative: '../moved/Guide.scriv', absolute: scriv };
    expect(await placeOf(places, grimspec, moved)).toBe(scriv);
    const near = { relative: '../Guide.scriv', absolute: '/elsewhere/Guide.scriv' };
    expect(await placeOf(places, grimspec, near)).toBe(scriv);
  });
});
