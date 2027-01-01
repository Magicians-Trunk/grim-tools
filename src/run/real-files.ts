/**
 * The real files that the tools of a run on copies can change: those that a node names outside the
 * output folder, and those that a copied file names by a full path. The run reads each one before the
 * tools and after them, and never writes one back.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { hashOf } from './hash-of.ts';
import { shownText } from './tool-lines.ts';

/** The watch of a run on the real files. */
export class RealFiles {
  private readonly fileSystem: Pick<FileCalls, 'readFile'>;
  /** The nodes that name each file, by its path. */
  private readonly namedBy: ReadonlyMap<string, readonly string[]>;
  /** The hash of what each file holds. None for one that is gone, or that can't be read. */
  private readonly held = new Map<string, string | undefined>();

  constructor(
    fileSystem: Pick<FileCalls, 'readFile'>,
    namedBy: ReadonlyMap<string, readonly string[]>,
  ) {
    this.fileSystem = fileSystem;
    this.namedBy = namedBy;
  }

  /** Reads each file, and gives a line for each that changed since the last read. */
  async changed(): Promise<string[]> {
    const lines: string[] = [];
    for (const [file, ids] of this.namedBy) {
      const hash = await this.fileSystem.readFile(file).then(hashOf, () => undefined);
      if (this.held.has(file) && this.held.get(file) !== hash) {
        const nodes = ids.map((id) => `"${id}"`).join(', ');
        lines.push(
          `${shownText(file)} changed while the tools ran. It is the real file, which ${nodes} can reach. The command does not put it back.`,
        );
      }
      this.held.set(file, hash);
    }
    return lines;
  }
}
