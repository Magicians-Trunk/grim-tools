/**
 * `grimspec`: the commands that work only on a project with a `.grimspec`, the folder that keeps
 * GrimSpec's own files for it.
 */
import { propose } from './propose.ts';

/** The commands of the `grimspec` group, each by its verb. */
export const grimspecCommands = { propose };
