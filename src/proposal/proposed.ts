/** What the merge of a proposal over the project gives. */
import type { MergeConflict, ProjectEdit } from 'scriv-tools';
import type { Merged } from './open-project.ts';
import type { Patch } from './patch-types.ts';
import type { OwnChanges } from './proposal-own.ts';

/** What a proposal makes, from the files that it starts from. */
export interface Proposed {
  /** The patch of the proposal. */
  patch: Patch;
  /** The files that the patch starts from, by path. None for a file that the patch makes. */
  base: Map<string, Uint8Array | undefined>;
  /** The project as the proposal leaves it. */
  merged: Merged;
  /** Where the project and the proposal change the same thing in two ways. */
  conflicts: MergeConflict[];
  /** The edits that lead from the project to that version. */
  edits: ProjectEdit[];
  /** The proposal's own changes to text that the person changed too. */
  own: OwnChanges;
  /** The IDs of the new items of the proposal that the project has already. */
  shared: string[];
}
