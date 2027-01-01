import { describe, expect, it } from 'vite-plus/test';
import { fixtureModel, ordered } from '../../test/fixture-project.ts';
import { FILL_IN, levelOf, nodeOf, wiresOf } from '../../test/graphs.ts';
import {
  addProjectStyle,
  changeFormatChoices,
  compileModel,
  countSettingsSchema,
  findItem,
  indexBinder,
  newStyleDesign,
  TARGET_FILE_FIELD,
} from 'scriv-tools';
import type { CompileGraph } from './compile-graph.ts';
import { checkGraph } from './check-graph.ts';
import { readGraph, writeGraph } from './graph-json.ts';
import { currentGraph } from './kept-graph.ts';
import { bypassNode } from './change-graph.ts';
import { layoutNodeId, sectionTypeNodeId } from './node-ids.ts';
import { nodesRunBack } from './node-runs-back.ts';
import { scrivenerGraph, WRITE_NODE } from './scrivener-graph.ts';
import { ingestSettingsIn } from './ingest-settings.ts';

/** The settings of the node of this ID. */
const settingsOf = (graph: CompileGraph, id: string) => nodeOf(graph, id).settings;

describe("Scrivener's compile graph", () => {
  it('runs through the stages of both tabs, and shows Write the files in the preview', async () => {
    const graph = await scrivenerGraph(await fixtureModel());
    expect(Object.values(graph.wires)).toEqual([
      { from: 'input-files', to: 'before-ingest' },
      { from: 'before-ingest', to: 'ingest' },
      { from: 'ingest', to: 'after-ingest' },
      { from: 'after-ingest', to: 'project' },
      { from: 'project', to: 'before-compile' },
      { from: 'before-compile', to: 'assemble-binder' },
      { from: 'assemble-binder', to: 'sections' },
      { from: 'sections', to: 'layouts' },
      { from: 'layouts', to: 'styles' },
      { from: 'styles', to: 'settings' },
      { from: 'settings', to: 'after-compile' },
      { from: 'after-compile', to: 'output-files' },
    ]);
    expect(graph.display).toBe(WRITE_NODE);
    expect(graph.ownOrder).toBe(false);
  });

  it("is in Scrivener's order, with nothing for the checks to find", async () => {
    expect(checkGraph(await scrivenerGraph(await fixtureModel()))).toEqual([]);
  });

  it('wires the groups of Settings, and the steps that run in an order', async () => {
    const graph = await scrivenerGraph(await fixtureModel());
    expect(wiresOf(graph, 'settings')).toEqual([
      'around-the-text -> join-and-write',
      'fill-in-and-replace -> join-and-write',
      'text-to-markdown -> fill-in-and-replace',
    ]);
    expect(Object.keys(levelOf(graph, FILL_IN).wires)).toEqual([
      'statistics->placeholders',
      'placeholders->project-replacements',
      'project-replacements->format-replacements',
      'format-replacements->late-placeholders',
      'late-placeholders->transformations',
    ]);
    expect(wiresOf(graph, 'join-and-write')).toEqual([
      'separators -> write',
      'write -> processing',
    ]);
    for (const id of ['assemble-binder', 'your-sections', 'text-to-markdown', 'after-compile']) {
      expect([id, wiresOf(graph, id)]).toEqual([id, []]);
    }
  });

  it('holds a box for each section type, and for each layout and style of the format', async () => {
    const model = await fixtureModel();
    const graph = await scrivenerGraph(model);
    expect(Object.keys(levelOf(graph, 'your-sections').nodes)).toEqual([
      sectionTypeNodeId('T-HEADING'),
      sectionTypeNodeId('T-SECTION'),
    ]);
    expect(settingsOf(graph, sectionTypeNodeId('T-HEADING'))).toEqual({
      sectionType: 'T-HEADING',
      layout: 'L-HEADING',
      ownText: true,
    });
    expect(Object.keys(levelOf(graph, 'your-layouts').nodes)).toEqual(
      [...model.format.layouts.keys()].map(layoutNodeId),
    );
    expect(settingsOf(graph, layoutNodeId('L-HEADING'))).toMatchObject({ id: 'L-HEADING' });
    const projectStyles = model.project.styles.map(({ name }) => name);
    expect(Object.keys(levelOf(graph, 'your-styles').nodes)).toEqual(
      [...new Set([...model.format.styles.keys(), ...projectStyles])].map(
        (name) => `style:${name}`,
      ),
    );
  });

  it('holds the box of a style that only the project has, which changes no compile and no check', async () => {
    const before = await scrivenerGraph(await fixtureModel());
    const saved = writeGraph(before);
    const model = await fixtureModel();
    const { id } = addProjectStyle(model.project, 'Mine', 'Char');
    const graph = await scrivenerGraph(model);
    expect(settingsOf(graph, 'style:Mine')).toEqual({
      ...newStyleDesign('Mine', 'Char'),
      id,
      unwritten: true,
    });
    expect(Object.keys(levelOf(graph, 'your-styles').nodes)).toEqual([
      ...Object.keys(levelOf(before, 'your-styles').nodes),
      'style:Mine',
    ]);
    const kept = currentGraph(readGraph(saved), graph);
    expect(kept.gone).toEqual([]);
    expect(checkGraph(kept.graph)).toEqual(checkGraph(before));
    expect(readGraph(writeGraph(kept.graph))).toEqual(readGraph(writeGraph(graph)));
    const text = (each: CompileGraph) => compileModel(ordered(model, each), { now: new Date(0) });
    const was = await text(readGraph(saved));
    expect(await text(graph)).toEqual(was);
    expect(await text(kept.graph)).toEqual(was);
    expect(nodesRunBack(graph).get('style:Heading 1')).toEqual(
      nodesRunBack(before).get('style:Heading 1'),
    );
  });

  it('names the skip of a style that only the project has, which does nothing', async () => {
    const model = await fixtureModel();
    addProjectStyle(model.project, 'Mine', 'Para');
    const graph = await scrivenerGraph(model);
    const skipped = readGraph(writeGraph(bypassNode(graph, 'style:Mine', true)));
    expect(currentGraph(skipped, graph).gone).toEqual([
      { id: 'style:Mine', type: 'style', name: 'Mine', has: 'bypass' },
    ]);
    const text = (each: CompileGraph) => compileModel(ordered(model, each), { now: new Date(0) });
    expect(await text(skipped)).toEqual(await text(graph));
  });

  it('holds the box of a section type that no document takes, which changes no compile and no check', async () => {
    const before = await scrivenerGraph(await fixtureModel());
    const saved = writeGraph(before);
    const model = await fixtureModel();
    const { definitions } = model.project.sectionTypes;
    definitions.push({ ...definitions[0]!, id: 'T-UNUSED', name: 'Unused' });
    const graph = await scrivenerGraph(model);
    expect(settingsOf(graph, sectionTypeNodeId('T-UNUSED'))).toEqual({
      sectionType: 'T-UNUSED',
      unused: true,
    });
    const kept = currentGraph(readGraph(saved), graph);
    expect(kept.gone).toEqual([]);
    expect(checkGraph(kept.graph)).toEqual(checkGraph(before));
    expect(readGraph(writeGraph(kept.graph))).toEqual(readGraph(writeGraph(graph)));
    const text = (each: CompileGraph) => compileModel(ordered(model, each), { now: new Date(0) });
    const was = await text(readGraph(saved));
    expect(await text(graph)).toEqual(was);
    expect(await text(kept.graph)).toEqual(was);
  });

  it('gives a section type with no layout in the format a box with none', async () => {
    const model = await fixtureModel();
    model.assignment.layouts.delete('T-SECTION');
    const graph = await scrivenerGraph(model);
    expect(settingsOf(graph, sectionTypeNodeId('T-SECTION'))).toEqual({ sectionType: 'T-SECTION' });
  });

  it('holds no box of a section type when no section has a type', async () => {
    const model = await fixtureModel();
    model.project.sectionTypes = {
      definitions: [],
      levels: { folders: [], containers: [], files: [] },
    };
    const graph = await scrivenerGraph(model);
    expect(levelOf(graph, 'your-sections').nodes).toEqual({});
    expect(checkGraph(graph)).toEqual([]);
  });

  it("holds the project's compile settings and the format's", async () => {
    const model = await fixtureModel();
    model.settings.replacements = [{ replace: 'a', with: 'b' }];
    const graph = await scrivenerGraph(model);
    expect(settingsOf(graph, 'included-documents')).toEqual({ scope: 'Included' });
    expect(settingsOf(graph, 'compile-group')).toMatchObject({ treatAsComplete: false });
    expect(settingsOf(graph, 'project-replacements')).toEqual({
      rows: [{ replace: 'a', with: 'b' }],
    });
    expect(settingsOf(graph, 'metadata')).toMatchObject({ projectTitle: 'Fixture' });
    expect(settingsOf(graph, 'general-options')).toHaveProperty('removeComments');
    expect(settingsOf(graph, WRITE_NODE)).toMatchObject({ targetFileField: TARGET_FILE_FIELD });
    expect(ingestSettingsIn(graph)).toBeUndefined();
  });

  it('wires the Ingest stage for a new file and for a changed file, with no rules', async () => {
    const graph = await scrivenerGraph(await fixtureModel());
    expect(wiresOf(graph, 'ingest')).toEqual([
      'changes-that-cannot-go-back -> put-it-in-the-project',
      'find-where-each-change-came-from -> changes-that-cannot-go-back',
      'give-each-a-style -> make-the-documents',
      'in-the-project -> find-where-each-change-came-from',
      'in-the-project -> rules',
      'markdown-folder -> in-the-project',
      'rules -> split-into-sections',
      'split-into-sections -> give-each-a-style',
    ]);
    expect(levelOf(graph, 'rules')).toEqual({
      type: 'rules',
      bypassed: false,
      nodes: {},
      wires: {},
    });
  });

  it('holds what the counts take in, where the format says it, and the table of contents', async () => {
    const model = await fixtureModel();
    delete model.format.statistics;
    const uncounted = await scrivenerGraph(model);
    expect(settingsOf(uncounted, 'statistics')).toBeUndefined();
    const statistics = countSettingsSchema.parse(
      Object.fromEntries(Object.keys(countSettingsSchema.shape).map((key) => [key, true])),
    );
    model.format.statistics = statistics;
    const graph = await scrivenerGraph(model);
    expect(settingsOf(graph, 'statistics')).toEqual(statistics);
    const { generate, depth, title, flat, boldTopLevel } = model.settings.contents;
    const contents = { generate, depth, title, flat, boldTopLevel };
    expect(settingsOf(graph, 'table-of-contents')).toEqual(contents);
    expect(depth).toBeGreaterThan(0);
  });

  it('holds the file type, and whether the front or the back matter is for that type alone', async () => {
    const model = await fixtureModel();
    const lockOf = async () => settingsOf(await scrivenerGraph(model), 'matter');
    expect(settingsOf(await scrivenerGraph(model), WRITE_NODE)).toMatchObject({ fileType: 'mmd' });
    expect(await lockOf()).toMatchObject({ lockFrontMatter: false, lockBackMatter: false });
    changeFormatChoices(model.project, model.format, { lockFrontMatter: true }, 'mmd');
    expect(await lockOf()).toMatchObject({ lockFrontMatter: true, lockBackMatter: false });
    changeFormatChoices(model.project, model.format, { lockBackMatter: true }, 'mmd');
    expect(await lockOf()).toMatchObject({ lockBackMatter: true });
  });

  it('holds the documents, and the section types that they set themselves', async () => {
    const model = await fixtureModel();
    const { binder } = model.project;
    const intro = findItem(indexBinder(binder), 'INTRO');
    intro.metadata = {
      ...intro.metadata!,
      sectionType: { id: 'T-HEADING', childDefault: 'T-GONE' },
    };
    const graph = await scrivenerGraph(model);
    const heading = model.project.sectionTypes.definitions.find(({ id }) => id === 'T-HEADING')!;
    expect(settingsOf(graph, 'section-types')).toMatchObject({
      items: { INTRO: { section: heading.name, subdocumentSection: 'T-GONE' } },
    });
    const { documents } = graph.nodes['assemble-binder'].nodes.contents.settings!;
    expect(documents).toMatchObject({ PART: true, INTRO: true });
    expect(Object.values(documents)).toContain(false);
  });

  it('writes one file for a project with no TargetFile field', async () => {
    const model = await fixtureModel();
    model.project.customFields = [];
    const graph = await scrivenerGraph(model);
    expect(settingsOf(graph, WRITE_NODE)).not.toHaveProperty('targetFileField');
  });
});
