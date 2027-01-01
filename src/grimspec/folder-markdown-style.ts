/**
 * Whether a folder of Markdown files gives a project the style of its lists and tables, as the first
 * files that come into a new project do.
 */
import { draftFolder, flatten, readParagraphs } from 'scriv-tools';
import type { DocumentReads, FileReads, Project, WrittenParagraph } from 'scriv-tools';
import { keepsMarkdownStyle } from './feature-files.ts';

/**
 * Whether an item of a project's Draft has text, which a compile writes in the project's style.
 *
 * @param project - The project.
 * @param documents - Its documents.
 * @param coming - The paragraphs that some items are about to have, by the item's ID.
 */
export async function hasDraftText(
  project: Project,
  documents: DocumentReads,
  coming: Readonly<Record<string, readonly WrittenParagraph[]>> = {},
): Promise<boolean> {
  for (const { id } of flatten(draftFolder(project).children)) {
    const written = coming[id]?.map(({ text }) => text.map((piece) => piece.text).join(''));
    const texts =
      written ?? readParagraphs(project, await documents.text(id)).map(({ text }) => text);
    if (texts.some((text) => text !== '')) {
      return true;
    }
  }
  return false;
}

/**
 * Whether the project takes the style of the files that come in: its `.grimspec` keeps none, and no
 * item of its Draft has text. So no text that the project compiles already changes.
 *
 * @param project - The project before the files come in.
 * @param documents - Its documents.
 * @param reads - The files that hold the `.grimspec`.
 * @param dir - The project's folder in the window, such as `/p.scriv`.
 */
export async function takesFolderStyle(
  project: Project,
  documents: DocumentReads,
  reads: FileReads,
  dir: string,
): Promise<boolean> {
  return !(await keepsMarkdownStyle(reads, dir)) && !(await hasDraftText(project, documents));
}
