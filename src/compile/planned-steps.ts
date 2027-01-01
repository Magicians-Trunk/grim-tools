/**
 * The steps of the compile, in the order of the compile graph: each step that scriv-tools runs, each
 * bypassed one marked, each section type's layout with its section type, and each script that stands
 * in for a step. The steps of Fill in and replace run in the order of their wires, and every other
 * step has its own place. The check of the steps that a compile cannot skip.
 */
import { bypassedUnskippable } from '../graph/check-graph.ts';
import type { CompileGraph, GraphNode } from '../graph/compile-graph.ts';
import { isGroup } from '../graph/compile-graph.ts';
import { grimSpecGraphFile } from '../graph/grimspec-graph.ts';
import {
  AFTER_COMPILE,
  AFTER_INGEST,
  BEFORE_COMPILE,
  BEFORE_INGEST,
  everyNode,
  FILL_IN,
  filledIn,
  heldAt,
} from '../graph/levels.ts';
import { namedBy } from '../graph/node-ids.ts';
import { nodeType } from '../graph/stage-catalog.ts';
import type { GrimSpecProject } from '../grimspec/grimspec-project.ts';
import type { StepType } from 'scriv-tools';
import type { StepScript } from '../graph/step-script.ts';
import { CompileGraphError } from './compile-graph-error.ts';

/** A step of the compile, as the graph orders it. */
export interface PlannedStep {
  /** The node's ID. */
  id: string;
  /** The step. */
  type: StepType;
  /** The node, or a group that holds it, is bypassed, so the step is skipped. */
  bypassed: boolean;
  /** For the step of a section type's box, the ID of the section type. */
  sectionType?: string;
  /** The script that stands in for the step, when its node names one. */
  script?: StepScript;
}

/** A step whose node names a script in its place. */
export type ScriptedStep = PlannedStep & {
  /** The script that stands in for the step. */
  script: StepScript;
};

/** Whether a script stands in for a step. */
export const isScripted = (step: PlannedStep): step is ScriptedStep => step.script !== undefined;

/** The scripts that stand in for a step and are on, in the order that the steps run. */
export const scriptsIn = (graph: CompileGraph): ScriptedStep[] =>
  plannedSteps(graph)
    .filter(isScripted)
    .filter(({ bypassed }) => !bypassed);

/** A node as the step of the compile that it is, or none for a box that is a part of one. */
function stepOf(id: string, node: GraphNode, bypassed = node.bypassed): PlannedStep[] {
  const { step } = nodeType(node.type);
  if (step === undefined) {
    return [];
  }
  const script = 'script' in node ? node.script : undefined;
  return [
    {
      id,
      type: step,
      bypassed,
      ...(node.type === 'section-type' ? { sectionType: namedBy('section-type', id) } : {}),
      ...(script === undefined ? {} : { script }),
    },
  ];
}

/**
 * The steps of the compile, in the graph's order. The render reads the steps before Fill in and
 * replace at once. Around the text and the footnotes come after it, in Scrivener's order, then
 * Write the files.
 *
 * @param graph - The compile graph.
 * @returns The steps, with no pre-process node and no post node.
 */
export function plannedSteps(graph: CompileGraph): PlannedStep[] {
  const { project, sections, styles, settings } = graph.nodes;
  const {
    'text-to-markdown': text,
    'around-the-text': around,
    'join-and-write': join,
  } = settings.nodes;
  return [
    ...stepOf('project', project),
    ...stepOf('assemble-binder', graph.nodes['assemble-binder']),
    ...stepOf('section-types', sections.nodes['sections-general'].nodes['section-types']),
    ...Object.entries(sections.nodes['your-sections'].nodes).flatMap(([id, node]) =>
      stepOf(id, node),
    ),
    ...stepOf('styles', styles),
    ...stepOf('text-to-markdown', text),
    ...filledIn(graph).flatMap(([id, node, bypassed]) => stepOf(id, node, bypassed)),
    ...stepOf('metadata', around.nodes.metadata),
    ...stepOf('footnotes-comments', text.nodes['footnotes-comments']),
    ...stepOf('write', join.nodes.write),
  ];
}

/** The IDs of the nodes that come up to a node in the graph, itself last, as the stages show them. */
function upTo(graph: CompileGraph, id: string): string[] {
  const inOrder = everyNode(graph).map(([each]) => each);
  return inOrder.slice(0, inOrder.indexOf(id) + 1);
}

/**
 * The steps that run before the first of some nodes of Fill in and replace: those before it there,
 * and Text to Markdown, which the render reads before all of them.
 */
function filledUpTo(graph: CompileGraph, ids: readonly string[]): string[] {
  const inOrder = filledIn(graph).map(([each]) => each);
  const first = inOrder.findIndex((each) => ids.includes(each));
  return ['text-to-markdown', ...inOrder.slice(0, Math.max(first, 0))];
}

/**
 * The step of the compile whose output is a node's: its own, the last step inside it, or the step
 * that it is a part of. A box with none of these shows the output of the last step before it.
 *
 * @param graph - The compile graph.
 * @param id - The ID of the node.
 * @returns The ID of the step, or none for a node that is no part of the compile: the stages of the
 *   Ingest tab before Your project, with their boxes, and the steps of a person's own with their
 *   stages.
 */
export function outputStep(graph: CompileGraph, id: string): string | undefined {
  const held = heldAt(graph, id);
  const ingest = graph.nodes.ingest;
  const outside = [
    'input-files',
    BEFORE_INGEST,
    'ingest',
    AFTER_INGEST,
    ...everyNode(ingest).map(([each]) => each),
    BEFORE_COMPILE,
    AFTER_COMPILE,
  ];
  if (held === undefined || outside.includes(id) || outside.includes(held.frame ?? '')) {
    return undefined;
  }
  const steps = plannedSteps(graph).map((step) => step.id);
  if (steps.includes(id)) {
    return id;
  }
  const inside = isGroup(held.node) ? everyNode(held.node).map(([each]) => each) : [];
  const last = steps.findLast((step) => inside.includes(step));
  if (last !== undefined) {
    return last;
  }
  if (held.frame !== undefined && steps.includes(held.frame)) {
    return held.frame;
  }
  const before = held.frame === FILL_IN ? filledUpTo(graph, [id, ...inside]) : upTo(graph, id);
  return steps.findLast((step) => before.includes(step));
}

/**
 * Checks that the compile can run its steps: none that it cannot skip is bypassed.
 *
 * @param graph - The compile graph.
 * @param project - The project, whose `.grimspec` keeps the graph.
 * @throws {@link CompileGraphError} When a step that the compile cannot skip is bypassed.
 */
export function checkSteps(graph: CompileGraph, project: Pick<GrimSpecProject, 'grimspec'>): void {
  const off = bypassedUnskippable(graph);
  if (off.length === 0) {
    return;
  }
  const named = off.map((id) => `"${id}"`).join(', ');
  const file = grimSpecGraphFile(project);
  const kept = file === undefined ? 'The compile graph' : `The compile graph in ${file}`;
  throw new CompileGraphError(
    `${kept} skips the steps ${named}, but the compile always runs them. Turn them on with graph bypass --undo.`,
  );
}
