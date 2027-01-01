import { memoryFiles, openInMemory, openProject } from 'scriv-tools';
import { describe, expect, it, vi } from 'vite-plus/test';
import { takeInScripts } from '../grimspec/kept-scripts.ts';
import { changesIn, makeRunFolder, removeEndedRuns, RUN_MARK, runPlace } from './run-folder.ts';

const bytes = (text: string) => new TextEncoder().encode(text);

/** The least that a `.scrivx` holds. */
const SCRIVX =
  '<?xml version="1.0" encoding="UTF-8"?><ScrivenerProject Version="2.0" Identifier="P"><Binder>' +
  '<BinderItem UUID="D" Type="DraftFolder"><Title>Draft</Title></BinderItem></Binder></ScrivenerProject>';

describe('changesIn', () => {
  it('gives each file that tools wrote or removed in a copy of a project, and no other', async () => {
    const files = memoryFiles([
      ['/repo/Book.scriv/Book.scrivx', bytes('binder')],
      ['/repo/Book.scriv/Files/a.rtf', bytes('one')],
      ['/repo/Book.scriv/Files/gone.rtf', bytes('gone')],
    ]);
    const copy = memoryFiles([
      ['/run/Book.scriv/Book.scrivx', bytes('binder')],
      ['/run/Book.scriv/Files/a.rtf', bytes('two')],
      ['/run/Book.scriv/Files/new.rtf', bytes('new')],
    ]);
    const changes = await changesIn(
      { dir: '/repo/Book.scriv', files },
      '/run/Book.scriv',
      copy.promises,
    );
    expect(changes.written.toSorted(([one], [other]) => one.localeCompare(other))).toEqual([
      ['Files/a.rtf', bytes('two')],
      ['Files/new.rtf', bytes('new')],
    ]);
    expect(changes.removed).toEqual(['Files/gone.rtf']);
  });
});

describe('makeRunFolder', () => {
  it("copies the formats' scripts byte for byte, and no other file of the .grimspec", async () => {
    const script = bytes('#!/bin/sh\r\necho é\r');
    const files = memoryFiles([
      ['/repo/Book.scriv/Book.scrivx', bytes(SCRIVX)],
      ['/repo/Book.grimspec/scripts/4EF6', script],
      ['/repo/Book.grimspec/scripts/in/other', bytes('not kept')],
      ['/repo/Book.grimspec/notes.txt', bytes('not kept')],
    ]);
    const project = await openProject('/repo/Book.scriv', files.promises);
    await takeInScripts(project.files, '/repo/Book.grimspec', files.promises);
    const place = runPlace('/repo/Book.grimspec', project);
    const run = await makeRunFolder(
      place,
      { ...project, grimspec: '/repo/Book.grimspec' },
      files.promises,
      () => {},
    );
    expect(place.grimspec).toBe(`${place.own}/grimspec`);
    const copied = [...files.all()].filter(([file]) => file.startsWith(place.grimspec));
    expect(copied).toEqual([[`${place.grimspec}/scripts/4EF6`, script]]);
    await run.remove();
    expect(files.all().get('/repo/Book.grimspec/scripts/4EF6')).toEqual(script);
  });

  it('writes the .gitignore whole, and puts it back whole, never in its place', async () => {
    const ignores = '/repo/Book.grimspec/.gitignore';
    const files = memoryFiles([
      ['/repo/Book.scriv/Book.scrivx', bytes(SCRIVX)],
      [ignores, bytes('/mine\n')],
    ]);
    const inPlace: string[] = [];
    const calls: typeof files.promises = Object.create(files.promises);
    calls.writeFile = async (...given) => {
      inPlace.push(given[0]);
      await files.promises.writeFile(...given);
    };
    const held = { dir: '/repo/Book.scriv', files, grimspec: '/repo/Book.grimspec' };
    const run = await makeRunFolder(runPlace(held.grimspec, held), held, calls, () => {});
    expect(new TextDecoder().decode(files.all().get(ignores))).toMatch(/^\/mine\n[^]+uncompile/);
    await run.remove();
    expect(files.all().get(ignores)).toEqual(bytes('/mine\n'));
    expect(inPlace).not.toContain(ignores);
  });

  it('makes an empty folder for a project with none of its files in memory', async () => {
    const files = memoryFiles([['/repo/Book.scriv/Book.scrivx', bytes(SCRIVX)]]);
    const none = memoryFiles([]);
    const held = { dir: '/repo/Book.scriv', files: none, grimspec: '/repo/Book.grimspec' };
    await files.promises.mkdir(held.grimspec);
    const place = runPlace(held.grimspec, held);
    const run = await makeRunFolder(place, held, files.promises, () => {});
    expect(await files.promises.readdir(place.project)).toEqual([]);
    await run.remove();
  });
});

/** The mark of a run, by the process that made it. */
const mark = (pid: number) => bytes(JSON.stringify({ app: 'GrimSpec', pid, host: 'made-up' }));
const unasked = () => expect.unreachable('No run is there.');

describe('removeEndedRuns', () => {
  const GRIMSPEC = '/repo/Book.grimspec';
  const RUNS = `${GRIMSPEC}/uncompile`;

  it('removes the folder of each marked run that ended, and no other', async () => {
    const files = memoryFiles([
      [`${RUNS}/ended/${RUN_MARK}`, mark(1)],
      [`${RUNS}/ended/project/Book.scriv/Files/a.rtf`, bytes('copy')],
      [`${RUNS}/alive/${RUN_MARK}`, mark(2)],
      [`${RUNS}/command-line/project/a.rtf`, bytes('no mark')],
      [`${RUNS}/other/${RUN_MARK}`, bytes('{"app":"GrimSpec"}')],
      [`${RUNS}/beside.txt`, bytes('a file')],
    ]);
    const seen: string[] = [];
    await removeEndedRuns(GRIMSPEC, files.promises, ({ pid }, own) => {
      seen.push(own);
      return pid === 1;
    });
    expect(seen.toSorted((a, b) => a.localeCompare(b))).toEqual([`${RUNS}/alive`, `${RUNS}/ended`]);
    expect([...files.all().keys()].toSorted()).toEqual([
      `${RUNS}/alive/${RUN_MARK}`,
      `${RUNS}/beside.txt`,
      `${RUNS}/command-line/project/a.rtf`,
      `${RUNS}/other/${RUN_MARK}`,
    ]);
  });

  it('removes at the next open a folder whose removal a quit broke off', async () => {
    const files = memoryFiles([
      [`${RUNS}/ended/${RUN_MARK}`, mark(1)],
      [`${RUNS}/ended/output/a.md`, bytes('page')],
      [`${RUNS}/ended/project/Book.scriv/Files/a.rtf`, bytes('copy')],
    ]);
    const { promises } = files;
    const rm = promises.rm.bind(promises);
    // The disk can take the mark of a folder before the rest of it.
    vi.spyOn(promises, 'rm').mockImplementationOnce(async (at) => {
      await rm(`${at}/${RUN_MARK}`, { force: true });
      throw new Error('GrimSpec quit.');
    });
    await expect(removeEndedRuns(GRIMSPEC, promises, () => true)).rejects.toThrow('GrimSpec quit.');
    expect(files.all().has(`${RUNS}/ended/project/Book.scriv/Files/a.rtf`)).toBe(true);
    await removeEndedRuns(GRIMSPEC, promises, () => true);
    expect([...files.all().keys()]).toEqual([]);
  });

  it('goes on where another open removed the folder first, and says why it could not look', async () => {
    const files = memoryFiles([[`${RUNS}/ended/${RUN_MARK}`, mark(1)]]);
    const { promises } = files;
    const refused = removeEndedRuns(GRIMSPEC, promises, () => {
      vi.spyOn(promises, 'readdir').mockRejectedValueOnce(new Error('A made-up refusal.'));
      return true;
    });
    await expect(refused).rejects.toThrow('A made-up refusal.');
    await removeEndedRuns(GRIMSPEC, promises, async (_, own) => {
      await promises.rm(own, { recursive: true });
      return true;
    });
    expect([...files.all().keys()]).toEqual([]);
  });

  it('finds the mark that a run made, and does nothing in a .grimspec with no runs', async () => {
    const files = memoryFiles([[`${GRIMSPEC}/Book.scriv/Book.scrivx`, bytes(SCRIVX)]]);
    await removeEndedRuns(GRIMSPEC, files.promises, unasked);
    const project = {
      ...(await openInMemory(`${GRIMSPEC}/Book.scriv`, files)),
      grimspec: GRIMSPEC,
    };
    const place = runPlace(GRIMSPEC, project);
    const given = { app: 'GrimSpec', pid: 7, host: 'made-up' };
    await makeRunFolder(place, project, files.promises, () => {}, given);
    await removeEndedRuns(GRIMSPEC, files.promises, (found) => {
      expect(found).toEqual(given);
      return true;
    });
    expect([...files.all().keys()].some((file) => file.startsWith(RUNS))).toBe(false);
  });
});
