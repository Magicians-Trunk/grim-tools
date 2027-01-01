/**
 * `graph`: print the compile graph as JSON, apply a changed one, and make the changes people make
 * most: bypass a step, put a script in a step's place, move a step, remove one, and add a pre-process
 * node, a post node, a Make Project node or a step around the ingest. The graph lives in the file that
 * `--graph` names, or else in the `grimspec.compile-graph.json` of the project's `.grimspec`. With
 * no such file, the commands start from Scrivener's graph for the project.
 */
import type { ArgsDef, CommandContext } from 'citty';
import {
  defineInputCommand,
  fileTypeArgs,
  format,
  printWarning,
  writing,
  writingInput,
} from 'scriv-tools/cli';
import { z } from 'zod';
import {
  addIngestArgs,
  addIngestInput,
  addPostArgs,
  addPostInput,
  addPreArgs,
  addPreInput,
  refuseBeforeAndAfter,
  refusePostClashes,
  refusePreClashes,
} from './graph-add-args.ts';
import { asChange } from './graph-as-change.ts';
import {
  faultsOf,
  GRAPH_FILE,
  graphArgs,
  graphFile,
  graphFileOf,
  refuseOtherFile,
  graphIn,
  graphInput,
  graphRead,
  startingGraph,
  writeGraphFile,
  writtenGraphFile,
} from './graph-file.ts';
import {
  makeProjectArgs,
  makeProjectInput,
  makeProjectSettingsOf,
  refuseMakeProjectClashes,
} from './graph-make-project-options.ts';
import {
  graphMoveArgs,
  graphMoveInput,
  graphRemoveArgs,
  graphRemoveInput,
  runGraphMove,
  runGraphRemove,
} from './graph-moves.ts';
import { postPlace, preceded, scriptNodeSettings, toolSettingsOf } from './graph-post-options.ts';
import { refuseScriptWithUndo, scriptArgs, scriptInput, scriptOf } from './graph-script-options.ts';
import { besideInput, projectArgs } from './opened.ts';
import { addIngestNode, addMakeProjectNode, addPostNode, addPreNode } from '../graph/add-nodes.ts';
import { bypassNode, scriptNode } from '../graph/change-graph.ts';
import { describeProblem } from '../graph/check-graph.ts';
import { writeGraph } from '../graph/graph-json.ts';
import { BEFORE_INGEST } from '../graph/levels.ts';
import { COMPILE_GRAPH_FILE } from '../grimspec/grimspec-format.ts';

/** The arguments of `graph show`. */
const graphShowArgs = {
  ...projectArgs,
  graph: {
    type: 'string',
    valueHint: 'file',
    description: `${GRAPH_FILE} When there is no such file, the command prints Scrivener's graph for the project.`,
  },
  format,
  ...fileTypeArgs,
} satisfies ArgsDef;

/** The whole input of `graph show`. */
const graphShowInput = z.object(graphInput);

/** Runs `graph show` on its input. */
async function runGraphShow(
  _context: CommandContext<typeof graphShowArgs>,
  input: z.infer<typeof graphShowInput>,
) {
  const read = await graphRead(input);
  const graph = await startingGraph(read, graphFileOf(read));
  process.stdout.write(writeGraph(graph));
  for (const problem of await faultsOf(graph, read)) {
    printWarning({ message: describeProblem(problem) });
  }
}

/** The arguments of `graph set`. */
const graphSetArgs = {
  ...projectArgs,
  changed: {
    type: 'positional',
    description:
      'A JSON file with the whole changed graph, in the form that graph show prints. It holds no settings of the steps that the project keeps.',
    required: true,
  },
  graph: graphFile,
  ...writing,
} satisfies ArgsDef;

/** The whole input of `graph set`. */
const graphSetInput = z.object({
  project: graphInput.project,
  ...besideInput,
  changed: z.string(),
  graph: graphInput.graph,
  ...writingInput,
});

/** Runs `graph set` on its input. */
async function runGraphSet(
  _context: CommandContext<typeof graphSetArgs>,
  input: z.infer<typeof graphSetInput>,
) {
  const read = await graphRead(input);
  const file = writtenGraphFile(read);
  await refuseOtherFile(read, file);
  const graph = await graphIn(read, input.changed, 'changed');
  await writeGraphFile(graph, file, read);
}

/** The arguments of `graph bypass`. */
const graphBypassArgs = {
  ...graphArgs,
  node: { type: 'positional', description: 'The ID of the node.', required: true },
  undo: { type: 'boolean', description: 'Turn the step on again.' },
  ...writing,
} satisfies ArgsDef;

/** The whole input of `graph bypass`. */
const graphBypassInput = z.object({
  ...graphInput,
  node: z.string(),
  undo: z.boolean().default(false),
  ...writingInput,
});

/** Runs `graph bypass` on its input. */
async function runGraphBypass(
  _context: CommandContext<typeof graphBypassArgs>,
  input: z.infer<typeof graphBypassInput>,
) {
  const read = await graphRead(input);
  const file = writtenGraphFile(read);
  const changed = await asChange(['node'], async () =>
    bypassNode(await startingGraph(read, file), input.node, !input.undo),
  );
  await writeGraphFile(changed, file, read);
}

/** The arguments of `graph script`. */
const graphScriptArgs = { ...graphArgs, ...scriptArgs, ...writing } satisfies ArgsDef;

/** The whole input of `graph script`. */
const graphScriptInput = z
  .object({ ...graphInput, ...scriptInput, ...writingInput })
  .superRefine(refuseScriptWithUndo);

/** Runs `graph script` on its input. */
async function runGraphScript(
  _context: CommandContext<typeof graphScriptArgs>,
  input: z.infer<typeof graphScriptInput>,
) {
  const script = scriptOf(input);
  const read = await graphRead(input);
  const file = writtenGraphFile(read);
  const changed = await asChange(['node'], async () =>
    scriptNode(await startingGraph(read, file), input.node, script),
  );
  await writeGraphFile(changed, file, read);
}

/** The arguments of `graph add-post`. */
const graphAddPostArgs = { ...graphArgs, ...addPostArgs, ...writing } satisfies ArgsDef;

/** The whole input of `graph add-post`. `--on` needs `--after`, and it takes one kind of output. */
const graphAddPostInput = z
  .object({ ...graphInput, ...addPostInput, ...writingInput })
  .superRefine(refusePostClashes);

/** Runs `graph add-post` on its input. */
async function runGraphAddPost(
  _context: CommandContext<typeof graphAddPostArgs>,
  input: z.infer<typeof graphAddPostInput>,
) {
  const settings = scriptNodeSettings(input);
  const read = await graphRead(input);
  const file = writtenGraphFile(read);
  const graph = await startingGraph(read, file);
  const place = postPlace(graph, input);
  const added = await asChange(['after'], () => addPostNode(graph, settings, place));
  await writeGraphFile(added.graph, file, read, { id: added.id });
}

/** The arguments of `graph add-make-project`. */
const graphAddMakeProjectArgs = {
  ...graphArgs,
  ...makeProjectArgs,
  ...writing,
} satisfies ArgsDef;

/** The whole input of `graph add-make-project`. `--on` needs `--after`, and it takes one place. */
const graphAddMakeProjectInput = z
  .object({ ...graphInput, ...makeProjectInput, ...writingInput })
  .superRefine(refuseMakeProjectClashes);

/** Runs `graph add-make-project` on its input. */
async function runGraphAddMakeProject(
  _context: CommandContext<typeof graphAddMakeProjectArgs>,
  input: z.infer<typeof graphAddMakeProjectInput>,
) {
  const settings = makeProjectSettingsOf(input);
  const read = await graphRead(input);
  const file = writtenGraphFile(read);
  const graph = await startingGraph(read, file);
  const place = postPlace(graph, input);
  const added = await asChange(['after'], () => addMakeProjectNode(graph, settings, place));
  await writeGraphFile(added.graph, file, read, { id: added.id });
}

/** The arguments of `graph add-pre`. */
const graphAddPreArgs = { ...graphArgs, ...addPreArgs, ...writing } satisfies ArgsDef;

/**
 * The whole input of `graph add-pre`. It takes one of `--before` and `--after`, `--on` needs
 * `--after`, and it takes one kind of output.
 */
const graphAddPreInput = z
  .object({ ...graphInput, ...addPreInput, ...writingInput })
  .superRefine(refusePreClashes);

/** Runs `graph add-pre` on its input. */
async function runGraphAddPre(
  _context: CommandContext<typeof graphAddPreArgs>,
  input: z.infer<typeof graphAddPreInput>,
) {
  const settings = scriptNodeSettings(input);
  const read = await graphRead(input);
  const file = writtenGraphFile(read);
  const graph = await startingGraph(read, file);
  const place = preceded(input);
  const added = await asChange(['before', 'after'], () => addPreNode(graph, settings, place));
  await writeGraphFile(added.graph, file, read, { id: added.id });
}

/** The arguments of `graph add-ingest`. */
const graphAddIngestArgs = { ...graphArgs, ...addIngestArgs, ...writing } satisfies ArgsDef;

/** The whole input of `graph add-ingest`. It takes one of `--before` and `--after`. */
const graphAddIngestInput = z
  .object({ ...graphInput, ...addIngestInput, ...writingInput })
  .superRefine(refuseBeforeAndAfter);

/** Runs `graph add-ingest` on its input. */
async function runGraphAddIngest(
  _context: CommandContext<typeof graphAddIngestArgs>,
  input: z.infer<typeof graphAddIngestInput>,
) {
  const settings = toolSettingsOf(input);
  const read = await graphRead(input);
  const file = writtenGraphFile(read);
  const graph = await startingGraph(read, file);
  const { before = BEFORE_INGEST, after } = input;
  const place = after === undefined ? { before } : { after };
  const added = await asChange(['before', 'after'], () => addIngestNode(graph, settings, place));
  await writeGraphFile(added.graph, file, read, { id: added.id });
}

/** The `graph` commands. */
export const graphCommands = {
  show: defineInputCommand({
    name: 'grim-tools graph show',
    meta: {
      description: `Print the compile graph as JSON. The JSON leaves out the settings of the steps that the project keeps. The graph comes from --graph, or else from the ${COMPILE_GRAPH_FILE} of a .grimspec. With no graph file, the command prints Scrivener's graph for the project.`,
    },
    args: graphShowArgs,
    input: graphShowInput,
    run: runGraphShow,
  }),
  set: defineInputCommand({
    name: 'grim-tools graph set',
    meta: {
      description: `Check a changed compile graph, and write it to the graph file: --graph, or else the ${COMPILE_GRAPH_FILE} of a .grimspec. The command stops on a fault in the graph, and writes nothing. It replaces no file that is no compile graph.`,
    },
    args: graphSetArgs,
    input: graphSetInput,
    run: runGraphSet,
  }),
  bypass: defineInputCommand({
    name: 'grim-tools graph bypass',
    meta: {
      description:
        'Skip the step of a node in the compile graph, and write the graph file. The node keeps its settings. With --undo, turn the step on again. The compile cannot skip a stage, the sections, the layouts, Separators, Write the files, or a box with no settings. Of the boxes of the Ingest stage, the ingest skips only a rule.',
    },
    args: graphBypassArgs,
    input: graphBypassInput,
    run: runGraphBypass,
  }),
  script: defineInputCommand({
    name: 'grim-tools graph script',
    meta: {
      description:
        "Put a script in place of a step of the compile graph, and write the graph file. The script reads the step's input as JSON on stdin, and prints the step's output as JSON on stdout. project compile and project uncompile run it. With --undo, take the script out.",
    },
    args: graphScriptArgs,
    input: graphScriptInput,
    run: runGraphScript,
  }),
  move: defineInputCommand({
    name: 'grim-tools graph move',
    meta: {
      description:
        'Move a step of the compile graph, and write the graph file. The steps of Fill in and replace move among themselves, and those of Before Compile along their chain. A step of After Compile moves with the steps after it: into a chain, onto a way on from a step with --on, or to a chain of its own. Your own step also moves between Before Compile and After Compile, or between Before ingest and After ingest, where it goes alone. No other step moves. The command says each way to the compile that goes, also with --dry-run.',
    },
    args: graphMoveArgs,
    input: graphMoveInput,
    run: runGraphMove,
  }),
  remove: defineInputCommand({
    name: 'grim-tools graph remove',
    meta: {
      description:
        'Remove a step of your own from the compile graph, with its settings, and write the graph file. Each step after it then follows the step before it. A step on a branch for a failure or an exit code keeps that branch. The command says what each step follows then, also with --dry-run. It stops while another step takes the output of the step.',
    },
    args: graphRemoveArgs,
    input: graphRemoveInput,
    run: runGraphRemove,
  }),
  'add-post': defineInputCommand({
    name: 'grim-tools graph add-post',
    meta: {
      description:
        'Add a post node to the compile graph, and write the graph file. A post node runs a script in After Compile, on the files it takes, if any. project compile and project uncompile run it. The command prints the ID of the node.',
    },
    args: graphAddPostArgs,
    input: graphAddPostInput,
    run: runGraphAddPost,
  }),
  'add-make-project': defineInputCommand({
    name: 'grim-tools graph add-make-project',
    meta: {
      description:
        'Add a Make Project node to the compile graph, and write the graph file. A Make Project node makes a Scrivener project in After Compile, from the Markdown files that it takes. The command prints the ID of the node.',
    },
    args: graphAddMakeProjectArgs,
    input: graphAddMakeProjectInput,
    run: runGraphAddMakeProject,
  }),
  'add-pre': defineInputCommand({
    name: 'grim-tools graph add-pre',
    meta: {
      description:
        'Add a pre-process node to the compile graph, and write the graph file. A pre-process node runs a script in Before Compile, on the files it takes, if any. The script can change the project, and the compile reads the project after the pre-process nodes finish. project compile and project uncompile run it. The command prints the ID of the node.',
    },
    args: graphAddPreArgs,
    input: graphAddPreInput,
    run: runGraphAddPre,
  }),
  'add-ingest': defineInputCommand({
    name: 'grim-tools graph add-ingest',
    meta: {
      description:
        'Add a step around the ingest to the compile graph, and write the graph file. The step runs a tool in Before ingest or After ingest, on the project and the folder themselves. item ingest runs it. The command prints the ID of the step.',
    },
    args: graphAddIngestArgs,
    input: graphAddIngestInput,
    run: runGraphAddIngest,
  }),
};
