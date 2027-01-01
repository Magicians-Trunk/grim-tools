/** A Scrivener project together with the `.grimspec` that keeps GrimSpec's own files for it. */
import type { Project, ScrivenerModel } from 'scriv-tools';

/** An open Scrivener project, and the `.grimspec` that keeps GrimSpec's files for it. */
export interface GrimSpecProject extends Project {
  /** The `.grimspec` folder, around the `.scriv` or beside it. None for a `.scriv` with none. */
  grimspec: string | undefined;
}

/** A project's model, and the `.grimspec` that keeps GrimSpec's files for the project. */
export interface GrimSpecModel extends ScrivenerModel {
  /** The project. */
  project: GrimSpecProject;
}

/**
 * A model whose project names its `.grimspec`.
 *
 * @param model - The model, as scriv-tools read it.
 * @param grimspec - The `.grimspec` folder, or none for a `.scriv` with none.
 * @returns The model, with a project of its own that shares all else with the model's.
 */
export const inGrimSpec = (model: ScrivenerModel, grimspec: string | undefined): GrimSpecModel => ({
  ...model,
  project: { ...model.project, grimspec },
});
