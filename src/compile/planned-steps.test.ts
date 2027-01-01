import { runSteps, sectionTypesInUse } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureModel, ordered, unreadModel } from '../../test/fixture-project.ts';
import { fixtureGraph, nodeOf, post, withPosts } from '../../test/graphs.ts';
import { bypassNode } from '../graph/change-graph.ts';
import { moveNode } from '../graph/move-node.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { readGraph, writeGraph } from '../graph/graph-json.ts';
import { scrivenerGraph } from '../graph/scrivener-graph.ts';
import { collapseNodes } from '../graph/collapse-graph.ts';
import { compileModel, stepText } from 'scriv-tools';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import { CompileGraphError } from './compile-graph-error.ts';
import { outputStep, plannedSteps } from './planned-steps.ts';

/** The compile's options: the author, and a time that stays the same. */
const OPTIONS = { author: 'Ada', now: new Date(0) };

/** The compiled text of the model by the graph. */
const compiledBy = async (model: GrimSpecModel, graph: CompileGraph) =>
  await stepText((await runSteps(ordered(model, graph), OPTIONS)).at(-1)!.state);

describe('plannedSteps', () => {
  it("names each section type's step, from a graph whose file holds no settings", async () => {
    const model = await fixtureModel();
    const graph = await scrivenerGraph(model);
    const stored = readGraph(writeGraph(graph));
    expect(plannedSteps(stored)).toEqual(plannedSteps(graph));
    const types = await sectionTypesInUse(model);
    const layouts = plannedSteps(stored).filter(({ type }) => type === 'layout');
    expect(layouts.map(({ sectionType }) => sectionType)).toEqual(types);
  });

  it("runs scriv-tools' steps in Scrivener's order, each by the box or the stage that it is", () => {
    const steps = plannedSteps(fixtureGraph()).map(({ id, type }) => [id, type]);
    expect(steps).toEqual([
      ['project', 'source'],
      ['assemble-binder', 'contents'],
      ['section-types', 'section-types'],
      ['section-type:T-HEADING', 'layout'],
      ['section-type:T-SECTION', 'layout'],
      ['styles', 'styles'],
      ['text-to-markdown', 'options'],
      ['placeholders', 'placeholders'],
      ['project-replacements', 'project-replacements'],
      ['format-replacements', 'format-replacements'],
      ['late-placeholders', 'late-placeholders'],
      ['transformations', 'punctuation'],
      ['metadata', 'metadata'],
      ['footnotes-comments', 'footnotes'],
      ['write', 'write'],
    ]);
  });

  it('opens each group in its place, bypasses its steps with it, and leaves out post nodes', () => {
    const { graph } = collapseNodes(
      withPosts({ lint: post('/bin/lint') }),
      ['project-replacements', 'format-replacements'],
      'Replacements',
    );
    const moved = moveNode(bypassNode(graph, 'group', true), 'group', { after: 'transformations' });
    expect(plannedSteps(moved).slice(-8, -3)).toEqual([
      { id: 'placeholders', type: 'placeholders', bypassed: false },
      { id: 'late-placeholders', type: 'late-placeholders', bypassed: false },
      { id: 'transformations', type: 'punctuation', bypassed: false },
      { id: 'project-replacements', type: 'project-replacements', bypassed: true },
      { id: 'format-replacements', type: 'format-replacements', bypassed: true },
    ]);
  });
});

describe('outputStep', () => {
  it.each([
    ['project', 'project'],
    ['write', 'write'],
    ['transformations', 'transformations'],
    ['styles', 'styles'],
    ['settings', 'write'],
    ['sections', 'section-type:T-SECTION'],
    ['fill-in-and-replace', 'transformations'],
    ['filter', 'assemble-binder'],
    ['links', 'text-to-markdown'],
    ['shared-layout', 'section-type:T-SECTION'],
    ['layouts', 'section-type:T-SECTION'],
    ['style-uses', 'styles'],
    ['statistics', 'text-to-markdown'],
    ['table-of-contents', 'footnotes-comments'],
    ['separators', 'footnotes-comments'],
    ['processing', 'write'],
    ['output-files', 'write'],
  ])('shows for %s the output of %s', (id, step) => {
    expect(outputStep(fixtureGraph(), id)).toBe(step);
  });

  it('follows the order of Fill in and replace for a box there with no step of its own', () => {
    const moved = moveNode(fixtureGraph(), 'statistics', { after: 'format-replacements' });
    expect(outputStep(moved, 'statistics')).toBe('format-replacements');
    const { graph, id } = collapseNodes(moved, ['statistics'], 'Counts');
    expect(outputStep(graph, id)).toBe('format-replacements');
    Object.assign(nodeOf(graph, id), { nodes: {}, wires: {} });
    expect(outputStep(graph, id)).toBe('text-to-markdown');
  });

  it.each([
    'input-files',
    'ingest',
    'markdown-folder',
    'rules',
    'put-it-in-the-project',
    'before-compile',
    'after-compile',
    'lint',
    'gone',
  ])('shows none for %s, which is no part of the compile', (id) => {
    expect(outputStep(withPosts({ lint: post('/bin/lint') }), id)).toBeUndefined();
  });
});

describe('a compile in the order of a graph', () => {
  it("compiles by Scrivener's graph of the project as the project compiles", async () => {
    const model = await fixtureModel();
    expect(await compiledBy(model, await scrivenerGraph(model))).toBe(
      await compileModel(model, OPTIONS),
    );
  });

  it("runs the replacements in the graph's order, and late placeholders where it puts them", async () => {
    const model = await fixtureModel();
    model.settings.replacements = [{ replace: 'world', with: 'earth <$n>' }];
    model.format.replacements = [{ replace: 'earth', with: 'moon' }];
    const graph = await scrivenerGraph(model);
    expect(await compiledBy(model, graph)).toContain('Hello "moon 1"');
    const swapped = moveNode(graph, 'format-replacements', { before: 'project-replacements' });
    expect(await compiledBy(model, swapped)).toContain('Hello "earth 1"');
    const lateFirst = moveNode(graph, 'late-placeholders', { before: 'project-replacements' });
    expect(await compiledBy(model, lateFirst)).toContain('Hello "moon <$n>"');
  });

  it('skips a bypassed step', async () => {
    const model = await fixtureModel();
    const graph = await scrivenerGraph(model);
    const plain = await compiledBy(model, bypassNode(graph, 'transformations', true));
    expect(plain).toContain('Hello “world” — fine… – it’s');
  });

  it('stops on a graph that bypasses a step that the compile cannot skip', async () => {
    const model = await fixtureModel();
    const graph = await scrivenerGraph(model);
    await expect(() => compiledBy(model, bypassNode(graph, 'write', true))).rejects.toThrow(
      new CompileGraphError(
        'The compile graph skips the steps "write", but the compile always runs them. Turn them on with graph bypass --undo.',
      ),
    );
    await expect(() => compiledBy(model, bypassNode(graph, 'filter', true))).rejects.toThrow(
      'skips the steps "filter"',
    );
  });

  it('reads no document to make the graph or its steps', async () => {
    const { model, asked } = await unreadModel();
    const graph = readGraph(writeGraph(await scrivenerGraph(model)));
    const steps = plannedSteps(graph);
    expect(asked).toEqual([]);
    const whole = await fixtureModel();
    expect(graph).toEqual(readGraph(writeGraph(await scrivenerGraph(whole))));
    expect(steps).toEqual(plannedSteps(await scrivenerGraph(whole)));
  });
});
