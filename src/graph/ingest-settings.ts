/**
 * The settings of the ingest, as the boxes of the Ingest stage keep them: each box its own part, and
 * each rule a box of its own. The ingest takes them joined, as scriv-tools' Source step gives them.
 */
import type { ClassifyRule, SourceSettings } from 'scriv-tools';
import type { CompileGraph } from './compile-graph.ts';
import { namedBy, ruleNodeId } from './node-ids.ts';

/** The Ingest stage of a graph. */
type IngestStage = CompileGraph['nodes']['ingest'];

/** A rule's box of the Ingest stage. */
type RuleNode = IngestStage['nodes']['rules']['nodes'][string];

/** The boxes of the Ingest stage that keep a part of the ingest's settings, beside the rules. */
const PARTS = [
  'markdown-folder',
  'in-the-project',
  'split-into-sections',
  'give-each-a-style',
  'make-the-documents',
  'find-where-each-change-came-from',
] as const;

/**
 * The ingest's settings that a graph keeps, with each rule that `takes` keeps, or none when the
 * graph keeps no settings of the ingest.
 */
function joined(
  { nodes }: IngestStage,
  takes: (rule: RuleNode) => boolean,
): SourceSettings | undefined {
  const parts = PARTS.map((type) => nodes[type].settings);
  const rules = Object.entries(nodes.rules.nodes);
  if (parts.every((part) => part === undefined) && rules.length === 0) {
    return undefined;
  }
  const taken = rules
    .filter(([, rule]) => takes(rule))
    .map(([id, rule]) => [namedBy('rule', id), rule.settings]);
  return Object.assign({ rules: Object.fromEntries(taken) }, ...parts);
}

/**
 * The settings that a graph gives the ingest, which skips each rule that the graph turns off.
 *
 * @param graph - The compile graph.
 * @returns The settings, or none when the graph keeps no settings of the ingest.
 */
export const ingestSettingsIn = (graph: CompileGraph): SourceSettings | undefined =>
  joined(graph.nodes.ingest, (rule) => !rule.bypassed);

/**
 * The settings of the ingest that a graph keeps, with each rule that it turns off, for a change of
 * them.
 *
 * @param graph - The compile graph.
 * @returns The settings, or none when the graph keeps no settings of the ingest.
 */
export const keptIngestSettings = (graph: CompileGraph): SourceSettings | undefined =>
  joined(graph.nodes.ingest, () => true);

/** A box's part of the settings, or none where it holds no value. */
const partOf = <Part extends object>(part: Part): Part | undefined =>
  Object.values(part).some((value) => value !== undefined) ? part : undefined;

/** A rule's box, of the type of its kind, before its switch. */
function ruleBox(rule: ClassifyRule): Omit<RuleNode, 'bypassed'> {
  switch (rule.match) {
    case 'path':
      return { type: 'by-path', settings: rule };
    case 'front-matter':
      return { type: 'by-front-matter', settings: rule };
    case 'shape':
      return { type: 'by-shape', settings: rule };
  }
  return { type: 'by-paragraph-start', settings: rule };
}

/**
 * A graph whose Ingest stage keeps the settings of the ingest: each box its part, and each rule a
 * box of its own, of its kind, in the order of the rules. A rule keeps its switch. Markdown folder
 * always keeps its part, so the graph keeps the settings even where they hold nothing else.
 *
 * @param graph - The compile graph.
 * @param settings - The settings of the ingest, each rule with those that are off.
 * @returns The graph, with the settings in its Ingest stage. It changes nothing in `graph`.
 */
export function withIngestSettings(graph: CompileGraph, settings: SourceSettings): CompileGraph {
  const { rules, folder, ignore, field, movedFiles, mapping, destination, newFileAs } = settings;
  const { fittingStyle, originalStyle, newTitleCase, newHeadingPlace } = settings;
  const stage = graph.nodes.ingest;
  const kept = stage.nodes.rules.nodes;
  const ruleNodes = Object.entries(rules).map(([id, rule]): [string, RuleNode] => {
    const node = ruleNodeId(id);
    return [node, { ...ruleBox(rule), bypassed: kept[node]?.bypassed ?? false }];
  });
  const { nodes } = stage;
  const changed = {
    ...nodes,
    'markdown-folder': { ...nodes['markdown-folder'], settings: { folder, ignore } },
    'in-the-project': { ...nodes['in-the-project'], settings: partOf({ field, movedFiles }) },
    'split-into-sections': {
      ...nodes['split-into-sections'],
      settings: partOf({ newFileAs }),
    },
    'give-each-a-style': { ...nodes['give-each-a-style'], settings: partOf({ mapping }) },
    'make-the-documents': { ...nodes['make-the-documents'], settings: partOf({ destination }) },
    'find-where-each-change-came-from': {
      ...nodes['find-where-each-change-came-from'],
      settings: partOf({ fittingStyle, originalStyle, newTitleCase, newHeadingPlace }),
    },
    rules: { ...nodes.rules, nodes: Object.fromEntries(ruleNodes) },
  };
  return { ...graph, nodes: { ...graph.nodes, ingest: { ...stage, nodes: changed } } };
}
