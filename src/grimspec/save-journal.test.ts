import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { asideFile, journalFile, journalText, readJournal } from './save-journal.ts';

const PROJECT = '/work/Book.grimspec/Book.scriv';

/** A save with each way that a record knows a file by, and bytes that are no text. */
const SAVE = {
  before: [
    ['a.rtf', 'f'.repeat(64)],
    ['b.rtf', { size: 3, mtimeMs: 5.5, lookedAt: 7 }],
    ['c.rtf', undefined],
  ] as [string, string | { size: number; mtimeMs: number; lookedAt: number } | undefined][],
  written: [['a.rtf', new Uint8Array([0, 0x80, 0xff])]] as [string, Uint8Array][],
  removed: ['b.rtf'],
};

/** A record's text, with some of what it holds in place of what it should. */
const recordWith = (changed: object) =>
  JSON.stringify({ project: PROJECT, before: [], written: [], removed: [], ...changed });

describe('the record of a save under way', () => {
  it('is at the top of the .grimspec, and one set aside is beside it', () => {
    expect(journalFile('/work/Book.grimspec', path.posix)).toBe(
      '/work/Book.grimspec/grimspec.save-journal.json',
    );
    expect(asideFile('/work/Book.grimspec', 12, path.posix)).toBe(
      '/work/Book.grimspec/grimspec.save-journal.unreadable-12.json',
    );
  });

  it('gives back the project and the save that it was written from', () => {
    expect(readJournal(journalText(PROJECT, SAVE))).toEqual({ project: PROJECT, save: SAVE });
  });

  it('keeps the bytes of each file in Base64, and none for a file that was not there', () => {
    expect(JSON.parse(journalText(PROJECT, SAVE))).toMatchObject({
      before: [SAVE.before[0], SAVE.before[1], ['c.rtf', null]],
      written: [['a.rtf', 'AID/']],
    });
  });

  it.each([
    ['no JSON', '{no'],
    ['no record', '7'],
    ['no project', recordWith({ project: 7 })],
    ['no list of files', recordWith({ before: 'a.rtf' })],
    ['a file known by something else', recordWith({ before: [['a.rtf', { size: 1 }]] })],
    ['a file with nothing beside it', recordWith({ written: [['a.rtf']] })],
    ['a file with no name', recordWith({ written: [[7, 'AID/']] })],
    ['bytes in no Base64', recordWith({ written: [['a.rtf', '*']] })],
    ['a removed file with no name', recordWith({ removed: [7] })],
    ['no list of removed files', recordWith({ removed: 'a.rtf' })],
  ])('is nothing where the text holds %s', (_, text) => {
    expect(readJournal(text)).toBeUndefined();
  });
});
