/** The settings of the boxes around the Ingest stage: a step of a person's own, and the last check. */
import { z } from 'zod';
import { postSettings } from './post-settings.ts';

/**
 * A step of a person's own before or after the ingest, as a post node has it: the tool's full path,
 * its arguments, whether it runs through `/bin/sh -c`, the folder that it runs in, its environment
 * variables, its time limit, and whether a failure stops the chain. In the arguments,
 * `<$projectpath>` is the full path of the project's `.scriv`, and `<$outputfolder>` is the folder
 * that the ingest reads, which the tool also runs in when it has no folder of its own.
 */
export const ingestScriptSettings = postSettings.pick({
  tool: true,
  arguments: true,
  shell: true,
  folder: true,
  environment: true,
  stopOnFailure: true,
  timeLimit: true,
});

/** Check the round trip: whether the project still compiles to the files that came in. */
export const roundTripSettings = z.strictObject({
  /** Compile the project again after the ingest, and show each file that differs. On without it. */
  compileAgain: z.boolean().optional(),
  /** Stop before the project saves when a file differs. Off without it. */
  stopBeforeSave: z.boolean().optional(),
});
