/** The words before the tools of a project run, or do not: each tool as it would run, and whose node it is. */
import * as path from 'pathe';
import { AFTER_INGEST, BEFORE_INGEST } from '../graph/levels.ts';
import type { AROUND, OwnTool } from '../run/own-tools.ts';
import { shownText, toolCommands, toolLines } from '../run/tool-lines.ts';
import type { ProjectToAllow } from '../run/made-outside.ts';
import type { NodeToAllow, ToolToAllow } from '../run/tool-gate.ts';
import type { NodeSettings } from '../graph/stage-catalog.ts';

/** What each kind of node is called. */
const KINDS: Record<OwnTool['type'], string> = {
  pre: 'pre-process node',
  step: 'script in the place of a step',
  post: 'post node',
  [BEFORE_INGEST]: 'step of Before ingest',
  [AFTER_INGEST]: 'step of After ingest',
};

/** The line that names a node. */
const nodeLine = ({ id, type }: OwnTool) => `  "${shownText(id)}", ${KINDS[type]}`;

/** The folder that a tool runs in, with where its links lead. */
function folderLines({ place }: ToolToAllow, folder: string | undefined): string[] {
  if (place === undefined) {
    return [`Folder: ${folder ?? 'one for this run only, which the command removes'}`];
  }
  const real = shownText(place.folder);
  return [
    `Folder: ${folder ?? real}`,
    ...(folder === undefined || folder === real ? [] : [`Leads to: ${real}`]),
  ];
}

/** The lines of one tool. */
function toolText(
  tool: ToolToAllow,
  again: boolean,
  formats: ReadonlyMap<string, string>,
): string[] {
  const { commands, files, folder, environment, formatScripts, scripts } = toolLines(tool);
  const facts = [
    ...(again && !tool.allowed ? ['State: new or changed'] : []),
    ...commands.map((command) => `Runs: ${command}`),
    ...formatScripts.flatMap(({ file, id }) => {
      const format = formats.get(id);
      return [
        `Script of a compile format: ${file}`,
        `Format: ${format === undefined ? "none in the project has this script's ID" : shownText(format)}`,
      ];
    }),
    ...files.map((file) => `Takes: ${file}`),
    ...folderLines(tool, folder),
    ...environment.map((variable) => `Environment: ${variable}`),
    ...scripts.flatMap(({ file, real }) => [
      `File in the project: ${file}`,
      ...(real === undefined ? [] : [`Leads to: ${real}`]),
    ]),
  ];
  return [nodeLine(tool), ...facts.map((fact) => `    ${fact}`)];
}

/** What a Make Project node does with a project that is there. */
const WHEN_THERE: Record<NodeSettings<'make-project'>['whenThere'], string> = {
  ingest: 'takes the files into it again',
  'make-again': 'puts a new project in its place',
  stop: 'stops, and changes nothing',
};

/** The lines of one Make Project node. */
function projectText({ id, settings, places, allowed }: ProjectToAllow, again: boolean): string[] {
  const { project, template, whenThere } = settings;
  const facts = [
    ...(again && !allowed ? ['State: new or changed'] : []),
    `Makes: ${shownText(project)}`,
    ...places.filter((each) => each !== project).map((each) => `Leads to: ${shownText(each)}`),
    ...(template === undefined ? [] : [`Template: ${shownText(template)}`]),
    `Where the project is there: ${WHEN_THERE[whenThere]}`,
  ];
  return [`  "${shownText(id)}", Make Project node`, ...facts.map((fact) => `    ${fact}`)];
}

/** The nodes of a question by their kind. */
function byKind(nodes: readonly NodeToAllow[]): {
  tools: ToolToAllow[];
  projects: ProjectToAllow[];
} {
  const projects = nodes.filter((node) => node.type === 'make-project');
  return { tools: nodes.filter((node) => node.type !== 'make-project'), projects };
}

/** What the question is about. */
interface ToolQuestion {
  /** The path of the `.grimspec`. */
  grimspec: string;
  around: (typeof AROUND)[number];
  nodes: readonly NodeToAllow[];
  /** The person said yes to such nodes of the project before, and one changed since. */
  again: boolean;
  /** The name of each compile format of the project, by its ID. */
  formats: ReadonlyMap<string, string>;
}

/** The lines of some nodes, under the line that says what they do. None for no nodes. */
const under = (says: string, lines: readonly string[]) =>
  lines.length === 0 ? [] : [says, ...lines];

/** The nodes that the question is about, with what a yes lets them do. */
export function toolsAsked({ grimspec, around, nodes, again, formats }: ToolQuestion): string {
  const name = shownText(path.basename(grimspec));
  const { tools, projects } = byKind(nodes);
  const madeAgain = again && projects.some(({ allowed }) => !allowed);
  const ranAgain = again && (!madeAgain || tools.some(({ allowed }) => !allowed));
  return [
    ...(ranAgain ? [`The tools of ${name} changed, or the folder that they run in.`] : []),
    ...(madeAgain ? [`The projects that ${name} makes outside its folder changed.`] : []),
    ...under(
      `The ${around} of ${name} runs these tools on this computer, with your access to its files:`,
      tools.flatMap((tool) => toolText(tool, again, formats)),
    ),
    ...under(
      `The ${around} of ${name} makes or changes these projects, outside its own folder and repository:`,
      projects.flatMap((project) => projectText(project, again)),
    ),
    projects.length === 0
      ? 'A yes holds on this computer until one of these tools changes.'
      : 'A yes holds on this computer until one of these nodes changes.',
  ].join('\n');
}

/** The question itself. */
export function letThem(nodes: readonly NodeToAllow[]): string {
  const { tools, projects } = byKind(nodes);
  if (projects.length === 0) {
    return 'Let these tools run?';
  }
  return tools.length === 0
    ? 'Let these projects be made?'
    : 'Let these tools run, and these projects be made?';
}

/** An option that makes a command a trial, which writes nothing and runs no tool. */
export type TrialOption = '--dry-run' | '--check';

/**
 * What a trial says of the tools that it left out.
 *
 * @param option - The option that makes the command a trial.
 * @param tools - The tools, one or more.
 * @param unknown - What of the result is not known without them, as sentences.
 */
export function leftOutText(
  option: TrialOption,
  tools: readonly OwnTool[],
  unknown: string,
): string {
  const lines = tools.flatMap((tool) => [
    nodeLine(tool),
    ...toolCommands(tool.settings).map((command) => `    Left out: ${command}`),
  ]);
  return [
    `With ${option}, the command runs no tool of the project. It left out:`,
    ...lines,
    unknown,
  ].join('\n');
}
