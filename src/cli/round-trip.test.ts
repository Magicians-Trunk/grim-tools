import { describe, expect, it } from 'vite-plus/test';
import { notChecked, savedThough, shownDifference } from './round-trip.ts';

describe('shownDifference', () => {
  it('names the first line that differs, and a line that one text does not have', () => {
    expect(
      shownDifference({ file: '/docs/a.md', first: { line: 2, was: 'Two.', now: '2.' } }),
    ).toBe(
      '/docs/a.md differs from the compile of the project at line 2:\n  came in: "Two."\n  compile: "2."',
    );
    expect(shownDifference({ file: '/docs/a.md', first: { line: 3, now: 'Three.' } })).toContain(
      'at line 3:\n  came in: no such line\n  compile: "Three."',
    );
  });

  it('gives the reason of a file that the check could not compare', () => {
    expect(
      shownDifference({ file: '/docs/a.md', why: 'The folder no longer holds this file.' }),
    ).toBe('/docs/a.md: The folder no longer holds this file.');
  });

  it('names an image that differs', () => {
    expect(shownDifference({ file: '/docs/a.png' })).toBe(
      "/docs/a.png is not the compile's image.",
    );
  });
});

describe('what the command says of the round trip', () => {
  it('counts the files that differ', () => {
    expect(savedThough(['a.md differs', 'b.md differs'])).toBe(
      'a.md differs\nb.md differs\nThe ingest is saved, but 2 files differ from the compile of the project.\n',
    );
  });

  it('gives any other error its own words, and keeps it as the cause', () => {
    const failed = new Error('The format is not there.');
    const told = notChecked(true, failed);
    expect(told.message).toBe(
      'The ingest is saved, but Check the round trip could not run: The format is not there.',
    );
    expect(told.cause).toBe(failed);
  });
});
