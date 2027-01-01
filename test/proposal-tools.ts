/** What a test gives the calls on proposals: a save in memory, and the words that GrimSpec says. */
import {
  addMissingStyles,
  applyEdits,
  listFormats,
  paragraphEdits,
  projectDocuments,
  readParagraphs,
  saveProject,
  styleRoles,
} from 'scriv-tools';
import type { DocumentText, Project, WrittenParagraph } from 'scriv-tools';
import { removeIn, writeIn } from '../src/grimspec/file-steps.ts';
import type { OpenProject, ProposalTools } from '../src/proposal/open-project.ts';
import type { FileWords, ProposalToolWords } from '../src/proposal/words.ts';

/** A sentence's verb, for a file or for more than one. */
const verb = ({ plural }: FileWords, one: string, more: string) => (plural ? more : one);

const WORDS: ProposalToolWords = {
  quoted: ({ title }) => `“${title}”`,
  changedSince: 'The files changed since the look read them.',
  change: {
    title: 'Title',
    label: 'Label',
    status: 'Status',
    includeInCompile: 'Include in Compile',
    sectionType: 'Section type',
    customMetadata: 'Custom metadata',
    keywords: 'Keywords',
    notes: 'Notes',
    synopsis: 'Synopsis',
    noLabel: 'No Label',
    noStatus: 'No Status',
    yes: 'Yes',
    no: 'No',
    byStructure: 'By structure',
    none: '(none)',
    top: 'Top of the binder',
    moved: 'Moved',
    movedToTrash: 'Moved to the Trash',
    removed: 'Removed',
    reordered: ({ was, now }) => `Moved among the items beside it: Place ${was} → Place ${now}`,
  },
  section: {
    styles: 'Styles',
    compile: 'Compile settings',
    formats: 'Compile formats',
    settings: 'Project settings',
  },
  check: {
    theProject: 'The project',
    selection: 'The compile group is Current Selection.',
    filterSelection: 'The filter takes Documents in Current Selection.',
    warns: ({ message }) => `The compile warns: ${message}`,
    stops: ({ reason }) => `The compile stops: ${reason}`,
    linkDocument: ({ item }) => `${item} links to a document that is not in the project.`,
    linkComment: ({ item }) => `${item} links to a comment that it does not hold.`,
    bookmark: ({ whose }) => `${whose} has a bookmark to a document that is not in the project.`,
    placeholder: ({ item, placeholder }) => `${item} loses the placeholder ${placeholder}.`,
  },
  patch: {
    binary: "This proposal changes a file that isn't text, which GrimSpec can't read.",
    outsideFiles: 'This proposal changes files outside this project.',
    damaged: "This proposal leaves the project damaged, so GrimSpec can't show it.",
    notAPatch: "This file isn't a patch GrimSpec can read.",
    outside: ({ path, folder }) => `The patch changes ${path}, which is outside ${folder}.`,
    changed: (file) =>
      `This proposal no longer fits: ${file.file} ${verb(file, 'has', 'have')} changed since someone made this proposal.`,
    missing: (file) =>
      `This proposal no longer fits: ${file.file} ${verb(file, 'is', 'are')} no longer in the project.`,
    binder: 'the binder',
    settings: "the project's settings",
    aDocument: 'a document',
    notesOf: ({ named }) => `the notes of ${named}`,
    synopsisOf: ({ named }) => `the synopsis of ${named}`,
  },
};

/** A document's paragraphs, with nothing of the reader's own on them. */
export const paragraphsOf = (project: Project, document: DocumentText): WrittenParagraph[] =>
  readParagraphs(project, document, { placeholders: true, layouts: true }).map(
    ({ paragraph: _place, ...paragraph }) => paragraph,
  );

/** A copy of the project with a document's paragraphs as given, and the document. */
async function documentWith({ project }: OpenProject, id: string, after: WrittenParagraph[]) {
  const { promises: documents } = projectDocuments(project.dir, project.files);
  const document = await documents.text(id);
  const trial = { ...project, styles: [...project.styles] };
  const before = readParagraphs(project, document, { placeholders: true, layouts: true });
  const edits = paragraphEdits(id, before, after);
  const named = after.flatMap(({ style, text }) =>
    [style, ...text.map((piece) => piece.style)].filter((each) => each !== undefined),
  );
  addMissingStyles(trial, named, styleRoles(project));
  const changed = await applyEdits(trial, documents, edits);
  return { trial, changed, content: changed.get(id)?.content ?? document };
}

/** Makes the project hold just the fields given, so a setting that they leave out goes. */
function holdOnly(project: Project, fields: Project) {
  for (const key of Object.keys(project).filter((each) => !(each in fields))) {
    Reflect.deleteProperty(project, key);
  }
  Object.assign(project, fields);
}

export const PROPOSAL_TOOLS: ProposalTools = {
  words: WORDS,
  writeFile: writeIn,
  removeFile: removeIn,
  pause: () => Promise.resolve(),
  isStopped: () => false,
  readable: (_open, files) => files,
  documentsOf: ({ documentsOver }, files) => documentsOver(files),
  versionOpen: (open, { project, files, documents }) => ({
    ...open,
    project,
    files,
    documents,
    documentsOver: documents.over,
  }),
  linkedImages: () => ({}),
  async compileRequest(project) {
    const [format] = await listFormats(project);
    return format && { format: format.file };
  },
  withOutsideFiles: (model) => model,
  warned: (warnings) => Promise.resolve(warnings),
  async save({ project }, changed, changes) {
    const was = { ...project };
    holdOnly(project, changed);
    try {
      await saveProject(project, changes);
    } catch (refused) {
      holdOnly(project, was);
      throw refused;
    }
  },
  async saveParagraphs(open, id, paragraphs) {
    const { trial, changed } = await documentWith(open, id, paragraphs);
    await PROPOSAL_TOOLS.save(open, trial, { documents: changed });
  },
  textWith: async (open, id, paragraphs) => (await documentWith(open, id, paragraphs)).content,
  paragraphsOf,
};
