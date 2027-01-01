/**
 * The run of a Make Project node: it makes a Scrivener project from the Markdown files that the node
 * takes, by scriv-tools' ingest and its rules. The project is new, or one that is there already. A
 * new project is whole in memory before the run writes any of it.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import {
  addCustomField,
  classifyFolder,
  createFromTemplate,
  draftFolder,
  ingestByRules,
  heldNames,
  isThere,
  landingLevels,
  isMarkdownFile,
  memoryFiles,
  nameBeside,
  newProjectLike,
  openProject,
  orderedSteps,
  readModel,
  readTemplate,
  saveProject,
  scrivenerMayHaveIt,
  scrivxLast,
  stepOutput,
  styleRoles,
  TARGET_FILE_TITLE,
  targetFileField,
  withEdits,
  withMarkdownStyle,
} from 'scriv-tools';
import type {
  ClassifyRules,
  FileStep,
  IngestedByRules,
  ProjectChanges,
  Project,
  ReadingAnswers,
  SaveResult,
  StepOutput,
} from 'scriv-tools';
import type { NodeSettings } from '../graph/stage-catalog.ts';
import { SUCCESS_EXIT_CODE } from '../graph/branches.ts';
import type { WrittenPlace } from '../left-files/written-record.ts';
import type { ScriptRun } from './chain-path.ts';
import {
  isAsMade,
  keepMade,
  madePlace,
  NOT_THEIRS,
  refuseChanged,
  theirChanges,
} from './changed-project.ts';
import type { TheirChanges } from './changed-project.ts';
import {
  inPlace,
  keepStyle,
  madeAt,
  movesIn,
  refuseLeaving,
  refuseSource,
  styleKept,
  styleTaken,
} from './made-place.ts';
import type { FilesStyle, MadeRun } from './made-place.ts';
import { placed, refuseLink, unkeptMade } from './move-made.ts';
import { refuseOpen } from './open-places.ts';
import { readPlaces } from './read-places.ts';
import type { ReadPlaces } from './read-places.ts';
import { writeNew } from './write-new-project.ts';

/** What a run of a Make Project node needs. */
export interface MakeProjectInput extends Pick<ProjectChanges, 'looksOutside'> {
  /** The node's settings. */
  settings: NodeSettings<'make-project'>;
  /** The full path of each file that the node takes, as `postInputFiles` gives them. */
  files: readonly string[];
  /** The output folder, which the path of each file in the new project starts from. */
  outputFolder: string;
  /** The project that the compile reads. The run changes nothing in it. */
  source: Project;
  /** The `.grimspec` that holds or tracks that project, which keeps the record of what the node wrote. */
  grimspec: string | undefined;
  /** Where the files are, and where the project goes. */
  fileSystem: FileCalls;
  /**
   * The reading that a person chose for each place of a file that reads in two ways, by the place's
   * ID. A place whose readings conflict stops the run without one.
   */
  readings?: ReadingAnswers;
  /** The machine that makes a new project, by the name that Scrivener gives it. */
  device: string;
}

/** A run, with the place of the project that it makes. */
type MakeRun = MakeProjectInput & MadeRun;

/** The run of a Make Project node, with its output artifact, and what it says of its work. */
export interface MadeProject extends ScriptRun {
  /** The files of the project that the run wrote and removed, and its warnings. */
  artifact: StepOutput;
  /** What the run did, in lines for a person. */
  said: string[];
  /** The ID of each of the input's readings whose place is in a file that the node takes. */
  placesRead: string[];
}

/** The exit code of a run that left out a change to a file. */
export const LEFT_OUT_EXIT_CODE = 1;

/** The end of the name of the folder in memory that holds the files that come in. */
const IN_MEMORY = 'markdown';

/** Each Markdown and MDX file that the node takes, by its path under the output folder. */
function markdownIn({ files, outputFolder }: MakeProjectInput): [inside: string, file: string][] {
  const markdown = files.filter(isMarkdownFile);
  if (markdown.length === 0) {
    throw new Error(
      'The Make Project node takes no Markdown or MDX file, so it has nothing to make a project from.',
    );
  }
  return markdown.map((file) => {
    const inside = path.relative(outputFolder, file);
    if (inside.startsWith('../') || path.isAbsolute(inside)) {
      throw new Error(
        `${file} is not in the output folder ${outputFolder}, so it has no path to keep in the project.`,
      );
    }
    return [inside, file];
  });
}

/**
 * The ID of the custom field that keeps the path of each file: the one that the settings name, or
 * the project's TargetFile field. It stops where the project does not have it.
 */
function pathField(project: Project, named: string | undefined): string {
  if (named !== undefined && !project.customFields.some(({ id }) => id === named)) {
    throw new Error(
      `${project.dir} has no custom field with the ID "${named}", which the node's settings name to keep the path of each file. Add the field to the project, or name another field in the node's settings.`,
    );
  }
  const field = named ?? targetFileField(project);
  if (field === undefined) {
    throw new Error(
      `${project.dir} has no TargetFile field to keep the path of each file. Add a custom field of the Text type with the title TargetFile, or name another field in the node's settings.`,
    );
  }
  return field;
}

/** Stops on each rule that gives a section type or a style that the project does not have. */
function refuseLacking({ dir, sectionTypes, styles }: Project, rules: ClassifyRules): void {
  const types = new Set(sectionTypes.definitions.map(({ id }) => id));
  const names = new Set(styles.map(({ name }) => name));
  const lacking = Object.entries(rules).flatMap(([id, rule]) => {
    if (rule.match === 'prefix') {
      return names.has(rule.style) ? [] : [`The rule "${id}" gives the style "${rule.style}"`];
    }
    return types.has(rule.sectionType)
      ? []
      : [`The rule "${id}" gives the section type ${rule.sectionType}`];
  });
  if (lacking.length > 0) {
    throw new Error(
      lacking
        .map((gives) => `${gives}, which ${dir} does not have. Choose another for the rule.`)
        .join('\n'),
    );
  }
}

/** What the save of the files did, and what the ingest says of them. */
interface TakenIn {
  saved: SaveResult;
  ingested: IngestedByRules;
  /** What became of the readings that the run is given. */
  read: ReadPlaces;
  /** What something else changed in the project that takes the files in. */
  theirs: TheirChanges;
  /** What becomes of the style of the files' lists and tables. */
  filesStyle: FilesStyle;
}

/**
 * Takes the node's files into a project by the node's rules, and saves the project where it came
 * from. The files come into a folder of their own in memory, so no other Markdown file comes with
 * them.
 *
 * @param theirsIn - Gives what something else changed in the project, right before the save.
 * @param asMade - Whether the project moves into a `.grimspec` as the node made it.
 */
async function takeIn(
  project: Project,
  input: MakeRun,
  theirsIn: (ingested: IngestedByRules) => Promise<TheirChanges> = async () => NOT_THEIRS,
  asMade = false,
): Promise<TakenIn> {
  const { ingest } = input.settings;
  const root = path.join(path.dirname(project.dir), nameBeside(project.dir, IN_MEMORY));
  for (const [inside, file] of markdownIn(input)) {
    project.files.takeIn(path.join(root, inside), await input.fileSystem.readFile(file));
  }
  const filesStyle = await styleTaken(project, input, root, asMade);
  const read = withMarkdownStyle(
    await readModel(project),
    filesStyle.style ?? (await styleKept(input)),
  );
  const model = { ...read, order: { steps: orderedSteps(read), source: ingest } };
  const field = pathField(project, ingest.field);
  refuseLacking(project, ingest.rules);
  const roles = styleRoles(project, ingest.mapping);
  const { readings: answers = new Map() } = input;
  const held = await heldNames({ model }, field);
  const landsAt = landingLevels(model, draftFolder(project), field, held);
  const classification = await classifyFolder(model, root, roles, { landsAt, answers });
  const given = readPlaces(classification, answers, held);
  const classified = { classification, model, held };
  const ingested = await ingestByRules(model, draftFolder(project), root, classified, roles, field);
  const { problems, documents, edits, formats } = ingested;
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }
  refuseOpen(project.dir, ingested);
  const theirs = await theirsIn(ingested);
  const saved = await saveProject(project, {
    documents: await withEdits(model, documents, edits),
    ...(formats ? { formats } : {}),
    looksOutside: input.looksOutside,
  });
  return { saved, ingested, read: given, theirs, filesStyle };
}

/**
 * A new project in memory, with nothing in its Draft: from the node's template, or like the project
 * that the compile reads.
 */
async function newProject({
  settings: { template },
  made: { scriv },
  source,
  fileSystem,
  device,
}: MakeRun): Promise<Project> {
  const parent = path.dirname(scriv);
  const name = path.basename(scriv, path.extname(scriv));
  if (template === undefined) {
    return newProjectLike(source, parent, name, device);
  }
  const read = await readTemplate(template, fileSystem);
  const { fileSystem: _, ...created } = await createFromTemplate(
    parent,
    name,
    read,
    { device },
    memoryFiles().promises,
  );
  draftFolder(created).children = [];
  return created;
}

/**
 * Opens the project that is there, for the run to change. Scrivener keeps an open project in memory
 * and could save over the change, so a project that it has open stops the run.
 */
async function openThere(dir: string, fileSystem: FileCalls): Promise<Project> {
  const project = await openProject(dir, fileSystem);
  if (await scrivenerMayHaveIt(project)) {
    throw new Error(
      `Scrivener has ${dir} open, so the node can't change it. Close the project in Scrivener first.`,
    );
  }
  return project;
}

/** Takes the node's files into the project that is there. */
async function takeAgain(input: MakeRun, place: WrittenPlace | undefined): Promise<TakenIn> {
  const { made, fileSystem } = input;
  const project = await openThere(made.scriv, fileSystem);
  const asMade = movesIn(made) && (await isAsMade(project, place, fileSystem));
  return await takeIn(
    project,
    input,
    (ingested) => theirChanges(project, ingested, place, fileSystem),
    asMade,
  );
}

/** Makes a new project from the node's files, in the place of the one that is there, if one is. */
async function makeNew(
  input: MakeRun,
  replaces: boolean,
  place: WrittenPlace | undefined,
): Promise<TakenIn> {
  const { fileSystem } = input;
  const project = await newProject(input);
  const { dir } = project;
  const there = replaces ? await openThere(dir, fileSystem) : undefined;
  if (there !== undefined) {
    await refuseChanged(there, place, fileSystem);
  }
  const before = [...(there?.files.stamps().keys() ?? [])];
  if (input.settings.ingest.field === undefined && targetFileField(project) === undefined) {
    addCustomField(project, TARGET_FILE_TITLE);
  }
  const taken = await takeIn(project, input);
  const held = [...project.files.all()].filter(([file]) => file.startsWith(`${dir}/`));
  const files = scrivxLast(held);
  const steps = files.map(([file, bytes]): FileStep => ({ kind: 'write', file, bytes }));
  if (replaces) {
    // A person can change the project while the files come in.
    await refuseChanged(await openThere(dir, fileSystem), place, fileSystem);
  }
  await writeNew(fileSystem, dir, steps, replaces);
  const written = files.map(([file]) => file);
  const removed = before.filter((file) => !written.includes(file));
  return { ...taken, saved: { ...taken.saved, written, removed } };
}

/** What the person should know of the run: the save's warnings, then the ingest's. */
function warningsOf({
  saved,
  ingested: { rawStyle, tagStyle, titles, leftOut },
  theirs,
}: TakenIn): string[] {
  const styles = [rawStyle, tagStyle].flatMap((added) =>
    added
      ? [
          `The node adds the style "${added.style}" to the compile format "${added.format}", which writes its text as it stands.`,
        ]
      : [],
  );
  return [
    ...saved.warnings,
    ...styles,
    ...theirs.said,
    ...titles.map(
      ({ item, was, now }) => `The title of [${item}] changes from "${was}" to "${now}".`,
    ),
    ...leftOut,
  ];
}

/** What to say where the project does not take the style of the files. */
const styleStaysOut = (project: string): string =>
  `The files write lists or tables in another way than ${project} does. Its Draft had text already, so it does not take their style.`;

/**
 * Runs a Make Project node: makes a Scrivener project from the Markdown files that the node takes.
 *
 * A new project starts from the node's template, without the documents of its Draft. With none, it
 * takes the styles, the section types, the custom fields and the compile format of the project that
 * the compile reads. The files then come in the Draft by the node's own rules. The run stops on a
 * rule whose section type or style the project does not have, and on a field that it does not have.
 * A place that reads in two ways with no reading chosen stops it too. Each file keeps its path under
 * the output folder, so a later run finds its item again. A project that is there takes the files in
 * again, goes for a new one, or stops the run, as the node's settings say. A project in a `.grimspec`
 * takes the style of the files' lists and tables, as an ingest does. A `.scriv` alone has no place for
 * it. For a `.grimspec` that is not there, a `.scriv` of its name beside it is the project, and the run
 * moves it in. A new project never takes the place of one that something else changed since the node
 * made it. Where a file takes the place of a text that something else changed, the run names the item.
 *
 * @param input - The node's settings and files, the project that the compile reads, and the file
 *   system.
 * @returns The run: exit code 0, or 1 where a change to a file did not come in, with the output
 *   artifact and what the run says.
 * @throws Error What stops the run, such as a file that no rule can take in. The run then writes
 *   nothing.
 *
 * @example
 * ```ts
 * const { exitCode, artifact } = await makeProject({
 *   settings,
 *   files: postInputFiles(settings.inputs, sources),
 *   outputFolder: sources.outputFolder,
 *   source: await openProject('Book.grimspec/Book.scriv'),
 *   grimspec: 'Book.grimspec',
 *   fileSystem: disk,
 *   device: await machineDevice(),
 * });
 * ```
 */
export async function makeProject(input: MakeProjectInput): Promise<MadeProject> {
  const { settings, fileSystem } = input;
  const { project, whenThere } = settings;
  const made = await madeAt(project, fileSystem);
  const run: MakeRun = { ...input, made };
  const there = await isThere(fileSystem, made.scriv);
  const moves = movesIn(made);
  if (there) {
    await refuseSource(run);
  }
  if (moves) {
    await refuseLink(run);
  }
  if (there && whenThere === 'stop') {
    throw new Error(
      `${moves ? made.scriv : project} is there already, and the node's settings say to stop. Move the project, or choose what else the node does when it is there.`,
    );
  }
  const place = await madePlace(input.source, input.grimspec, made.scriv, fileSystem);
  await refuseLeaving(run, place);
  const taken = await inPlace(run, () =>
    there && whenThere === 'ingest' ? takeAgain(run, place) : makeNew(run, there, place),
  );
  const { saved, ingested, read, filesStyle } = taken;
  const unkept = place && (await keepMade(place, saved, taken.theirs.isTheirs).catch(unkeptMade));
  const now = await placed(run, saved, place);
  const styleFiles = await keepStyle({ ...run, made: now.made }, filesStyle.style);
  const warnings = [
    ...warningsOf(taken),
    ...(filesStyle.staysOut ? [styleStaysOut(project)] : []),
    ...(unkept === undefined ? [] : [unkept]),
  ];
  const { newItems, changedItems, standing, linksOut, commentsMoved, leftOut, writtenOtherwise } =
    ingested;
  return {
    exitCode: leftOut.length > 0 ? LEFT_OUT_EXIT_CODE : SUCCESS_EXIT_CODE,
    artifact: stepOutput({
      written: [...styleFiles, ...now.written],
      removed: now.removed,
      warnings: warnings.map((message) => ({ message })),
    }),
    said: [
      `The node makes ${newItems} new ${newItems === 1 ? 'item' : 'items'} in ${project}, and changes ${changedItems}.`,
      ...now.said,
      ...standing,
      ...linksOut,
      ...ingested.linksPlain,
      ...commentsMoved,
      ...writtenOtherwise,
      ...read.decided,
      ...warnings,
    ],
    placesRead: read.placesRead,
  };
}
