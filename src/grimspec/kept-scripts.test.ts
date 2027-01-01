import { memoryFiles } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { takeInScripts } from './kept-scripts.ts';

const bytes = (text: string) => new TextEncoder().encode(text);

/** The scripts that a project's files in memory hold, once they take in those of `/Book.grimspec`. */
async function takenFrom(kept: [string, Uint8Array][]) {
  const held = memoryFiles([]);
  await takeInScripts(held, '/Book.grimspec', memoryFiles(kept).promises);
  return [...held.all()];
}

describe('takeInScripts', () => {
  it('takes in each script, and no file of a folder among them', async () => {
    const script = bytes('#!/bin/sh\r\n');
    expect(
      await takenFrom([
        ['/Book.grimspec/scripts/4EF6', script],
        ['/Book.grimspec/scripts/in/other', bytes('not kept')],
      ]),
    ).toEqual([['/Book.grimspec/scripts/4EF6', script]]);
  });

  it('takes in none where the .grimspec has no folder of scripts', async () => {
    expect(await takenFrom([['/Book.grimspec/notes.txt', bytes('notes')]])).toEqual([]);
    expect(await takenFrom([['/Book.grimspec/scripts', bytes('a file')]])).toEqual([]);
  });
});
