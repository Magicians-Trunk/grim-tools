/** Projects in memory that a test holds open and changes, for the calls on their proposals. */
import {
  addCustomField,
  addItem,
  addProjectStyle,
  applyEdits,
  canDrop,
  changeItem,
  createProject,
  deleteFormat,
  deleteItem,
  draftFolder,
  findItem,
  indexBinder,
  keptDocuments,
  listFormats,
  memoryFiles,
  moveItem,
  NEW_PROJECT_FORMAT,
  newComment,
  newLayoutDesign,
  newStyleDesign,
  openInMemory,
  placeAt,
  projectDocuments,
  saveProject,
  setFormatChoices,
  setFormatDesign,
  setSectionTypes,
  trashItem,
} from 'scriv-tools';
import type {
  BinderItemType,
  BinderPlace,
  BinderZone,
  Inline,
  ItemDetailsChange,
  MemoryFiles,
  Project,
  ProjectChanges,
  WrittenParagraph,
} from 'scriv-tools';
import * as path from 'node:path';
import type { OpenProject } from '../src/proposal/open-project.ts';
import { besideProject, inWindow } from '../src/grimspec/kept-files.ts';
import { paragraphsOf, PROPOSAL_TOOLS } from './proposal-tools.ts';

/** The ID the project gave the item that was asked for under a key. */
export type ItemId<Key extends string> = (key: Key) => string;

/** An item of a test's project. */
export interface TestItem<Key extends string = string> {
  /** What the item's ID is given back under. */
  key?: Key;
  title?: string;
  type?: Extract<BinderItemType, 'Text' | 'Folder'>;
  /** Its text, a paragraph to a line; its paragraphs; or those made from other items' IDs, as a link is. */
  text?: string | WrittenParagraph[] | ((id: ItemId<Key>) => WrittenParagraph[]);
  synopsis?: string;
  notes?: string;
  /** Custom metadata values, by field ID. */
  custom?: Record<string, string>;
  children?: TestItem<Key>[];
}

/** Opens the project in a folder of the files. */
export async function openProject(files: MemoryFiles, dir: string): Promise<OpenProject> {
  const project = {
    ...(await openInMemory(dir, files)),
    grimspec: inWindow(dir, besideProject('')),
  };
  const documents = keptDocuments(dir, files);
  return {
    project,
    files,
    documents,
    documentsOver: documents.over,
    proposals: PROPOSAL_TOOLS,
  };
}

/** Saves what a test changed in the project where it stands. */
export async function saveOpen({ project }: OpenProject, changes?: ProjectChanges): Promise<void> {
  await saveProject(project, changes);
}

/** An item of the project's binder. */
const itemOf = ({ project }: OpenProject, id: string) => findItem(indexBinder(project.binder), id);

/** A document's paragraphs, as a person edits them. */
export const openDocument = async (
  { project, documents }: OpenProject,
  id: string,
): Promise<WrittenParagraph[]> => paragraphsOf(project, await documents.promises.text(id));

export const saveParagraphs = (
  open: OpenProject,
  id: string,
  paragraphs: WrittenParagraph[],
): Promise<void> => PROPOSAL_TOOLS.saveParagraphs(open, id, paragraphs);

/** Sets details of an item, as the inspector does. */
export async function saveDetails(
  open: OpenProject,
  id: string,
  changed: ItemDetailsChange,
): Promise<void> {
  const { project } = open;
  const { promises } = projectDocuments(project.dir, project.files);
  const documents = await changeItem(project, promises, itemOf(open, id), changed);
  await saveOpen(open, { documents: new Map([[id, documents]]) });
}

/** Where a new item goes: into a folder that takes it, after any other item, or last in the Draft. */
function placeOfNew(open: OpenProject, type: 'Text' | 'Folder', after?: string): BinderPlace {
  if (after === undefined) {
    return { parent: draftFolder(open.project) };
  }
  const beside = itemOf(open, after);
  const isInto = type === 'Text' && beside.type === 'Folder';
  return placeAt(open.project, beside, isInto ? 'into' : 'after');
}

async function addNew(open: OpenProject, type: 'Text' | 'Folder', after?: string) {
  const { id } = addItem(open.project, type, undefined, placeOfNew(open, type, after));
  await saveOpen(open);
  return id;
}

/** Adds a text, and gives back its ID. */
export const addDocument = (open: OpenProject, after?: string) => addNew(open, 'Text', after);

/** Adds a folder, and gives back its ID. */
export const addFolder = (open: OpenProject, after?: string) => addNew(open, 'Folder', after);

/** Drops an item before, after or into another one. */
export async function dropItem(
  open: OpenProject,
  id: string,
  on: string,
  zone: BinderZone,
): Promise<void> {
  const { project } = open;
  const [item, target] = [itemOf(open, id), itemOf(open, on)];
  if (!canDrop(project.binder, item, target, zone)) {
    throw new Error('A test drops an item where it can not go.');
  }
  moveItem(project, item, placeAt(project, target, zone, item));
  await saveOpen(open);
}

export async function trashDocument(open: OpenProject, id: string): Promise<void> {
  trashItem(open.project, itemOf(open, id));
  await saveOpen(open);
}

export async function deleteDocument(open: OpenProject, id: string): Promise<void> {
  deleteItem(open.project, itemOf(open, id));
  await saveOpen(open);
}

/** Gives a new project the section types, styles and compile format that the tests go by. */
async function furnish(project: Project) {
  addCustomField(project, 'TargetFile');
  const formats = await listFormats(project);
  const format = formats.find(({ name }) => name === NEW_PROJECT_FORMAT)!;
  for (const other of formats.filter(({ id }) => id !== format.id)) {
    await deleteFormat(project, other);
  }
  setSectionTypes(project, {
    definitions: [
      { id: 'T-HEADING', name: 'Heading' },
      { id: 'T-SECTION', name: 'Section' },
    ],
    levels: { folders: ['T-HEADING'], containers: ['T-SECTION'], files: ['T-SECTION'] },
  });
  const codeSpan = newStyleDesign('Code Span', 'Char');
  const codeBlock = newStyleDesign('Code Block', 'Para+Char');
  const blockQuote = newStyleDesign('Block Quote', 'Para');
  const styles = [
    { ...newStyleDesign('Heading 1', 'Para+Char'), prefix: '# ' },
    codeSpan,
    { ...codeBlock, rawMarkup: true, prefix: '```', suffix: '```' },
    blockQuote,
    { ...newStyleDesign('Marked', 'Para'), paraPrefix: '| ' },
  ];
  project.styles = [];
  for (const { name, type } of styles) {
    addProjectStyle(project, name, type);
  }
  addProjectStyle(project, 'Bullet List', 'Para');
  await setFormatDesign(project, format, {
    name: 'Fixture Format',
    layouts: [
      {
        ...newLayoutDesign('Heading'),
        id: 'L-HEADING',
        titles: false,
        prefix: '[<$title>]\n',
      },
      {
        ...newLayoutDesign('Text Section'),
        id: 'L-TEXT',
        titles: false,
        prefix: '::: {file="<$custom:TargetFile>"}\n\n',
        suffix: '\n\n:::',
      },
    ],
    styles,
    codeSpanStyle: codeSpan.id,
    codeBlockStyle: codeBlock.id,
    blockQuoteStyle: blockQuote.id,
  });
  setFormatChoices(project, format, {
    layouts: { 'T-HEADING': 'L-HEADING', 'T-SECTION': 'L-TEXT' },
  });
  await saveProject(project, {
    formats: [format],
    removedFormats: formats.filter(({ id }) => id !== format.id),
  });
}

/** A line of text to a paragraph. */
const lines = (text: string): WrittenParagraph[] =>
  text.split('\n').map((line) => ({ text: [{ text: line }] }));

/**
 * Makes a project in memory with these items in its Draft folder. It gives back its `.scriv` path,
 * its files, and what finds the IDs of its items.
 */
export async function memoryProject<Key extends string>(options: {
  items: TestItem<Key>[];
}): Promise<{ dir: string; files: MemoryFiles; id: ItemId<Key> }> {
  const files = memoryFiles();
  const folder = path.join(path.sep, 'memory');
  const made = await createProject(folder, 'Fixture', 'Test-Machine', files);
  await furnish(made);
  const open = await openProject(files, made.dir);
  const ids = new Map<Key, string>();
  const id: ItemId<Key> = (key) => ids.get(key)!;
  const specs: [string, TestItem<Key>][] = [];
  const add = (spec: TestItem<Key>, parent = draftFolder(open.project)) => {
    const item = addItem(open.project, spec.type ?? 'Text', spec.title, { parent });
    if (spec.key !== undefined) {
      ids.set(spec.key, item.id);
    }
    specs.push([item.id, spec]);
    spec.children?.forEach((child) => add(child, item));
  };
  const draft = draftFolder(open.project);
  draft.children = [];
  open.project.binder = [draft];
  options.items.forEach((item) => add(item));
  await saveOpen(open);
  for (const [item, { text, synopsis, notes, custom }] of specs) {
    if (text !== undefined) {
      const given = typeof text === 'function' ? text(id) : text;
      await saveParagraphs(open, item, typeof given === 'string' ? lines(given) : given);
    }
    if ([synopsis, notes, custom].some((each) => each !== undefined)) {
      await saveDetails(open, item, {
        ...(synopsis === undefined ? {} : { synopsis }),
        ...(notes === undefined ? {} : { notes }),
        ...(custom === undefined ? {} : { custom }),
      });
    }
  }
  return { dir: made.dir, files, id };
}

/** Saves a document whose first paragraph links its last words to a new comment. */
export async function saveNoted(
  open: OpenProject,
  id: string,
  pieces: Inline[],
  rest: WrittenParagraph[] = [],
): Promise<void> {
  const { project } = open;
  const comment = newComment('N1', 'a note', false);
  const link = { kind: 'comment', id: comment.id } as const;
  await saveParagraphs(open, id, [
    { text: pieces.map((piece, at) => (at === pieces.length - 1 ? { ...piece, link } : piece)) },
    ...rest,
  ]);
  const { promises } = projectDocuments(project.dir, project.files);
  const documents = await applyEdits(project, promises, [
    { item: id, edit: { kind: 'comment', id: comment.id, comment } },
  ]);
  await saveOpen(open, { documents });
}
