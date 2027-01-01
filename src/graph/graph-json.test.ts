import { fixtureGraph, levelOf, nodeOf, post, withPosts } from '../../test/graphs.ts';
import { describe, expect, it } from 'vite-plus/test';
import { AFTER_COMPILE } from './levels.ts';
import { MOST_LEVELS, MOST_NODES, readGraph, writeGraph } from './graph-json.ts';
import { ingestSettingsIn, withIngestSettings } from './ingest-settings.ts';
import { TIME_LIMIT_MAX } from './post-settings.ts';

const POST = post('/usr/local/bin/lint', {
  arguments: ['--fix', '<output>'],
  environment: { MODE: 'strict' },
});

/** Scrivener's graph for the fixture project, with a post node in After Compile. */
const graphWithPost = () => withPosts({ lint: POST });

describe("the compile graph's file", () => {
  it("leaves out the settings that the project keeps, and keeps a post node's", () => {
    const read = readGraph(writeGraph(graphWithPost()));
    expect(nodeOf(read, 'write')).toEqual({ type: 'write', bypassed: false });
    expect(nodeOf(read, 'lint')).toEqual(POST);
    for (const id of ['compile-group', 'styles', 'section-type:T-HEADING', 'metadata']) {
      expect(nodeOf(read, id)).not.toHaveProperty('settings');
    }
  });

  it('keeps the compile group, and leaves out the other settings of its box', () => {
    const graph = fixtureGraph();
    const group = { kind: 'container' as const, id: 'PART' };
    Object.assign(nodeOf(graph, 'compile-group').settings!, { group });
    expect(nodeOf(readGraph(writeGraph(graph)), 'compile-group')).toEqual({
      type: 'compile-group',
      bypassed: false,
      settings: { group },
    });
  });

  it('keeps the settings of the Ingest stage in its boxes, and refuses an empty folder', () => {
    const graph = fixtureGraph();
    expect(readGraph(writeGraph(graph)).nodes.ingest).toEqual(graph.nodes.ingest);
    const settings = {
      rules: { note: { match: 'prefix' as const, text: '> Note: ', style: 'Note' } },
      folder: '../docs',
      fittingStyle: false,
    };
    const kept = withIngestSettings(graph, settings);
    expect(readGraph(writeGraph(kept)).nodes.ingest).toEqual(kept.nodes.ingest);
    expect(ingestSettingsIn(readGraph(writeGraph(kept)))).toEqual(settings);
    const empty = withIngestSettings(graph, { ...settings, folder: '' });
    expect(() => readGraph(writeGraph(empty))).toThrow(/folder/);
  });

  it.each([
    ['rule:', 'Too small'],
    ['rule:12', 'A rule ID needs a character that is not a digit.'],
  ])('refuses the box "%s", whose rule ID scriv-tools refuses', (id, why) => {
    const graph = JSON.parse(writeGraph(fixtureGraph()));
    const rule = { match: 'path', pattern: 'api/*.md', sectionType: 'T-HEADING' };
    graph.nodes.ingest.nodes.rules.nodes = {
      [id]: { type: 'by-path', bypassed: false, settings: rule },
    };
    expect(() => readGraph(JSON.stringify(graph))).toThrow(why);
  });

  it('refuses the rules as a list, in the words of the schema', () => {
    const graph = JSON.parse(writeGraph(fixtureGraph()));
    graph.nodes.ingest.nodes.rules.nodes = [];
    expect(() => readGraph(JSON.stringify(graph))).toThrow('expected record, received array');
  });

  it('refuses the Ingest stage as one box of settings', () => {
    const graph = JSON.parse(writeGraph(fixtureGraph()));
    graph.nodes.ingest = { type: 'ingest', bypassed: false, settings: { rules: {} } };
    expect(() => readGraph(JSON.stringify(graph))).toThrow(/ingest/);
  });

  it('names each stage that a graph lacks, its file, and the command that prints them', () => {
    const graph = JSON.parse(writeGraph(graphWithPost()));
    delete graph.nodes['before-ingest'];
    delete graph.nodes['after-ingest'];
    const text = JSON.stringify(graph);
    expect(() => readGraph(text, '/notes/Notes.grimspec/graph.json')).toThrow(
      [
        'The graph in /notes/Notes.grimspec/graph.json lacks these stages: "before-ingest", "after-ingest".',
        'To print a graph that has them, run: grim-tools graph show PROJECT --graph NEW_FILE',
        'PROJECT is your project, and NEW_FILE is the path of a file that is not there.',
        'Copy these stages from "nodes", and all of the last "wires", into /notes/Notes.grimspec/graph.json.',
      ].join('\n'),
    );
    expect(() => readGraph(text)).toThrow('The graph in grimspec.compile-graph.json lacks');
  });

  it("keeps a group's own name", () => {
    const graph = graphWithPost();
    levelOf(graph, AFTER_COMPILE).nodes.steps = {
      type: 'group',
      bypassed: true,
      settings: { name: 'Mine' },
      nodes: {},
      wires: {},
    };
    expect(nodeOf(readGraph(writeGraph(graph)), 'steps')).toEqual(nodeOf(graph, 'steps'));
  });

  it('stops on a stage that is not there, a node that a frame does not hold, and a wrong ID', () => {
    const stored = JSON.parse(writeGraph(fixtureGraph()));
    const { project: _project, ...others } = stored.nodes;
    expect(() => readGraph(JSON.stringify({ ...stored, nodes: others }))).toThrow(/project/);
    const nodes = { ...stored.nodes, source: { type: 'project', bypassed: false } };
    expect(() => readGraph(JSON.stringify({ ...stored, nodes }))).toThrow(/source/);
    stored.nodes.styles.nodes['your-styles'].nodes.Code = { type: 'style', bypassed: false };
    expect(() => readGraph(JSON.stringify(stored))).toThrow(/your-styles[^]*Code/);
  });

  it('writes the same text for the same graph, its keys sorted, one entry to a line', () => {
    const graph = graphWithPost();
    const text = writeGraph(graph);
    expect(writeGraph(readGraph(text))).toBe(text);
    expect(text.endsWith('}\n')).toBe(true);
    const keys = [...text.matchAll(/^ {2}"([^"]+)":/gm)].map(([, key]) => key);
    expect(keys).toEqual(['display', 'nodes', 'ownOrder', 'wires']);
    expect(text).toContain('\n              "--fix",\n              "<output>"\n');
  });

  it("keeps a branch, and gives a post node's inputs, run, shell and stop settings their defaults when the file leaves them out", () => {
    const graph = graphWithPost();
    const { nodes, wires } = levelOf(graph, AFTER_COMPILE);
    nodes.report = POST;
    wires.failed = { from: 'lint', to: 'report', on: 'failure' };
    const stored = JSON.parse(writeGraph(graph));
    const { settings } = stored.nodes[AFTER_COMPILE].nodes.report;
    delete settings.stopOnFailure;
    delete settings.runFor;
    delete settings.shell;
    delete settings.inputs;
    const read = readGraph(JSON.stringify(stored));
    expect(levelOf(read, AFTER_COMPILE).wires.failed).toEqual(wires.failed);
    expect(nodeOf(read, 'report')).toEqual(POST);
  });

  it('keeps Include in preview where a post node has it, and leaves it out where it has none', () => {
    const report = { ...POST, settings: { ...POST.settings, includeInPreview: true } };
    const read = readGraph(writeGraph(withPosts({ lint: POST, report })));
    expect(nodeOf(read, 'report')).toEqual(report);
    expect(nodeOf(read, 'lint')).not.toHaveProperty('settings.includeInPreview');
  });

  it('refuses settings that the project keeps, and names each box that gives some', () => {
    const graph = readGraph(writeGraph(graphWithPost()));
    Object.assign(nodeOf(graph, 'tables-and-lists'), { settings: { convertLists: false } });
    Object.assign(nodeOf(graph, 'transformations'), {
      settings: {
        removeSmartPunctuation: false,
        plainTextConversion: 'Off',
        outlineIndent: false,
        outlineIndentPoints: 18,
        superscriptOrdinals: false,
      },
    });
    expect(() => readGraph(JSON.stringify(graph))).toThrow(
      'The graph gives settings for these steps, which the project keeps: "tables-and-lists", "transformations". Take them out of the file',
    );
  });

  it.each([
    ['a script on a stage that is no step', 'sections', { script: { tool: '/bin/x' } }, 'script'],
    ['a script on a box that is no step', 'links', { script: { tool: '/bin/x' } }, 'script'],
    ['a key that no node has', 'after-compile', { note: 1 }, 'note'],
    ['a setting that no box has', 'links', { settings: { convertLink: true } }, 'convertLink'],
    ['a setting that no post node has', 'lint', { settings: { tol: 1 } }, 'tol'],
  ])('refuses %s, and names it', (_, id, more, key) => {
    const graph = readGraph(writeGraph(graphWithPost()));
    Object.assign(nodeOf(graph, id), more);
    expect(() => readGraph(JSON.stringify(graph))).toThrow(key);
  });

  it('stops on JSON that is not a compile graph, with what to correct', () => {
    expect(() => readGraph('{"ownOrder": "no"}')).toThrow(
      /does not match its schema\. Correct each place below:\n[^]*ownOrder/,
    );
  });

  it.each([
    ['tool', { tool: 'pandoc' }, 'Give the full path of the tool.'],
    ['folder', { folder: './site' }, 'Give the full path of the folder the tool runs in.'],
    ['input script', { inputs: [{ script: 'list.sh' }] }, 'Give the full path of the script.'],
  ])(
    "stops on a post node's %s with no full path, as no reader searches for one",
    (_, settings, says) => {
      const lint = { ...POST, settings: { ...POST.settings, ...settings } };
      expect(() => readGraph(writeGraph(withPosts({ lint })))).toThrow(says);
    },
  );

  it("keeps a post node's time limit, and has none when the file leaves it out", () => {
    const lint = { ...POST, settings: { ...POST.settings, timeLimit: 30 } };
    expect(nodeOf(readGraph(writeGraph(withPosts({ lint }))), 'lint')).toEqual(lint);
    expect(nodeOf(readGraph(writeGraph(graphWithPost())), 'lint')).not.toHaveProperty(
      'settings.timeLimit',
    );
  });

  it("keeps a post node's longest time limit", () => {
    const lint = { ...POST, settings: { ...POST.settings, timeLimit: TIME_LIMIT_MAX } };
    expect(nodeOf(readGraph(writeGraph(withPosts({ lint }))), 'lint')).toEqual(lint);
  });

  it.each([0, -5, 1.5, TIME_LIMIT_MAX + 1])(
    'stops on a post node whose time limit is %s minutes',
    (timeLimit) => {
      const lint = { ...POST, settings: { ...POST.settings, timeLimit } };
      expect(() => readGraph(writeGraph(withPosts({ lint })))).toThrow(/timeLimit/);
    },
  );

  it.each([
    [MOST_LEVELS + 1, 'holds more than 64 groups, one in another'],
    [8000, 'holds more than 64 groups, one in another'],
    [MOST_LEVELS, 'does not match its schema'],
  ])('reads a graph with %i groups in one another, or says why not', (deep, says) => {
    const text = `${'{"nodes":{"g":'.repeat(deep)}{}${'}}'.repeat(deep)}`;
    expect(() => readGraph(text, 'graph.json')).toThrow(says);
  });

  it.each([
    [MOST_NODES, 'does not match its schema'],
    [MOST_NODES + 1, `holds more than ${MOST_NODES} nodes. Take some of them out.`],
  ])('reads a graph with %i nodes, or says why not', (count, says) => {
    // The stage that holds them is a node too.
    const names = Array.from({ length: count - 1 }, (_, at) => [`n${at}`, {}]);
    const nodes = Object.fromEntries(names);
    const text = JSON.stringify({ nodes: { [AFTER_COMPILE]: { nodes } } });
    expect(() => readGraph(text, 'graph.json')).toThrow(says);
  });

  it('stops on text that is not JSON', () => {
    expect(() => readGraph('{')).toThrow(SyntaxError);
  });
});
