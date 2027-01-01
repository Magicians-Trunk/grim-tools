/** The files that the items of a project name, and the items that name them. */
import * as path from 'pathe';
import { draftContents, fileOfValueAsync, flatten, outsideTrash } from 'scriv-tools';
import type { BinderItem, DocumentReads, Project, ScrivenerModel } from 'scriv-tools';
import { startGroup } from '../compile/start-group.ts';
import type { CompileGraph } from '../graph/compile-graph.ts';

/** What the items of a project say of the files that the project writes. */
export interface NamedFiles {
  /** Each file that an item outside the Trash names, by its path from the folder of the compile. */
  files: ReadonlySet<string>;
  /** The ID of each item of the project, the Trash included. */
  items: ReadonlySet<string>;
}

/** The ID of each item of a project, the Trash included. */
export const itemIds = ({ binder }: Pick<Project, 'binder'>): Set<string> =>
  new Set(flatten(binder).map(({ id }) => id));

/** Each file that an item names in one of its custom fields. */
async function filesOf(item: BinderItem, documents: DocumentReads): Promise<string[]> {
  const files: string[] = [];
  for (const value of Object.values(item.metadata?.custom ?? {})) {
    if (value !== '') {
      files.push(path.normalize(await fileOfValueAsync(value, item, documents)));
    }
  }
  return files;
}

/**
 * Each file that an item outside the Trash names, by its path from the folder of the compile. Every
 * custom field counts, since a compile can take another field than TargetFile. An item that this
 * compile leaves out counts too, so a compile of a part of the project offers no file of another part.
 *
 * @param project - The project.
 * @param documents - Its documents, which give the title of an item that has none in the binder.
 */
export async function namedFiles(
  project: Pick<Project, 'binder'>,
  documents: DocumentReads,
): Promise<NamedFiles> {
  const files = new Set<string>();
  for (const item of outsideTrash(project)) {
    (await filesOf(item, documents)).forEach((file) => files.add(file));
  }
  return { files, items: itemIds(project) };
}

/**
 * Each file that an item names which the compile of the project itself takes, by its path from the folder
 * of the compile. It goes by the compile group that the graph or the project keeps, by Include in Compile
 * and by the filter. So one compile of another group leaves files out that it has. Where the group is what
 * the binder has selected, or stops the compile, nothing says what it takes, so each file is there.
 *
 * @param graph - The project's compile graph, or none where it has none.
 */
export async function takenFiles(
  model: ScrivenerModel,
  graph: CompileGraph | undefined,
): Promise<ReadonlySet<string>> {
  const { project, documents } = model;
  const group = startGroup(graph, project);
  const contents = await draftContents(model, group).catch(() => undefined);
  if (group.kind === 'selection' || contents === undefined || contents.stop !== undefined) {
    return (await namedFiles(project, documents.promises)).files;
  }
  const taken = new Set([
    ...contents.documents.filter(({ leftOut }) => leftOut === undefined).map(({ id }) => id),
    ...contents.matter.flatMap((matter) => matter.documents.map(({ id }) => id)),
  ]);
  const files = new Set<string>();
  for (const item of flatten(project.binder).filter(({ id }) => taken.has(id))) {
    (await filesOf(item, documents.promises)).forEach((file) => files.add(file));
  }
  return files;
}

/**
 * The items that an ingest made, by the file that each one names.
 *
 * @param before - The ID of each item that the project had before the ingest.
 * @param project - The project as the ingest left it.
 * @param documents - Its documents.
 * @returns The IDs of the items of each file. A file that made no item is not there.
 */
export async function madeItems(
  before: ReadonlySet<string>,
  project: Pick<Project, 'binder'>,
  documents: DocumentReads,
): Promise<Map<string, string[]>> {
  const made = new Map<string, string[]>();
  for (const item of outsideTrash(project).filter(({ id }) => !before.has(id))) {
    for (const file of await filesOf(item, documents)) {
      made.set(file, [...(made.get(file) ?? []), item.id]);
    }
  }
  return made;
}
