/**
 * The settings of a Make Project node, which makes a Scrivener project from the Markdown files that
 * it takes: where the project goes, what it starts from, and the rules that its files come in by.
 */
import * as path from 'pathe';
import { sourceSettings } from 'scriv-tools';
import { z } from 'zod';
import { GRIMSPEC_EXTENSION } from '../grimspec/grimspec-format.ts';
import { fullPath, nodeOutputSource } from './post-settings.ts';

/** What the node does with a project that is there: takes the files in again, makes it again, or stops. */
export const WHEN_THERE = ['ingest', 'make-again', 'stop'] as const;

/** The extensions of what the node makes: a Scrivener project alone, or one in a `.grimspec`. */
const PROJECTS: readonly string[] = ['.scriv', GRIMSPEC_EXTENSION];

/** The extension of a project template. */
const TEMPLATES: readonly string[] = ['.scrivtemplate'];

/** A full path whose file or folder has one of these extensions. */
const pathWith = (extensions: readonly string[], message: string) =>
  fullPath(message).refine((given) => extensions.includes(path.extname(given)), { message });

/** A Make Project node's settings. */
export const makeProjectSettings = z.strictObject({
  /**
   * Where the Markdown files come from, in order: Write, or a post node that runs before the node.
   * With none, the node has no file to make a project from, and fails.
   */
  inputs: z.array(nodeOutputSource).default([]),
  /**
   * The full path of the project that the node makes: a `.scriv`, or a `.grimspec` that holds one and
   * keeps the style of the files' lists and tables.
   */
  project: pathWith(
    PROJECTS,
    'Give the full path of the project, with .scriv or .grimspec at its end.',
  ),
  /**
   * The full path of a project template, which a new project starts from. The documents of its Draft
   * stay out. With none, the project that
   * the compile reads gives a new project its styles, section types, custom fields and compile format.
   */
  template: pathWith(
    TEMPLATES,
    'Give the full path of the template, with .scrivtemplate at its end.',
  ).optional(),
  /**
   * What to do when the project is there: `ingest` takes the files into it again, the default,
   * `make-again` puts a new project in its place, and `stop` fails and changes nothing.
   */
  whenThere: z.literal(WHEN_THERE).default('ingest'),
  /**
   * The settings that the files come in by, as those of the Ingest stage, with rules of their own.
   * New documents go in the Draft.
   */
  ingest: sourceSettings
    .omit({ destination: true, folder: true, movedFiles: true })
    .strict()
    .default({ rules: {} }),
  /**
   * Stop the chain on a failure, on by default: after a failure, only the nodes on a branch for it
   * run.
   */
  stopOnFailure: z.boolean().default(true),
});
