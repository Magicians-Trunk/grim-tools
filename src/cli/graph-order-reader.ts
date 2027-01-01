/** The order of a command's compile, as the compile graph of its project gives it. */
import * as path from 'pathe';
import { UsageError } from '@magicians/command-line/errors';
import { disk } from '@magicians/filesystem/disk';
import { MULTIMARKDOWN } from 'scriv-tools';
import type { FormatRequest, Project } from 'scriv-tools';
import { printWarning } from 'scriv-tools/cli';
import type { OrderReader } from 'scriv-tools/cli';
import type { ToolRun } from './tool-run.ts';
import { inKeptOrder, keptIngestFolder, keptSource } from '../compile/kept-order.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';
import { grimSpecGraphFile, readGrimSpecGraph } from '../graph/grimspec-graph.ts';
import { describeGoneBox } from '../graph/kept-graph.ts';
import type { GoneBox } from '../graph/kept-graph.ts';
import { WRITE_NODE } from '../graph/scrivener-graph.ts';
import { COMPILE_CHOICES_FILE } from '../grimspec/preview-place.ts';
import { inGrimSpec } from '../grimspec/grimspec-project.ts';
import type { GrimSpecModel } from '../grimspec/grimspec-project.ts';
import { scriptsIn } from '../grimspec/kept-scripts.ts';
import { makesProject, runsBeforePosts, runsPosts, toolNodes } from '../run/tool-nodes.ts';
import { UncommittedGraphError, wholeOrder } from '../run/uncompile-order.ts';

/** Says that a compile runs in Scrivener's order, since the project has no `.grimspec`. */
const sayNoGrimspec = () =>
  process.stderr.write(
    "The .scriv is in no .grimspec, so the command took Scrivener's order. To follow a compile graph, name the .grimspec that tracks the .scriv with --grimspec.\n",
  );

/** Scrivener's order, for a `.scriv` with no `.grimspec`. The first read of it says so, unless `quiet`. */
function withNoGrimspec(quiet: boolean): OrderReader {
  let said = quiet;
  const say = () => {
    if (!said) {
      sayNoGrimspec();
      said = true;
    }
  };
  return {
    files: [],
    source: async () => {
      say();
      return undefined;
    },
    ordered: async (model) => {
      say();
      return model;
    },
  };
}

/** What a trial needs of the graph, whose tools it leaves out. */
export interface GraphTrial {
  /** Hears the graph whose tools the command leaves out. */
  leavesOut: (graph: CompileGraph) => void;
  /** The full path that `project uncompile` compares with. */
  comparedWith?: string;
}

/** The tools of the graph that a command runs. */
export interface GraphTools {
  /** Their run. */
  run: ToolRun;
  /** The full path that `project uncompile` compares with. */
  comparedWith?: string;
  /** The full path of the folder that `item ingest` reads. With neither, it is `project compile`. */
  ingestedFrom?: string;
  /** The project is as git last committed it, so its scripts are too. */
  committed?: boolean;
}

/**
 * Whether a compile to stdout runs tools. It ends before Write, so it says that it leaves out
 * the nodes of After Compile, and stops on a script in Write's place, whose files are not the command's to print.
 */
async function toolsBeforeWrite(grimspec: string): Promise<boolean> {
  const graph = await readGrimSpecGraph({ grimspec, files: { promises: disk } });
  if (graph === undefined) {
    return false;
  }
  const nodes = toolNodes(graph);
  if (nodes.some(({ id }) => id === WRITE_NODE)) {
    throw new UsageError(
      "A script in Write's place writes the files, so this compile needs --output.",
      ['output'],
    );
  }
  const before = nodes.filter((node) => runsBeforePosts(graph, node));
  if (before.length < nodes.length || makesProject(graph)) {
    process.stderr.write('The command runs the nodes of After Compile only with --output.\n');
  }
  return before.length > 0;
}

/**
 * Says, for a file type that another tool makes, that the graph has no node of After Compile to run the
 * tool.
 */
async function sayNoPostNode(grimspec: string): Promise<void> {
  const graph = await readGrimSpecGraph({ grimspec, files: { promises: disk } });
  if (!runsPosts(graph)) {
    process.stderr.write(
      'To make the final file with the compile, add a post node that runs the tool to the compile graph.\n',
    );
  }
}

/**
 * The file that stands for the output of a compile to stdout, which the tools' copies take their name
 * from. It is in the `.scriv`, so that the guard of its folder keeps the tools from no other files.
 */
const stdoutFile = (scriv: string) =>
  path.join(path.resolve(scriv), `${path.parse(scriv).name}.md`);

/**
 * What a compile needs of the graph besides: the run of its tools, on copies where it writes nothing.
 * Unless `quiet`, one that writes says where no node makes the final file of its file type.
 * The state that a script takes gives no warning. The compile itself gives each one.
 */
const compileOrderIn = (
  scriv: string,
  grimspec: string,
  warn: (gone: readonly GoneBox[]) => void,
  run: ToolRun,
  quiet: boolean,
): Required<Pick<OrderReader, 'compile'>> => ({
  compile: async (model, options, { output, field, writesNothing, write }) => {
    if (!quiet && !writesNothing && model.format.fileType !== MULTIMARKDOWN) {
      await sayNoPostNode(grimspec);
    }
    if (output === undefined && !(await toolsBeforeWrite(grimspec))) {
      return undefined;
    }
    const left = await run.start(inGrimSpec(model, grimspec), options, {
      output: output === undefined ? stdoutFile(scriv) : path.resolve(output),
      toFolder: field !== undefined,
      inPlace: !writesNothing,
      ...(write === undefined ? {} : { write }),
    });
    if (run.runs() === undefined) {
      return undefined;
    }
    return {
      model: await inKeptOrder(left, grimspec, warn, run.runs()),
      beforePrint: () => run.close(),
      finish: (files) => run.write(files),
    };
  },
});

/**
 * What an ingest needs of the graph besides, to compile the project that it compares the files with:
 * what the pre-process nodes and the scripts give on a copy of the project. The project that the
 * ingest saves has no change of theirs.
 */
const ingestOrderIn = (
  grimspec: string,
  warn: (gone: readonly GoneBox[]) => void,
  run: ToolRun,
  output: string,
  committed: boolean,
): Pick<OrderReader, 'ordered'> => ({
  ordered: async (model) => {
    const { project } = model;
    // A commit can hold the project with no graph.
    const graph = await readGrimSpecGraph({ grimspec, files: project.files });
    if (graph && toolNodes(graph).some((node) => runsBeforePosts(graph, node))) {
      const copy = { ...model, project: { ...project, files: project.files.copy() } };
      await run.start(
        inGrimSpec(copy, grimspec),
        {},
        { output, toFolder: true, inPlace: false, committed },
      );
      await run.close();
    }
    return await inKeptOrder(model, grimspec, warn, run.runs());
  },
});

/**
 * The order of an uncompile, whose stop on a graph that the last commit does not hold is in the words
 * of this command.
 */
function wholeOrderIn(given: Parameters<typeof wholeOrder>[0]): OrderReader {
  const order = wholeOrder(given);
  return {
    ...order,
    committed: async (model, options) => {
      try {
        return await order.committed!(model, options);
      } catch (error) {
        if (!(error instanceof UncommittedGraphError)) {
          throw error;
        }
        throw new UsageError(
          `The last commit of ${error.scriv} does not hold its compile graph, ${error.file}. The command compares the files with the compile at that commit, in the order of the graph. Keep the .grimspec in the git repository of the .scriv, commit the graph with git add and git commit, then run the command again.`,
          ['project', 'grimspec'],
        );
      }
    },
  };
}

/** Names the tools of the graph that a project keeps, which a trial leaves out. */
async function sayLeftOut(
  { files }: Pick<Project, 'files'>,
  grimspec: string,
  { leavesOut }: GraphTrial,
): Promise<void> {
  const graph = await readGrimSpecGraph({ grimspec, files });
  if (graph !== undefined) {
    leavesOut(graph);
  }
}

/** The run of an uncompile that is a trial: it starts no tool, and names those that it leaves out. */
function trialRun(grimspec: string, trial: GraphTrial): Parameters<typeof wholeOrder>[0]['run'] {
  const run = {
    stop: new AbortController().signal,
    runs: () => undefined,
    finish: async () => undefined,
    again: () => run,
    async start(model: GrimSpecModel) {
      await sayLeftOut(model.project, grimspec, trial);
      return model;
    },
  };
  return run;
}

/** What takes each box of the graph that is gone, and says it once, but with `quiet`. */
function sayGone(quiet: boolean): (gone: readonly GoneBox[]) => void {
  const said = new Set<string>();
  // A command reads the model more than once, and says each box once.
  const warn = (gone: readonly GoneBox[]) => {
    for (const box of gone.filter(({ id }) => !quiet && !said.has(id))) {
      said.add(box.id);
      printWarning({ message: describeGoneBox(box) });
    }
  };
  return warn;
}

/** The files outside the project that the order of a graph is read from. */
const orderFiles = (grimspec: string) => [
  grimSpecGraphFile({ grimspec })!,
  path.join(grimspec, COMPILE_CHOICES_FILE),
  scriptsIn(grimspec),
];

/** The order of the compile graph that a `.grimspec` keeps, for a trial, which runs none of its tools. */
function trialOrderIn(
  scriv: string,
  grimspec: string,
  quiet: boolean,
  trial: GraphTrial,
): OrderReader {
  const warn = sayGone(quiet);
  const { comparedWith: output } = trial;
  if (output !== undefined) {
    const run = trialRun(grimspec, trial);
    const given = { scriv, grimspec, output, fileSystem: disk, run, warnGone: warn };
    return wholeOrderIn({ ...given, isTrial: true });
  }
  return {
    files: orderFiles(grimspec),
    source: keptSource(grimspec),
    ingestsFrom: keptIngestFolder(grimspec),
    async ordered(model) {
      await sayLeftOut(model.project, grimspec, trial);
      return await inKeptOrder(model, grimspec, warn, undefined, true);
    },
  };
}

/** The order of the compile graph that a `.grimspec` keeps, or Scrivener's where it keeps none. */
function graphOrderIn(
  scriv: string,
  grimspec: string,
  quiet: boolean,
  tools?: GraphTools,
): OrderReader {
  const warn = sayGone(quiet);
  const { run, comparedWith, ingestedFrom, committed = false } = tools ?? {};
  if (run !== undefined && comparedWith !== undefined) {
    const output = comparedWith;
    return wholeOrderIn({ scriv, grimspec, output, fileSystem: disk, run, warnGone: warn });
  }
  const again = (asked: FormatRequest) =>
    graphOrderIn(scriv, grimspec, true, { ...tools, run: run!.again(asked), committed: true });
  return {
    files: orderFiles(grimspec),
    source: keptSource(grimspec),
    ingestsFrom: keptIngestFolder(grimspec),
    ordered: (model) => inKeptOrder(model, grimspec, warn, run?.runs()),
    ...(run === undefined ? {} : { again, stop: run.stop }),
    ...(run === undefined
      ? {}
      : ingestedFrom !== undefined
        ? ingestOrderIn(grimspec, warn, run, ingestedFrom, committed)
        : compileOrderIn(scriv, grimspec, warn, run, quiet)),
  };
}

/** The order of the project at a place: that of its graph, or Scrivener's with no `.grimspec`. */
export function orderAt(
  scriv: string,
  grimspec: string | undefined,
  quiet = false,
  tools?: GraphTools | GraphTrial,
): OrderReader {
  if (grimspec === undefined) {
    return withNoGrimspec(quiet);
  }
  return tools !== undefined && 'leavesOut' in tools
    ? trialOrderIn(scriv, grimspec, quiet, tools)
    : graphOrderIn(scriv, grimspec, quiet, tools);
}
