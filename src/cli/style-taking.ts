/** How an ingest gives a project the style of the lists and tables of its first files. */
import { disk } from '@magicians/filesystem/disk';
import * as path from 'pathe';
import { projectDocuments } from 'scriv-tools';
import type { FolderStyle, MarkdownStyle } from 'scriv-tools';
import { projectAt } from 'scriv-tools/cli';
import type { OrderReader } from 'scriv-tools/cli';
import { GRIMSPEC_STYLE, writeMarkdownStyle } from '../grimspec/feature-files.ts';
import { takesFolderStyle } from '../grimspec/folder-markdown-style.ts';
import type { ProjectPlace } from '../grimspec/project-place.ts';

/** The style that an ingest goes by, and what the project keeps of it. */
export class StyleTaking {
  /** The style that the command line names, with that of the files once the project takes it. */
  style: MarkdownStyle | undefined;
  /** The style that the project takes. */
  #taken: Required<MarkdownStyle> | undefined;
  /** The project, by its `.scriv` and the folder that the `.grimspec` keeps its choices by. */
  readonly #scriv: string;
  readonly #inside: string;

  /**
   * @param place - The project, and the `.grimspec` that keeps its choices.
   * @param given - What the command line says of the style.
   */
  constructor({ scriv, grimspec }: ProjectPlace, given: MarkdownStyle | undefined) {
    this.style = given;
    this.#scriv = scriv;
    this.#inside = path.join(grimspec!, path.basename(scriv));
  }

  /** What the ingest's order needs to go by the style of the files, where the project takes it. */
  async takes(): Promise<Pick<OrderReader, 'takesStyle'>> {
    const project = await projectAt(this.#scriv);
    const documents = projectDocuments(project.dir, project.files).promises;
    return (await takesFolderStyle(project, documents, disk, this.#inside))
      ? { takesStyle: (style) => this.#take(style) }
      : {};
  }

  /** Keeps the style that the project takes, if it takes one. */
  async keep(): Promise<void> {
    if (this.#taken !== undefined) {
      await writeMarkdownStyle(disk, this.#inside, this.#taken);
    }
  }

  #take(style: FolderStyle): void {
    this.#taken = { ...GRIMSPEC_STYLE, ...style, ...this.style };
    this.style = this.#taken;
  }
}
