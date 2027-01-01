import { describe, expect, it } from 'vite-plus/test';
import {
  COMPILE_GRAPH_FILE,
  featureFile,
  featureText,
  isGrimSpecFolder,
  isKeptInGrimSpec,
  proposalFile,
  scriptFile,
  scriptIdOf,
  projectsInGrimSpec,
} from './grimspec-format.ts';

describe('the .grimspec format', () => {
  it('knows a .grimspec by its extension, in any case', () => {
    expect(isGrimSpecFolder('/work/Book.grimspec')).toBe(true);
    expect(isGrimSpecFolder('Book.GrimSpec')).toBe(true);
    expect(isGrimSpecFolder('Book.scriv')).toBe(false);
    expect(isGrimSpecFolder('grimspec')).toBe(false);
  });

  it("names each feature's file and each proposal", () => {
    expect(featureFile('spelling')).toBe('grimspec.spelling.json');
    expect(COMPILE_GRAPH_FILE).toBe('grimspec.compile-graph.json');
    expect(proposalFile('fix')).toBe('proposals/fix.patch');
  });

  it("keeps its features' files at its top, its proposals and its formats' scripts, and nothing else", () => {
    expect(isKeptInGrimSpec(featureFile('stitch'))).toBe(true);
    expect(isKeptInGrimSpec(proposalFile('fix'))).toBe(true);
    expect(scriptFile('4EF6')).toBe('scripts/4EF6');
    expect(scriptIdOf(scriptFile('4EF6'))).toBe('4EF6');
    expect(isKeptInGrimSpec(scriptFile('4EF6'))).toBe(true);
    for (const other of [
      'notes.json',
      'grimspec.Spelling.json',
      'proposals',
      'proposals/',
      'proposals/inner/fix.patch',
      'proposals/..',
      'scripts',
      'scripts/',
      'scripts/.',
      'scripts/..',
      'scripts/inner/4EF6',
      'other/fix.patch',
      `inner/${featureFile('spelling')}`,
    ]) {
      expect(isKeptInGrimSpec(other)).toBe(false);
    }
  });

  it('finds the .scriv folders among the folders at its top, in order', () => {
    expect(projectsInGrimSpec(['.git', 'Book.scriv', 'proposals'])).toEqual(['Book.scriv']);
    expect(projectsInGrimSpec(['B.scriv', '.git', 'A.scriv'])).toEqual(['A.scriv', 'B.scriv']);
  });

  it('leaves keys that are in order as they are', () => {
    expect(featureText({ a: 1, b: 2, c: 3 })).toBe('{\n  "a": 1,\n  "b": 2,\n  "c": 3\n}\n');
  });

  it("writes a feature's file with its keys in order at every depth, one entry to a line", () => {
    expect(featureText({ b: [{ z: 1, a: null }], a: { d: 'x', c: true } })).toBe(
      '{\n  "a": {\n    "c": true,\n    "d": "x"\n  },\n  "b": [\n    {\n      "a": null,\n      "z": 1\n    }\n  ]\n}\n',
    );
  });
});
