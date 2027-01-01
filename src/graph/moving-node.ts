/** The types of the nodes that move in a frame of the compile graph, and of the groups of them. */
import type { Wire } from './compile-graph.ts';
import type { NodeSettings, NodeTypeName } from './stage-catalog.ts';
import type { StepScript } from './step-script.ts';

/** A node whose settings the graph alone keeps, so it always has them, such as a post node. */
export interface OwnNode<T extends NodeTypeName> {
  /** The node's type, from the stage catalog. */
  type: T;
  /** The node's step is off. */
  bypassed: boolean;
  /** The node's settings. */
  settings: NodeSettings<T>;
}

/** A node for a step of the compile, whose settings the project keeps. */
export interface StepNode<T extends NodeTypeName> {
  /** The node's type, from the stage catalog. */
  type: T;
  /** The node's step is off. */
  bypassed: boolean;
  /** The settings, where a graph that is read with its project has them. The graph's file has none. */
  settings?: NodeSettings<T> | undefined;
  /** A person's script that stands in for the step. */
  script?: StepScript | undefined;
}

/** A group of steps that a person makes in a frame whose steps move. */
export interface StepGroup extends OwnNode<'group'> {
  /** The steps in the group, by ID. A group can hold other groups. */
  nodes: Record<string, MovingNode>;
  /** The wires between them, by ID, which give their order. */
  wires: Record<string, Wire>;
}

/** A node that moves in its frame, or a group of them. */
export type MovingNode =
  | OwnNode<'pre'>
  | OwnNode<'post'>
  | OwnNode<'make-project'>
  | Omit<StepNode<'statistics'>, 'script'>
  | StepNode<'placeholders'>
  | StepNode<'project-replacements'>
  | StepNode<'format-replacements'>
  | StepNode<'late-placeholders'>
  | StepNode<'transformations'>
  | StepGroup;
