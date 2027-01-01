/**
 * The settings of a post node, and of a pre-process node, which has the same: the tool it runs,
 * where the files it takes come from, where its output artifact comes from, and how it runs.
 */
import * as path from 'pathe';
import { z } from 'zod';

/**
 * A full path, which every reader of a node's settings asks for: no editor searches a PATH or a
 * folder for a tool, a folder or a script.
 */
export const fullPath = (message: string) =>
  z.string().refine((given) => path.isAbsolute(given), { message });

/**
 * How a post node runs when the compile writes several files: once for each file, or once with
 * every file.
 */
export const POST_RUNS = ['each-file', 'all-files'] as const;

/** Files that a node takes from the output artifact of a node that runs before it. */
export const nodeOutputSource = z.strictObject({
  /**
   * The ID of a node that runs before this one: for a pre-process node, a pre-process node, and for
   * a node of After Compile, Write or a node there.
   */
  node: z.string(),
  /**
   * A name pattern, such as `docs/*.md`, that takes only the files of that node's output whose
   * path under the output folder matches it.
   */
  pattern: z.string().min(1).optional(),
});

/**
 * Where some of a post node's input files come from: a list set by hand, the output artifact of a
 * node that runs before it, or a script that prints an output artifact.
 */
const postInputSource = z.union([
  z.strictObject({
    /**
     * Files set by hand, each a path or a name pattern under the output folder. `<$outputname>` in
     * one is the path and name the compile saves to, without its extension.
     */
    files: z.array(z.string()).min(1),
  }),
  nodeOutputSource,
  z.strictObject({
    /** The full path of a script that prints an output artifact, whose files the node takes. */
    script: fullPath('Give the full path of the script.'),
  }),
]);

/** Where a post node's output artifact comes from. */
const postOutput = z.union([
  z.strictObject({
    /**
     * The file, under the output folder, that the tool writes its output artifact to. `<$outputname>`
     * in it is the path and name the compile saves to, without its extension.
     */
    artifact: z.string().min(1),
  }),
  z.strictObject({
    /**
     * The files that the tool makes, set by hand, each a path or a name pattern under the output
     * folder. `<$outputname>` in one is the path and name the compile saves to, without its
     * extension.
     */
    files: z.array(z.string()).min(1),
  }),
]);

/** A minute, in milliseconds. */
export const MINUTE_MS = 60_000;

/**
 * The longest time limit of a node, in minutes: the longest wait a timer of JavaScript takes,
 * 2^31 - 1 milliseconds, about 24.8 days. A timer set longer fires at once.
 */
export const TIME_LIMIT_MAX = Math.floor((2 ** 31 - 1) / MINUTE_MS);

/**
 * A person's own tool: a script that runs after the compile, or before it, on the files it takes, if
 * any.
 */
export const postSettings = z.strictObject({
  /** The tool's full path. */
  tool: fullPath('Give the full path of the tool.'),
  /** Where the files the tool takes come from, in order. With none, the tool takes no files. */
  inputs: z.array(postInputSource).default([]),
  /** Where the node's output artifact comes from. With none, the node makes no artifact. */
  output: postOutput.optional(),
  /**
   * The tool's arguments, in order. `<$inputfile>` is a file the tool takes, and goes at the end
   * when they leave it out. With no files to take, a word that holds it drops out. `<$outputname>` is the path and name the compile saves to, without its
   * extension. `<$outputfolder>` is the output folder. `<$projectpath>` is the full path of the
   * project's `.scriv`, or of its copy where a run works on one. `<$grimspecfolder>` is the full path of
   * the project's `.grimspec`, or of a folder with a copy of its `scripts/` where a run works on copies.
   */
  arguments: z.array(z.string()),
  /**
   * Run the tool through `/bin/sh -c`, off by default. The tool's path and its arguments, joined
   * by spaces, make one command line, so pipes and redirects work. Each placeholder fills in as
   * one quoted word. On Windows, a node with it on does not run.
   */
  shell: z.boolean().default(false),
  /**
   * For a compile that writes several files, run the tool once for each file, the default, or
   * once with every file as an argument of its own.
   */
  runFor: z.literal(POST_RUNS).default('each-file'),
  /** The folder the tool runs in, when it is not the output folder. */
  folder: fullPath('Give the full path of the folder the tool runs in.').optional(),
  /** Environment variables of the tool's own, by name. */
  environment: z.record(z.string(), z.string()),
  /**
   * Stop the chain on a failure, on by default: after a failure, only the nodes on a branch for it
   * run. After a pre-process node's failure with no branch for it, no compile runs.
   */
  stopOnFailure: z.boolean().default(true),
  /**
   * The time limit of the node's whole run, every run of its tool together, in minutes. With none,
   * the default, the run has no limit. It is at most `TIME_LIMIT_MAX`.
   */
  timeLimit: z.number().int().positive().max(TIME_LIMIT_MAX).optional(),
  /**
   * Include in preview, off by default: GrimSpec's preview of the whole compile runs the node too,
   * and skips it while it is off.
   */
  includeInPreview: z.boolean().optional(),
});
