/**
 * A type of node of the compile graph: a box, with the settings and the options that it holds, or a
 * stage or a frame, which says of itself what the nodes in it say together.
 */
import type { RunsBack, StepDefinition, StepType } from 'scriv-tools';
import { z } from 'zod';
import type { BoxOptions } from './box-options.ts';
import { runsBackTogether } from './runs-back-together.ts';

/**
 * How a node holds what comes through it: a step, a group of steps you open, or an ordered list
 * of rows.
 */
export type NodeKind = 'step' | 'group' | 'list';

/**
 * Where a node type's settings live: in the `.scriv`, which Scrivener reads too, or in the graph's
 * own file.
 */
export type SettingsHome = 'scrivener' | 'graph';

/**
 * The order of the steps that a stage or a frame holds: they `move` among themselves, they keep a
 * `fixed` order, or they are `unordered`.
 */
export type StepOrder = 'move' | 'fixed' | 'unordered';

/**
 * The way that a file of the ingest takes from a box: as a file that the project does not hold yet,
 * or as one that it holds and that changed.
 */
export type FileWay = 'new-file' | 'changed-file';

/**
 * Two nodes that a wire joins, by their types: the one it leaves, and the one it goes to. A wire of
 * the Ingest stage that only one way of a file takes names that way.
 */
export type FixedWire = readonly [from: string, to: string, way?: FileWay];

/** One type of node of the compile graph: a stage, a frame inside a stage, or a box. */
export interface NodeType extends Pick<StepDefinition, 'settings' | 'runsBack'> {
  /** How the node holds what comes through it. */
  kind: NodeKind;
  /** Where the node's settings live. For a stage or a frame, where those of all that it holds do. */
  settingsIn: SettingsHome;
  /** The keys of the settings that the graph's file keeps, where the project keeps the others. */
  inGraph: readonly string[];
  /** The compile can skip the node's step, which then keeps its settings. */
  canSkip: boolean;
  /** Its frame holds any number of nodes of the type, or none. A frame holds one of each other. */
  repeats: boolean;
  /** The step of the compile that the node is, which a script can stand in for. */
  step?: StepType;
  /**
   * The options of Scrivener's compile, or of the ingest, that the box holds, by their IDs in the
   * register or in the list of ingest options, each with the keys of the settings that hold its value.
   */
  options: BoxOptions;
  /** The types of the nodes that a stage or a frame holds, in its order. A box holds none. */
  holds: readonly string[];
  /** The order of the steps that a stage or a frame holds. A box has none. */
  stepOrder?: StepOrder;
  /** The wires between the nodes that a stage or a frame holds, where its steps never move. */
  wires: readonly FixedWire[];
}

/** No settings of its own. */
export const none = z.strictObject({});

/** What a box says of itself, beside its settings and its options. */
type BoxFacts = Partial<
  Pick<NodeType, 'kind' | 'settingsIn' | 'inGraph' | 'canSkip' | 'repeats' | 'step'>
>;

/** A box, with the exact schema of its settings. */
export interface BoxType<Settings extends z.ZodObject> extends NodeType {
  /** The schema of the settings. */
  settings: Settings;
}

/**
 * A box of settings, which the project keeps. The compile can skip it when it holds settings to
 * leave out, or is a step to leave out, unless its facts say otherwise.
 */
export const box = <Settings extends z.ZodObject>(
  settings: Settings,
  runsBack: RunsBack,
  options: BoxOptions<keyof Settings['shape'] & string>,
  facts: BoxFacts = {},
): BoxType<Settings> => ({
  kind: 'step',
  settingsIn: 'scrivener',
  inGraph: [],
  canSkip: Object.keys(settings.shape).length > 0 || facts.step !== undefined,
  repeats: false,
  ...facts,
  settings,
  runsBack,
  options,
  holds: [],
  wires: [],
});

/** The wires of one chain, from each type to the next. */
export const chained = (types: readonly string[]): FixedWire[] =>
  types.slice(1).map((to, index) => [types[index]!, to]);

/** What a frame says of itself, beside what it holds and the order of its steps. */
type FrameFacts = Partial<Pick<NodeType, 'step' | 'wires'>>;

/** A stage or a frame, which holds no settings of its own. */
export interface FrameType extends NodeType {
  /** The schema of the settings, which are none. */
  settings: typeof none;
}

/**
 * A stage or a frame, which the compile never skips as one. It runs back as what it holds does
 * together. The graph keeps its settings when it keeps those of all that it holds. A frame of a
 * fixed order is one chain, unless its facts give its wires.
 */
export const frame = (
  held: Readonly<Record<string, NodeType>>,
  stepOrder: StepOrder,
  facts: FrameFacts = {},
): FrameType => ({
  kind: 'group',
  settingsIn: Object.values(held).every(({ settingsIn }) => settingsIn === 'graph')
    ? 'graph'
    : 'scrivener',
  inGraph: [],
  canSkip: false,
  repeats: false,
  settings: none,
  runsBack: runsBackTogether(Object.values(held).map(({ runsBack }) => runsBack)),
  options: {},
  holds: Object.keys(held),
  stepOrder,
  wires: stepOrder === 'fixed' ? chained(Object.keys(held)) : [],
  ...facts,
});

/** A step that the compile cannot run without. */
export const ALWAYS = { canSkip: false } as const;

/** A box that its frame holds any number of. */
export const REPEATS = { repeats: true } as const;
