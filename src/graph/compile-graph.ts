/**
 * The compile graph: the stages of the Ingest tab and the Compile tab, with their frames and boxes as
 * nodes, and the wires between them, as one JSON document that editors draw and the CLI and agents
 * read and change. Nodes and wires are keyed by
 * their IDs, which stay the same from one build of the graph to the next.
 */
import { z } from 'zod';
import { classifyRulesSchema } from 'scriv-tools';
import type { StepDefinition } from 'scriv-tools';
import type { MovingNode } from './moving-node.ts';
import { boxPrefix, namedBy } from './node-ids.ts';
import type { NamedBox } from './node-ids.ts';
import { STAGE_CATALOG } from './stage-catalog.ts';
import type { NodeTypeName } from './stage-catalog.ts';
import { stepScriptSettings } from './step-script.ts';

/** The highest exit code a tool can end with. */
export const HIGHEST_EXIT_CODE = 255;

/**
 * How a pre-process or post node's tool ends for a branch to carry the chain on: with success, with
 * a failure, or with one exit code.
 */
export const branchSchema = z.union([
  z.enum({
    /** The tool ends with exit code 0. */
    success: 'success',
    /** The tool ends with any other exit code. */
    failure: 'failure',
  }),
  z.number().int().min(0).max(HIGHEST_EXIT_CODE),
]);

/** How a pre-process or post node's tool ends for a branch to carry the chain on. */
export type Branch = NonNullable<Wire['on']>;

/** A wire, from the node whose output it takes to the node it gives it to, by their IDs. */
const wire = z.strictObject({
  /** The ID of the node whose output the wire takes. */
  from: z.string(),
  /**
   * The ID of the node that the wire gives the output to. A wire of Before Compile that names the
   * stage itself leads to the end of the stage, and on to the compile.
   */
  to: z.string(),
  /**
   * A branch between two nodes of After Compile, or from one pre-process node to another: the next
   * node runs only when the tool ends this way. A wire with no branch carries the chain on after a
   * success. It also does so after a failure, when the node's "Stop the chain on a failure" is off.
   */
  on: branchSchema.optional(),
});

/** A wire between two nodes of one graph or one group. */
export interface Wire extends z.infer<typeof wire> {}

/** What every node holds: its type, its bypass flag, which turns its step off, and its settings. */
function nodeOf<T extends NodeTypeName, S extends z.ZodType>(type: T, settings: S) {
  return z.strictObject({
    /** The node's type, from the stage catalog. */
    type: z.literal(type),
    /** The node's step is off. */
    bypassed: z.boolean(),
    /** The node's settings, as its type in the stage catalog gives them. */
    settings,
  });
}

/** What a step's node holds beside: a script that can stand in for the step. */
const scripted = {
  /**
   * A script that stands in for the step: it reads the step's input as JSON on stdin, and
   * prints the step's output as JSON.
   */
  script: stepScriptSettings.optional(),
};

/** The settings of a type, which the node can hold none of. */
const settingsOf = <T extends NodeTypeName>(type: T): z.ZodOptional<Settings<T>> =>
  z.optional((STAGE_CATALOG[type] as Pick<StepDefinition<Settings<T>>, 'settings'>).settings);

/** The schema of a type's settings. */
type Settings<T extends NodeTypeName> = (typeof STAGE_CATALOG)[T]['settings'];

/** A box's node. The project holds its settings, so the graph's file leaves them out. */
const boxOf = <T extends NodeTypeName>(type: T) => nodeOf(type, settingsOf(type));

/** A box's node, for a box that is a step of the compile. */
const stepOf = <T extends NodeTypeName>(type: T) => boxOf(type).extend(scripted);

/** A step of Before Compile. The graph alone holds its settings, so its node always has them. */
const preNode = nodeOf('pre', STAGE_CATALOG.pre.settings);

/** A step of After Compile, with its settings. */
const postNode = nodeOf('post', STAGE_CATALOG.post.settings);

/** A Make Project node of After Compile, with its settings. */
const makeProjectNode = nodeOf('make-project', STAGE_CATALOG['make-project'].settings);

/** A step of a person's own before or after the ingest, with its settings. */
const ingestScriptNode = nodeOf('ingest-script', STAGE_CATALOG['ingest-script'].settings);

/** The steps that Fill in and replace holds. */
const fillInNodes = [
  boxOf('statistics'),
  stepOf('placeholders'),
  stepOf('project-replacements'),
  stepOf('format-replacements'),
  stepOf('late-placeholders'),
  stepOf('transformations'),
] as const;

/** The nodes and the wires of a frame whose steps move, which can hold groups of them. */
interface MovingShape {
  /** The frame's nodes, by ID. */
  readonly nodes: z.ZodRecord<z.ZodString, z.ZodType<MovingNode>>;
  /** The wires between the frame's nodes, by ID. */
  wires: typeof wires;
}

/** The wires of the graph or of a frame, by ID. */
const wires = z.record(z.string(), wire);

/** The schema of a moving frame's nodes and wires. Its nodes come when read, since they hold groups. */
const movingShape = (): MovingShape => ({
  get nodes() {
    return z.record(z.string(), movingNode);
  },
  wires,
});

/** A group of steps that a person makes in a frame whose steps move. */
const groupNode = nodeOf('group', STAGE_CATALOG.group.settings).extend(movingShape());

/** A node that moves in its frame, or goes into a group there. */
const movingNode = z.discriminatedUnion('type', [
  preNode,
  postNode,
  makeProjectNode,
  ...fillInNodes,
  groupNode,
]);

/** A frame whose steps move. */
const movingFrame = <T extends NodeTypeName>(type: T) => boxOf(type).extend(movingShape());

/** A frame that holds one of each of its nodes, by the name of its type. */
const frameOf = <T extends NodeTypeName, Held extends z.ZodRawShape>(type: T, held: Held) =>
  boxOf(type).extend({
    /** The nodes that the frame holds, by the names of their types. */
    nodes: z.strictObject(held),
    /** The wires between them, by ID. */
    wires,
  });

/** The ID of a box that names what it is for. */
const namedId = (box: NamedBox) => z.string().startsWith(boxPrefix(box));

/** Each fault that scriv-tools' rules find in the rule ID that a rule's box gives. */
function ruleIdFaults(id: string, context: z.RefinementCtx): void {
  const faults = classifyRulesSchema.keyType.safeParse(namedBy('rule', id)).error?.issues ?? [];
  for (const { message } of faults) {
    context.addIssue({ code: 'custom', message });
  }
}

/** The ID of a rule's box: `rule:`, then a rule ID that scriv-tools' rules take. */
const ruleBoxId = namedId('rule').superRefine(ruleIdFaults);

/** What is wrong with a box's ID, from the faults of the ID itself. Other faults keep zod's words. */
function idFault(issue: z.core.$ZodRawIssue): string | undefined {
  return issue.code === 'invalid_key'
    ? `A box's ID is wrong: ${issue.issues.map(({ message }) => message).join(' ')}`
    : undefined;
}

/** A frame that holds any number of one box, by the ID that names what each is for. */
const frameOfMany = <T extends NodeTypeName, Held extends z.ZodType>(
  type: T,
  held: Held,
  id: z.ZodType<string>,
) =>
  boxOf(type).extend({
    /** The boxes that the frame holds, by the ID that names what each is for. */
    nodes: z.record(id, held, { error: idFault }),
    /** The wires between them, by ID. */
    wires,
  });

/** A rule of the ingest, of one kind. The graph alone holds its settings, so its node always has them. */
const ruleNode = <T extends 'by-path' | 'by-front-matter' | 'by-shape' | 'by-paragraph-start'>(
  type: T,
) => nodeOf(type, STAGE_CATALOG[type].settings);

/** A rule of the ingest, of any kind. */
const anyRule = z.discriminatedUnion('type', [
  ruleNode('by-path'),
  ruleNode('by-front-matter'),
  ruleNode('by-shape'),
  ruleNode('by-paragraph-start'),
]);

/** The nodes of the graph: the stages of the Ingest tab, then those of the Compile tab. */
const stages = z.strictObject({
  /** Input files: the files in the folder that the ingest reads. */
  'input-files': boxOf('input-files'),
  /** Before ingest: a person's own steps that run before the ingest. */
  'before-ingest': boxOf('before-ingest').extend({
    /** The steps, by ID. */
    nodes: z.record(z.string(), ingestScriptNode),
    /** The wires between the steps, by ID, which give their order. */
    wires,
  }),
  /** Ingest: the steps that take Markdown files into the project. */
  ingest: frameOf('ingest', {
    /** Markdown folder: which folder the ingest reads, and which files in it stay out. */
    'markdown-folder': boxOf('markdown-folder'),
    /** Is it in the project already?: how the ingest tells a new file from one that the project holds. */
    'in-the-project': boxOf('in-the-project'),
    /** The rules that classify a file, each in a box with the ID `rule:` and the rule's ID. */
    rules: frameOfMany('rules', anyRule, ruleBoxId),
    /** Split into sections: whether a new file comes in as one document or as its sections. */
    'split-into-sections': boxOf('split-into-sections'),
    /** Give each thing a style: which style each kind of Markdown in a new file gets. */
    'give-each-a-style': boxOf('give-each-a-style'),
    /** Make the documents: where in the binder the documents of a new file go. */
    'make-the-documents': boxOf('make-the-documents'),
    /** Find where each change came from: the style and the place that a change in a known file takes. */
    'find-where-each-change-came-from': boxOf('find-where-each-change-came-from'),
    /** Changes that can not go back: the changes that lead to no document of the project. */
    'changes-that-cannot-go-back': boxOf('changes-that-cannot-go-back'),
    /** Put it in the project: the step that saves the changed text in its documents. */
    'put-it-in-the-project': boxOf('put-it-in-the-project'),
  }),
  /** After ingest: a person's own steps that run after the ingest, then Check the round trip. */
  'after-ingest': boxOf('after-ingest').extend({
    /** The steps and the check, by ID. */
    nodes: z.record(
      z.string(),
      z.discriminatedUnion('type', [ingestScriptNode, boxOf('check-the-round-trip')]),
    ),
    /** The wires between them, by ID, which give their order. */
    wires,
  }),
  /** Your project: the project that the compile reads and the ingest changes. */
  project: stepOf('project'),
  /** Before Compile: the pre-process nodes, which run before the compile reads the project. */
  'before-compile': movingFrame('before-compile'),
  /** Assemble Binder: which documents the compile takes. */
  'assemble-binder': frameOf('assemble-binder', {
    /**
     * What to compile: the compile group. The graph's file keeps it, and leaves out the settings
     * that the project holds.
     */
    'compile-group': nodeOf(
      'compile-group',
      STAGE_CATALOG['compile-group'].settings.partial().optional(),
    ),
    /** Included documents: whether the compile goes by the Include in Compile of each document. */
    'included-documents': boxOf('included-documents'),
    /** The filter, which leaves out documents by a label, a status or the like. */
    filter: boxOf('filter'),
    /** Front and back matter: the folders that go before and after the text. */
    matter: boxOf('matter'),
    /** Contents: the documents of the Draft, each with its Include in Compile. */
    contents: boxOf('contents'),
  }).extend(scripted),
  /** Sections: which section type each document has, and which layout each type takes. */
  sections: frameOf('sections', {
    /** General: what holds for all sections. */
    'sections-general': frameOf('sections-general', {
      /** Section types: how a document gets its type, from its own choice or its place. */
      'section-types': stepOf('section-types'),
    }),
    /** Your sections: a box for each section type, with the ID `section-type:` and the type's ID. */
    'your-sections': frameOfMany('your-sections', stepOf('section-type'), namedId('section-type')),
  }),
  /** Layouts: what the compile writes for a document of each layout. */
  layouts: frameOf('layouts', {
    /** General: what holds for all layouts. */
    'layouts-general': frameOf('layouts-general', {
      /** Shared layout: the options that every layout shares, such as those of its titles. */
      'shared-layout': boxOf('shared-layout'),
    }),
    /** Your layouts: a box for each layout of the format, with the ID `layout:` and the layout's ID. */
    'your-layouts': frameOfMany('your-layouts', boxOf('layout'), namedId('layout')),
  }),
  /** Styles: what the compile writes around the text of each style. */
  styles: frameOf('styles', {
    /** General: what holds for all styles. */
    'styles-general': frameOf('styles-general', {
      /** Style uses: which styles stand for a block quote, code and a caption. */
      'style-uses': boxOf('style-uses'),
    }),
    /** Your styles: a box for each style, with the ID `style:` and the style's name. */
    'your-styles': frameOfMany('your-styles', boxOf('style'), namedId('style')),
  }).extend(scripted),
  /** Settings: the other settings of the compile and the format, in four groups. */
  settings: frameOf('settings', {
    /** Text to Markdown: how rich text becomes Markdown. */
    'text-to-markdown': frameOf('text-to-markdown', {
      /** General Options: what the compile takes out, such as comments and struck-through text. */
      'general-options': boxOf('general-options'),
      /** Rich text: whether formatting becomes Markdown, and whether special characters are escaped. */
      'rich-text': boxOf('rich-text'),
      /** Tables and lists: whether lists become Markdown lists. */
      'tables-and-lists': boxOf('tables-and-lists'),
      /** Images in the text. It has no settings. */
      images: boxOf('images'),
      /** Links: what becomes of a link, and of the titles in the links between documents. */
      links: boxOf('links'),
      /** Footnotes & Comments: what goes around a comment and an annotation. */
      'footnotes-comments': stepOf('footnotes-comments'),
      /** Markup, which only a compile to Plain Text reads. It has no settings. */
      markup: boxOf('markup'),
    }).extend(scripted),
    /** Fill in and replace: the steps that change the text one after another, in the order of the wires. */
    'fill-in-and-replace': movingFrame('fill-in-and-replace'),
    /** Around the text: what goes beside the text of the documents. */
    'around-the-text': frameOf('around-the-text', {
      /** Metadata: the title, the author and the metadata block at the top of the output. */
      metadata: stepOf('metadata'),
      /** Table of Contents: what its placeholder writes. */
      'table-of-contents': boxOf('table-of-contents'),
    }),
    /** Join and write: how the sections come together, and which files the compile writes. */
    'join-and-write': frameOf('join-and-write', {
      /** Separators: what goes between two sections. */
      separators: boxOf('separators'),
      /**
       * Write the files. The graph's file keeps what happens to the files left, and no setting that
       * the project holds.
       */
      write: nodeOf('write', STAGE_CATALOG.write.settings.partial().optional()).extend(scripted),
      /** Processing: the command line that the format runs on the compiled files. */
      processing: boxOf('processing'),
    }),
  }),
  /** After Compile: the post nodes and the Make Project nodes, which take what the compile wrote. */
  'after-compile': movingFrame('after-compile'),
  /** Output files: the files that the compile writes. */
  'output-files': boxOf('output-files'),
});

/** The compile graph, as its file `grimspec.compile-graph.json` holds it. */
const graph = z.strictObject({
  /**
   * The project runs its steps in an order of its own, which is not Scrivener's. So Scrivener
   * compiles the project differently.
   */
  ownOrder: z.boolean(),
  /** The ID of the node with the display flag, whose output the preview shows. */
  display: z.string(),
  /** The stages, by the names of their types. */
  nodes: stages,
  /** The wires, by ID. */
  wires,
});

/**
 * A compile graph: the steps of a project's ingest and compile as nodes, with the wires that give
 * their order. {@link readGraph} reads one from the text of its file.
 */
export interface CompileGraph extends z.infer<typeof graph> {}

/** The schema that a compile graph's document matches. It takes no key that a graph does not have. */
export const compileGraphSchema: z.ZodType<CompileGraph> = graph;

/** Any of the nodes that a node of the type `Node` holds. None for a box. */
export type NodesWithin<Node> = Node extends {
  /** The nodes that it holds, by ID. */
  nodes: infer Nodes;
}
  ? Nodes[keyof Nodes]
  : never;

/** Any of the graph's stages, the nodes that the graph itself holds. */
export type GraphStage = CompileGraph['nodes'][keyof CompileGraph['nodes']];

/** One node of the graph: a box, or a stage, a frame or a group with nodes and wires of its own. */
export type GraphNode =
  | GraphStage
  | NodesWithin<GraphStage>
  | NodesWithin<NodesWithin<GraphStage>>
  | NodesWithin<NodesWithin<NodesWithin<GraphStage>>>;

/** A node that holds nodes of its own: a stage, a frame inside a stage, or a group a person made. */
export type GroupNode = Extract<
  GraphNode,
  {
    /** The group's own nodes, by ID. */
    nodes: object;
  }
>;

/** The graph, a frame or a group, by its nodes and its wires. */
export interface Level {
  /** The nodes, by ID. */
  nodes: Record<string, GraphNode>;
  /** The wires, by ID. */
  wires: Record<string, Wire>;
}

/** Whether a node holds nodes of its own. */
export const isGroup = (node: GraphNode): node is GroupNode => 'nodes' in node;
