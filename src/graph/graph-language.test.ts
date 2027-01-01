import { describe, expect, it } from 'vite-plus/test';
import { compileModel } from 'scriv-tools';
import { modelWithPage } from '../../test/fixture-project.ts';
import { fixtureGraph, nodeOf } from '../../test/graphs.ts';
import { compiledBy, compileLanguageIn } from '../compile/graph-order.ts';
import { withLanguage } from './change-graph.ts';
import { collapseNodes } from './collapse-graph.ts';
import { readGraph, writeGraph } from './graph-json.ts';

/** The fixture's graph, whose dates and number words are in French. */
const french = () => withLanguage(fixtureGraph(), 'fr-FR');

describe('the language that a graph keeps', () => {
  it('stays in its file, and in a group that holds the Placeholders box', () => {
    const grouped = collapseNodes(french(), ['placeholders'], 'Mine').graph;
    expect(compileLanguageIn(readGraph(writeGraph(french())))).toBe('fr-FR');
    expect(compileLanguageIn(readGraph(writeGraph(grouped)))).toBe('fr-FR');
    expect(compileLanguageIn(withLanguage(grouped, 'de-DE'))).toBe('de-DE');
  });

  it('is none at first, and once a person takes it out, which leaves the file as it was', () => {
    const cleared = withLanguage(french());
    expect(compileLanguageIn(fixtureGraph())).toBeUndefined();
    expect(compileLanguageIn(cleared)).toBeUndefined();
    expect(writeGraph(cleared)).toBe(writeGraph(fixtureGraph()));
  });

  it('is a language, so a graph with another word in its place is refused', () => {
    const graph = french();
    nodeOf(graph, 'placeholders').settings = { language: 'not a language' };
    expect(() => readGraph(writeGraph(graph))).toThrow('fr or fr-FR');
  });

  it('reads on a computer that has no dates in it, and is only refused where it is no language tag', () => {
    const [isHere] = Intl.DateTimeFormat.supportedLocalesOf('tlh');
    expect(isHere).toBeUndefined();
    const klingon = withLanguage(fixtureGraph(), 'tlh');
    expect(compileLanguageIn(readGraph(writeGraph(klingon)))).toBe('tlh');
  });

  it('is the one of the compile, over the one of the model, and an option wins over it', async () => {
    const model = { ...(await modelWithPage('one <$w>')), language: 'de-DE' };
    expect(await compileModel(compiledBy(model, fixtureGraph()))).toContain('one eins');
    const ordered = compiledBy(model, french());
    expect(await compileModel(ordered)).toContain('one un');
    expect(await compileModel(ordered, { language: 'en-US' })).toContain('one one');
  });
});
