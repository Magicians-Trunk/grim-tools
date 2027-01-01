/**
 * A change to a compiled file of the fixture, brought back by scriv-tools' uncompile, all in memory.
 * It holds what a box says of its step to what becomes of the edit.
 */
import {
  compileModel,
  readFormatDesign,
  readDocumentText,
  readFormatFile,
  readModel,
  readParagraphs,
  runSteps,
  setCompileChoices,
  setFormatDesign,
  STEP_STATE_VERSION,
  stateDocument,
  textBytes,
  uncompile,
  writeFormat,
} from 'scriv-tools';
import type {
  ChangeSet,
  CompileChoicesChange,
  DocumentText,
  FormatDesign,
  LayoutDesign,
  Project,
} from 'scriv-tools';
import type { Runs } from '../src/compile/chain-path.ts';
import type { CompileGraph } from '../src/graph/compile-graph.ts';
import { nodesRunBack } from '../src/graph/node-runs-back.ts';
import type { NodeRunsBack } from '../src/graph/no-way-back.ts';
import { scrivenerGraph } from '../src/graph/scrivener-graph.ts';
import { inGrimSpec } from '../src/grimspec/grimspec-project.ts';
import type { GrimSpecModel } from '../src/grimspec/grimspec-project.ts';
import { modelWithPage, ordered } from './fixture-project.ts';

/** The one file that the fixture compiles to. */
const OUTPUT = 'out.md';

/** What a project of the fixture has of its own. */
export interface Made {
  /** The RTF of the page Intro, with the styles that it names, by their IDs. */
  page?: string;
  styles?: readonly string[];
  /** More files of the page's own, by their names in its folder, such as its synopsis. */
  files?: Readonly<Record<string, string>>;
  /** Changes to the format, and to the layout of its pages, which writes the text alone. */
  format?: Partial<FormatDesign>;
  layout?: Partial<LayoutDesign>;
  /** Changes to the compile's choices. */
  choices?: CompileChoicesChange;
  /** Changes to the compile graph. */
  graph?: (graph: CompileGraph) => CompileGraph;
  /** What a tool that runs after the compile makes of its file. */
  tool?: (text: string) => string;
  /** A script in this step's place, which prints the state after another step of the compile. */
  script?: { step: string; prints: string };
}

/** A layout's sample of a part, with no formatting. */
const sample = () => ({ document: readDocumentText(String.raw`{\rtf1\ansi Text}`) });

/** The fixture with these changes, whose pages compile to one file. */
async function made(given: Made) {
  const { page = 'Plain words', styles, files, format, layout, choices } = given;
  const { project, format: compiled } = await modelWithPage(page, styles, files);
  project.customFields = [];
  const found = await readFormatFile(compiled.file, project.files.promises);
  const plain = { prefix: '', suffix: '' };
  const layouts = readFormatDesign(found).layouts.map((each) =>
    each.id === 'L-TEXT' ? { ...each, ...plain, ...layout } : { ...each, ...plain },
  );
  if (layout?.partStyles !== undefined) {
    // A style goes on a layout's sample of a part, and the fixture's layout has none.
    const own = found.model.sectionLayouts.find(({ id }) => id === 'L-TEXT')!;
    own.formatting = {
      override: false,
      title: sample(),
      titlePrefix: sample(),
      titleSuffix: sample(),
      text: sample(),
    };
  }
  await setFormatDesign(project, found, { removeSmartPunctuation: false, layouts, ...format });
  await project.files.writeAll([[compiled.file, textBytes(writeFormat(found))]]);
  await setCompileChoices(project, { metadata: [], ...choices });
  return inGrimSpec(await readModel(project), undefined);
}

/** What the script of a project printed, by its step's ID. */
async function printed({ script, ...given }: Made): Promise<Runs> {
  if (script === undefined) {
    return new Map();
  }
  const model = await made(given);
  const runs = await runSteps(ordered(model, await scrivenerGraph(model)), {});
  const { state } = runs.find(({ id }) => id === script.prints)!;
  return new Map([[script.step, { version: STEP_STATE_VERSION, state: stateDocument(state) }]]);
}

/** What became of an edit, beside what each box said. */
export interface Edited {
  /** The compiled file before the edit. */
  compiled: string;
  /** Why each change stays out, or none for one that comes back. */
  changes: string[][];
  set: ChangeSet;
  /** The text of the page with the edit in it, a line for each paragraph, or none where it stays. */
  page: string | undefined;
  /** What each box says, by its ID. */
  back: Map<string, NodeRunsBack>;
}

/** The words of a document, a line for each paragraph. */
const wordsOf = (project: Project, document: DocumentText) =>
  readParagraphs(project, document)
    .map(({ text }) => text.map((run) => ('text' in run ? run.text : '')).join(''))
    .join('\n');

/** Edits the compiled file of a project, and brings the edit back. */
export async function edited(given: Made, edit: (text: string) => string): Promise<Edited> {
  const { graph: change = (graph: CompileGraph) => graph, tool = (text: string) => text } = given;
  const runs = await printed(given);
  const inOrder = async (): Promise<[GrimSpecModel, CompileGraph]> => {
    const model = await made(given);
    const graph = change(await scrivenerGraph(model));
    return [ordered(model, graph, runs), graph];
  };
  const [committed, graph] = await inOrder();
  const [project] = await inOrder();
  const compiled = tool(await compileModel(committed));
  const text = edit(compiled);
  if (text === compiled) {
    throw new Error(`The edit changes nothing of:\n${compiled}`);
  }
  const set = await uncompile({
    committed,
    project,
    output: OUTPUT,
    read: async () => text,
    base: () => compiled,
  });
  const page = set.items.find(
    ({ item, text: back }) => item === 'INTRO' && back !== undefined,
  )?.text;
  return {
    compiled,
    page: page && wordsOf(project.project, page.document),
    changes: set.files.flatMap(({ changes }) =>
      changes.map(({ noMapBack = [] }) => noMapBack.map(({ reason }) => reason)),
    ),
    set,
    back: nodesRunBack(graph),
  };
}
