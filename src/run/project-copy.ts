/** What the tools of a run get in place of the project's own files, as a yes to the tools reads it. */
import type { RunPlace } from './run-folder.ts';

/** The copies that a run's tools get in place of the project's own files. */
export interface ProjectCopy extends Pick<Required<RunPlace>, 'project' | 'grimspec'> {
  /**
   * The folder that takes the compiled files of the run, the real output folder, and the real path of
   * each file there that has a copy, by the path of its copy in the folder.
   */
  output?:
    | {
        /** The folder that takes the compiled files. */
        folder: string;
        /** The real output folder. */
        real: string;
        /** The real path of each file with a copy, by the path of the copy in `folder`. */
        files: ReadonlyMap<string, string>;
        /**
         * What the copy of each file holds before a tool writes it, by the file's real path. A tool gets
         * this, so a yes covers this, whatever the file holds since the run read it.
         */
        held: ReadonlyMap<string, Uint8Array>;
        /**
         * The folder that takes the other files of the run once it ends. A yes keeps each of them by its
         * path there, so it holds for the next run too. With none, the run gives them to no folder. A
         * yes then keeps each by its path in the real output folder, where a compile would save it.
         */
        goesTo?: string | undefined;
      }
    | undefined;
}
