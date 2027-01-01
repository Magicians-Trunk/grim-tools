import type { SourceSettings } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureGraph, levelOf } from '../../test/graphs.ts';
import { bypassNode } from './change-graph.ts';
import { checkGraph } from './check-graph.ts';
import { readGraph, writeGraph } from './graph-json.ts';
import { ingestSettingsIn, keptIngestSettings, withIngestSettings } from './ingest-settings.ts';
import { ruleNodeId } from './node-ids.ts';

/** Settings of the ingest with a rule of each kind and a value in each box. */
const SETTINGS: SourceSettings = {
  rules: {
    reference: { match: 'path', pattern: 'reference/*.md', sectionType: 'T-SECTION' },
    agent: { match: 'front-matter', field: 'model', sectionType: 'T-AGENT' },
    code: { match: 'shape', shape: ['code'], sectionType: 'T-CODE' },
    note: { match: 'prefix', text: '> **Note:** ', style: 'Note' },
  },
  folder: '../docs',
  ignore: ['_sidebar.md'],
  field: 'path',
  movedFiles: { likeness: 80 },
  mapping: { quote: 'Aside' },
  destination: 'PART',
  newFileAs: 'one-item',
  fittingStyle: false,
  originalStyle: true,
  newTitleCase: 'title-case',
  newHeadingPlace: 'beside',
};

/** The graph of the fixture, with the settings in its Ingest stage, read back from its file. */
const kept = (settings: SourceSettings) =>
  readGraph(writeGraph(withIngestSettings(fixtureGraph(), settings)));

describe('the settings of the ingest in the graph', () => {
  it('are none where the graph keeps none', () => {
    expect(ingestSettingsIn(fixtureGraph())).toBeUndefined();
    expect(keptIngestSettings(fixtureGraph())).toBeUndefined();
  });

  it('come back from the boxes as the ingest took them in, through the file', () => {
    const graph = kept(SETTINGS);
    expect(ingestSettingsIn(graph)).toEqual(SETTINGS);
    expect(checkGraph(graph)).toEqual([]);
  });

  it('put each part in its box, and each rule in a box of its kind', () => {
    const { nodes } = kept(SETTINGS).nodes.ingest;
    expect(nodes['markdown-folder'].settings).toEqual({
      folder: '../docs',
      ignore: ['_sidebar.md'],
    });
    expect(nodes['in-the-project'].settings).toEqual({
      field: 'path',
      movedFiles: { likeness: 80 },
    });
    expect(nodes['split-into-sections'].settings).toEqual({ newFileAs: 'one-item' });
    expect(nodes['give-each-a-style'].settings).toEqual({ mapping: { quote: 'Aside' } });
    expect(nodes['make-the-documents'].settings).toEqual({ destination: 'PART' });
    expect(nodes['find-where-each-change-came-from'].settings).toEqual({
      fittingStyle: false,
      originalStyle: true,
      newTitleCase: 'title-case',
      newHeadingPlace: 'beside',
    });
    const rules = Object.entries(nodes.rules.nodes).map(([id, { type }]) => [id, type]);
    expect(Object.fromEntries(rules)).toEqual({
      [ruleNodeId('reference')]: 'by-path',
      [ruleNodeId('agent')]: 'by-front-matter',
      [ruleNodeId('code')]: 'by-shape',
      [ruleNodeId('note')]: 'by-paragraph-start',
    });
  });

  it('keep no rules and nothing else as settings that the graph keeps', () => {
    const graph = kept({ rules: {} });
    expect(ingestSettingsIn(graph)).toEqual({ rules: {} });
    const { nodes } = levelOf(graph, 'ingest');
    for (const type of ['in-the-project', 'give-each-a-style', 'make-the-documents'] as const) {
      expect(nodes[type]).toEqual({ type, bypassed: false });
    }
  });

  it('leave out a rule that is off, which stays off through a change', () => {
    const graph = bypassNode(kept(SETTINGS), ruleNodeId('note'), true);
    expect(Object.keys(ingestSettingsIn(graph)!.rules)).not.toContain('note');
    const all = keptIngestSettings(graph)!;
    expect(all.rules).toHaveProperty('note');
    const changed = withIngestSettings(graph, { ...all, folder: '../pages' });
    expect(changed.nodes.ingest.nodes.rules.nodes[ruleNodeId('note')]!.bypassed).toBe(true);
    expect(ingestSettingsIn(changed)).toEqual({
      ...ingestSettingsIn(graph),
      folder: '../pages',
    });
  });

  it('change nothing in the graph that they go into', () => {
    const graph = fixtureGraph();
    const before = structuredClone(graph);
    withIngestSettings(graph, SETTINGS);
    expect(graph).toEqual(before);
  });
});
