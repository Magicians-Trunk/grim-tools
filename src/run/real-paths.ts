/**
 * The checks that no tool of a graph is given the project's own files. The run of the whole compile
 * for the uncompile works on copies, so a node that leads to the real output or the real `.scriv`
 * would change the files that the command compares. Before the run, the check reads each node's
 * folder, arguments, environment, inputs and outputs. In the run, it reads what each tool is given,
 * which a tool before it can name. It can't see a path that is written inside a script.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { isOutside } from 'scriv-tools';
import { CompileGraphError, UnchangedError } from '../compile/compile-graph-error.ts';
import { argumentsAsRead, OWN_PLACES } from '../graph/post-arguments.ts';
import { scriptsIn } from '../grimspec/kept-scripts.ts';
import type { RunPlace } from './run-folder.ts';
import type { ToolNode } from './tool-nodes.ts';
import type { ToolCall, ToolRunner } from './tools.ts';

/** The real paths that a run guards, and the folder that it works in. */
export interface GuardedPlaces {
  /** The full path of the real output, a folder or a file. A preview has none. */
  output?: string;
  /** The folder that the real output is or is in, whose other files the tools must not change. */
  outputFolder?: string;
  /** The full path of the real `.scriv`. */
  project: string;
  /** The full path of the real `.grimspec`, whose scripts the tools must not change. */
  grimspec: string;
  /**
   * Where the run works, which can be in the real output. The output folder of a preview whose tools
   * need no copies is the one that takes the preview's files, and the real output can be in it.
   */
  folder: RunPlace;
}

/** The characters that part one word of an argument or a command line from the next. */
const WORD_ENDS = /[\s'"`=,;:|&()]+/;

/** The marks of a redirect of the shell, which can touch the path after them. */
const REDIRECTS = /[<>]+/;

/** A character that a name in a path goes on with. */
const IN_NAME = /[\w.-]/;

/** An option of one letter, with its value straight after it, such as `-o/out`. */
const SHORT_OPTION = /^-[A-Za-z]/;

/** The first mark of a name pattern, and all after it. */
const FROM_PATTERN = /[*?[{].*$/s;

/** What only the shell fills in, in a command line: the home folder, a variable, or a command. */
const SHELL_FILLS = /(?:^|[\s'"=:<>])~|\$[\w{(]|`/;

/** A placeholder that the run fills in with a path of its own. */
const RUN_PLACEHOLDER = /<\$(inputfile|outputname|outputfolder|projectpath|grimspecfolder)>/g;

/** A path as a disk that ignores letter case compares it. */
const folded = (at: string) => at.normalize('NFC').toLowerCase();

/** Whether a path is a folder or a file, or is in it. */
export const isIn = (whole: string, at: string) => !isOutside(folded(whole), folded(at));

/** Whether a text holds a full path as it is written, from the start of the path to the end of a name. */
function holdsPath(given: string, real: string): boolean {
  const text = folded(given);
  const full = folded(real);
  for (let at = text.indexOf(full); at !== -1; at = text.indexOf(full, at + 1)) {
    const before = text[at - 1] ?? '';
    const after = text[at + full.length] ?? '';
    if (!IN_NAME.test(before) && before !== '/' && !IN_NAME.test(after)) {
      return true;
    }
  }
  return false;
}

/** A text with each placeholder of the run filled in, as the run does. */
const filledIn = (text: string, { output, project, grimspec }: RunPlace) =>
  text.replace(RUN_PLACEHOLDER, (written, name: string) => {
    if (name === 'grimspecfolder') {
      return grimspec ?? written;
    }
    if (name === 'projectpath') {
      return project;
    }
    return name === 'outputfolder' ? output : path.join(output, 'file');
  });

/** The part of a path before the first pattern mark: the path, or the folder that it searches. */
function beforePattern(at: string): string {
  const fixed = at.replace(FROM_PATTERN, '');
  return fixed === at ? at : fixed.slice(0, fixed.lastIndexOf('/') + 1);
}

/** Each path that a text can name, from a folder: the text itself, and each word of it. */
const pathsIn = (text: string, from: string, place: RunPlace) =>
  [text, ...text.split(WORD_ENDS)]
    .flatMap((word) => filledIn(word, place).split(REDIRECTS))
    .flatMap((word) => [word, word.replace(SHORT_OPTION, '')])
    .filter((word) => word !== '')
    .map((word) => path.resolve(from, beforePattern(word)));

/** What follows a link. */
export type LinkReader = Pick<FileCalls, 'realpath'>;

/** Where a path leads once its links are followed. The part of it that is not there stays as written. */
export async function realPath(fileSystem: LinkReader, at: string): Promise<string> {
  const above = path.dirname(at);
  try {
    return path.normalize(await fileSystem.realpath(at));
  } catch {
    return above === at ? at : path.join(await realPath(fileSystem, above), path.basename(at));
  }
}

/** Whether two paths lead to one place. */
export async function isSamePlace(fileSystem: LinkReader, one: string, other: string) {
  const [at, there] = [await realPath(fileSystem, one), await realPath(fileSystem, other)];
  return folded(at) === folded(there);
}

/** A path as given, and where its links lead. */
const bothPaths = async (fileSystem: LinkReader, at: string) => [
  ...new Set([path.normalize(at), await realPath(fileSystem, at)]),
];

/** Each of these paths, and where its links lead. */
async function everyPath(fileSystem: LinkReader, paths: readonly string[]): Promise<string[]> {
  const found = new Set<string>();
  for (const at of new Set(paths)) {
    (await bothPaths(fileSystem, at)).forEach((each) => found.add(each));
  }
  return [...found];
}

/** The paths that a run guards, each with where its links lead. */
interface Guarded {
  output: string[];
  project: string[];
  /** The folder of the formats' scripts. */
  scripts: string[];
  /** The folders that the run works in. */
  own: string[];
  /** Of those, the one that takes the compiled files. */
  works: string[];
}

/** The guarded paths of a run, the output itself before its folder. */
const guardedIn = async (
  { output, outputFolder, project, grimspec, folder }: GuardedPlaces,
  fileSystem: FileCalls,
): Promise<Guarded> => ({
  output: await everyPath(
    fileSystem,
    [output, outputFolder].filter((at) => at !== undefined),
  ),
  project: await bothPaths(fileSystem, project),
  scripts: await bothPaths(fileSystem, scriptsIn(grimspec)),
  own: await everyPath(fileSystem, [folder.own, folder.output]),
  works: await bothPaths(fileSystem, folder.output),
});

/** Whether a path is of the run, and not of a real one that is in a folder of the run. */
const isOfRun = (at: string, real: string, { own }: Guarded) =>
  own.some((each) => isIn(each, at) && !(isIn(each, real) && isIn(real, at)));

/** Whether one of these paths is a real one, in it or around it, and not of the run. */
const leadsTo = (paths: readonly string[], real: string, guarded: Guarded) =>
  paths.some((at) => !isOfRun(at, real, guarded) && (isIn(real, at) || isIn(at, real)));

/** Whether a tool that works in one of these folders works in a real one. */
const worksIn = (within: readonly string[], real: string, guarded: Guarded) =>
  within.some((at) => isIn(real, at) && !isOfRun(at, real, guarded));

/** The texts of a node that its tool reads paths from. */
const textsOf = ({ settings }: ToolNode) => [
  ...settings.arguments,
  ...Object.values(settings.environment),
];

/** What says that a node leads to the project's own files, by its texts and its folder. */
async function leads(
  node: ToolNode,
  place: RunPlace,
  guarded: Guarded,
  fileSystem: FileCalls,
): Promise<string[]> {
  const { id, settings } = node;
  const { folder } = settings;
  // The path of the run itself can be in the real output, and can hold a space.
  const texts = textsOf(node).map((text) =>
    guarded.works.reduce((left, works) => left.replaceAll(works, OWN_PLACES.output), text),
  );
  const from = folder ?? place.output;
  const named = await everyPath(
    fileSystem,
    texts.flatMap((text) => pathsIn(text, from, place)),
  );
  const within = await everyPath(fileSystem, folder === undefined ? [] : [folder]);
  const leading = (real: string) =>
    leadsTo(named, real, guarded) ||
    texts.some((text) => holdsPath(text, real)) ||
    worksIn(within, real, guarded);
  const leadsAt = (reals: readonly string[], instead: string) => {
    const real = reals.find(leading);
    return real === undefined
      ? []
      : [
          `"${id}" leads to ${real}. Write ${instead} in its place, or give the node a folder or an argument that is not in or around it.`,
        ];
  };
  const toProject = leadsAt(guarded.project, OWN_PLACES.project);
  const said = [
    ...leadsAt(guarded.output, OWN_PLACES.output),
    // A folder around the project is often around the scripts too, and one sentence is enough.
    ...(toProject.length > 0 ? toProject : leadsAt(guarded.scripts, OWN_PLACES.grimspec)),
  ];
  const around = [...guarded.output, ...guarded.project, ...guarded.scripts].find((real) =>
    within.some((at) => isIn(at, real) && !isOfRun(at, real, guarded)),
  );
  const told =
    (settings.inputs ?? []).length > 0 || texts.some((text) => filledIn(text, place) !== text);
  if (said.length === 0 && around !== undefined && !told) {
    return [
      `"${id}" runs in ${folder}, which is around ${around}, and nothing in it names the copies. Write ${OWN_PLACES.output} in an argument, or give the node an input.`,
    ];
  }
  return said;
}

/**
 * Whether a node of a run in place leads to the project by its folder, its arguments or its
 * environment.
 *
 * @param node - The node.
 * @param place - The project itself, and the real output folder.
 * @param fileSystem - Where they are.
 */
export async function leadsToProject(
  node: ToolNode,
  place: RunPlace,
  fileSystem: FileCalls,
): Promise<boolean> {
  const project = await bothPaths(fileSystem, place.project);
  const guarded = { output: [], project, scripts: [], own: [], works: [] };
  return (await leads(node, place, guarded, fileSystem)).length > 0;
}

/** What says that a file that a node takes or makes is outside the run's output folder. */
function strayFiles({ id, settings }: ToolNode, place: RunPlace): string[] {
  const { inputs = [], output } = settings;
  const made = output === undefined ? [] : 'files' in output ? output.files : [output.artifact];
  return [...inputs.flatMap((source) => ('files' in source ? source.files : [])), ...made]
    .filter((file) =>
      isOutside(place.output, path.resolve(place.output, beforePattern(filledIn(file, place)))),
    )
    .map(
      (file) =>
        `"${id}" takes or makes ${file}, which is outside the output folder. Give a path under the output folder.`,
    );
}

/** What says that a node's command line has a part that only the shell can read. */
const shellFilled = (node: ToolNode) =>
  node.settings.shell &&
  node.settings.arguments.some((text) => SHELL_FILLS.test(text.replace(RUN_PLACEHOLDER, '')))
    ? [
        `"${node.id}" has a ~, a variable or a command in its command line, so its paths can't be checked. Write a full path or a placeholder in its place.`,
      ]
    : [];

/**
 * What says of each node that it leads to the project's own files. Where the run guards a real output,
 * it also says of each file that a node takes or makes outside the output folder of the run. Letter case never tells two paths apart, since a disk can
 * ignore it.
 *
 * @param nodes - The nodes that the run runs a tool for.
 * @param places - The real paths, and where the run works.
 * @param fileSystem - Where they are.
 * @returns A sentence for each fault, with the node and the path. None where the run can start.
 */
export async function realPathFaults(
  nodes: readonly ToolNode[],
  places: GuardedPlaces,
  fileSystem: FileCalls,
): Promise<string[]> {
  const guarded = await guardedIn(places, fileSystem);
  const said: string[] = [];
  for (const node of nodes) {
    said.push(
      ...(places.output === undefined ? [] : strayFiles(node, places.folder)),
      ...shellFilled(node),
      ...(await leads(node, places.folder, guarded, fileSystem)),
    );
  }
  return said;
}

/**
 * Stops on each fault that `realPathFaults` finds.
 *
 * @param nodes - The nodes that the run runs a tool for.
 * @param places - The real paths, and where the run works.
 * @param fileSystem - Where they are.
 * @throws {@link CompileGraphError} When a node leads to one of them, with the node and the path.
 */
export async function refuseRealPaths(
  nodes: readonly ToolNode[],
  places: GuardedPlaces,
  fileSystem: FileCalls,
): Promise<void> {
  const said = await realPathFaults(nodes, places, fileSystem);
  if (said.length > 0) {
    throw new CompileGraphError(
      `The command runs the tools of the compile graph on copies of the project's files, and these nodes can reach the files themselves:\n${said.join('\n')}`,
    );
  }
}

/** The paths that a text of a call can be, from its folder: the whole text, or an option's value. */
const pathsOf = (text: string, from: string) =>
  [text, text.slice(text.indexOf('=') + 1)]
    .filter((each) => each !== '')
    .map((each) => path.resolve(from, each));

/**
 * The tools of a run on copies, each of which stops before it runs on the project's own files.
 *
 * @param tools - What runs a tool.
 * @param places - The real paths, and where the run works.
 * @param fileSystem - Where they are.
 */
export const keptOffRealPaths = <Tools extends Pick<ToolRunner, 'run'>>(
  tools: Tools,
  places: GuardedPlaces,
  fileSystem: FileCalls,
): Tools => ({
  ...tools,
  async run(...given: Parameters<ToolRunner['run']>) {
    await refuseCall(given[0], places, fileSystem);
    return await tools.run(...given);
  },
});

/**
 * Stops before a tool runs on the project's own files, which a tool or a script before it can name
 * in its output artifact.
 *
 * @param call - The run of the tool, with its placeholders filled in.
 * @param places - The real paths, and where the run works.
 * @param fileSystem - Where they are.
 * @throws {@link CompileGraphError} When an argument, an environment value or the folder leads to one
 *   of them.
 */
export async function refuseCall(
  { program, args, place }: ToolCall,
  places: GuardedPlaces,
  fileSystem: FileCalls,
): Promise<void> {
  const guarded = await guardedIn(places, fileSystem);
  const texts = [...argumentsAsRead(args), ...Object.values(place.environment)];
  const named = await everyPath(
    fileSystem,
    texts.flatMap((text) => pathsOf(text, place.folder)),
  );
  const within = await bothPaths(fileSystem, place.folder);
  /** Whether a text holds the real path besides the paths of the run. */
  const holds = (text: string, each: string) =>
    holdsPath(
      guarded.own
        .filter((own) => !isIn(own, each))
        .reduce((left, own) => left.replaceAll(own, ''), text),
      each,
    );
  const real = [...guarded.output, ...guarded.project, ...guarded.scripts].find(
    (each) =>
      leadsTo(named, each, guarded) ||
      texts.some((text) => holds(text, each)) ||
      worksIn(within, each, guarded),
  );
  if (real !== undefined) {
    throw new UnchangedError(
      `${program} was to run on ${real}, which the tools must not change`,
      ' A tool or a script before it named that path.',
    );
  }
}
