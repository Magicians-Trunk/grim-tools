/**
 * Scrivener's compile graph for a project: each stage of the Compile tab, with its frames and its
 * boxes, each box with the settings that the project gives it, and the steps in the order that
 * Scrivener's compile runs them. A project with no graph of its own compiles by this one.
 */
import {
  draftFolder,
  flatten,
  newStyleDesign,
  readCompileChoices,
  readFormatChoices,
  readFormatDesign,
  readFormatFile,
  readKeptGroup,
  scrivenerSteps,
} from 'scriv-tools';
import type { Project, ScrivenerModel, StyleDesign } from 'scriv-tools';
import { compileGraphSchema } from './compile-graph.ts';
import type { CompileGraph } from './compile-graph.ts';
import { layoutNodeId, sectionTypeNodeId, styleNodeId } from './node-ids.ts';
import { chained } from './node-type.ts';
import type { NodeType } from './node-type.ts';
import { GRAPH_FRAME, nodeType } from './stage-catalog.ts';
import type { NodeSettings, NodeTypeName } from './stage-catalog.ts';
import { wiresBetween } from './wires.ts';

/** The ID of the node that writes the output, which carries the display flag at first. */
export const WRITE_NODE = 'write';

/** The settings of each box, by the box's ID, by the box's type. */
type GivenSettings = ReadonlyMap<string, ReadonlyMap<string, object>>;

/** The settings of a box, from a record that holds them among others. */
function pickedFor(type: NodeTypeName, given: object): object {
  const { shape } = nodeType(type).settings;
  return Object.fromEntries(
    Object.entries(given).filter(([key, value]) => key in shape && value !== undefined),
  );
}

/** The section types that each document sets itself, by name, for the documents that set one. */
function ownSectionTypes({
  binder,
  sectionTypes,
}: Project): NodeSettings<'section-types'>['items'] {
  const names = new Map(sectionTypes.definitions.map(({ id, name }) => [id, name]));
  const nameOf = (id: string | undefined) => (id ? (names.get(id) ?? id) : undefined);
  return Object.fromEntries(
    flatten(binder).flatMap(({ id, metadata }) => {
      const section = nameOf(metadata?.sectionType?.id);
      const subdocumentSection = nameOf(metadata?.sectionType?.childDefault);
      return section === undefined && subdocumentSection === undefined
        ? []
        : [[id, { section, subdocumentSection }]];
    }),
  );
}

/** Whether each document of the Draft has Include in Compile on, by its binder ID. */
const included = (project: Project): NodeSettings<'contents'> => ({
  documents: Object.fromEntries(
    flatten(draftFolder(project).children).map(({ id, metadata }) => [
      id,
      metadata?.includeInCompile === true,
    ]),
  ),
});

/** The boxes whose settings are choices of the compile, or parts of the format's design. */
const PICKED = [
  'compile-group',
  'included-documents',
  'filter',
  'shared-layout',
  'style-uses',
  'general-options',
  'rich-text',
  'tables-and-lists',
  'links',
  'footnotes-comments',
  'transformations',
  'metadata',
  'separators',
  'write',
  'processing',
] as const satisfies readonly NodeTypeName[];

/**
 * The box of each style, by its name: each of the format's, then each that only the project has,
 * for which the format writes nothing.
 */
function givenStyles({ styles }: Project, held: readonly StyleDesign[]): Map<string, object> {
  const inFormat = new Set(held.map(({ name }) => name));
  const own = styles
    .filter(({ name }) => !inFormat.has(name))
    .map(({ id, name, type }) => ({ ...newStyleDesign(name, type), id, unwritten: true }));
  return new Map([...held, ...own].map((style) => [styleNodeId(style.name), style]));
}

/** The settings that the project and its format give the boxes. */
async function givenSettings(model: ScrivenerModel): Promise<GivenSettings> {
  const { project, format } = model;
  const steps = await scrivenerSteps(model);
  const design = readFormatDesign(await readFormatFile(format.file, project.files.promises));
  const choices = readCompileChoices(project);
  const { lockFrontMatter = false, lockBackMatter = false } = readFormatChoices(
    project,
    format,
    format.fileType,
  );
  const all = {
    ...design,
    ...choices,
    keepsGroup: readKeptGroup(project) !== undefined,
    formatMetadata: design.metadata,
    fileType: format.fileType,
    block: steps.find((step) => step.type === 'metadata')?.settings.block,
    targetFileField: steps.find((step) => step.type === 'write')?.settings.targetFileField,
  };
  const one: [string, object | undefined][] = [
    ...PICKED.map((type): [string, object] => [type, pickedFor(type, all)]),
    ['matter', pickedFor('matter', { ...model.assignment, lockFrontMatter, lockBackMatter })],
    ['contents', included(project)],
    ['statistics', format.statistics && pickedFor('statistics', format.statistics)],
    ['table-of-contents', pickedFor('table-of-contents', model.settings.contents)],
    ['section-types', { ...project.sectionTypes, items: ownSectionTypes(project) }],
    ['project-replacements', { rows: model.settings.replacements }],
    ['format-replacements', { rows: format.replacements }],
  ];
  const sections = steps
    .filter((step) => step.type === 'layout')
    .map(({ settings }) => [sectionTypeNodeId(settings.sectionType), settings] as const);
  return new Map([
    ...one.map(([type, settings]) => [type, new Map([[type, settings!]])] as const),
    ['section-type', new Map(sections)],
    ['layout', new Map(design.layouts.map((layout) => [layoutNodeId(layout.id), layout]))],
    ['style', givenStyles(project, design.styles)],
  ]);
}

/** The IDs of the boxes of a type that a frame holds: any number for a type that repeats, or one. */
const idsOf = (name: string, given: GivenSettings): Iterable<string> =>
  nodeType(name).repeats ? (given.get(name)?.keys() ?? []) : [name];

/** A node of a type, on, with what it holds, in Scrivener's order. */
const nodeOfType = (name: string, id: string, given: GivenSettings): object => ({
  type: name,
  bypassed: false,
  settings: given.get(name)?.get(id),
  ...(nodeType(name).kind === 'group' ? heldIn(nodeType(name), given) : {}),
});

/** The nodes and the wires of a frame, each node on, in Scrivener's order. */
function heldIn(
  { holds, stepOrder, wires }: Pick<NodeType, 'holds' | 'stepOrder' | 'wires'>,
  given: GivenSettings,
): object {
  const nodes = holds.flatMap((name) =>
    Array.from(idsOf(name, given), (id): [string, object] => [id, nodeOfType(name, id, given)]),
  );
  const chain = stepOrder === 'move' ? chained(nodes.map(([id]) => id)) : wires;
  return { nodes: Object.fromEntries(nodes), wires: wiresBetween(chain) };
}

/**
 * Scrivener's compile graph for the model's project and format: the Ingest stage, then the stages of
 * the Compile tab in one chain. Write the files carries the display flag. Your sections holds a box
 * for each section type, and Your layouts and Your styles one for each of the format's.
 */
export async function scrivenerGraph(model: ScrivenerModel): Promise<CompileGraph> {
  return compileGraphSchema.parse({
    ownOrder: false,
    display: WRITE_NODE,
    ...heldIn(GRAPH_FRAME, await givenSettings(model)),
  });
}
