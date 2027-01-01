/** The yes or no options of the graph's commands. */
import { YES_NO, yesNo } from 'scriv-tools/cli';
import { z } from 'zod';

/**
 * An option of yes or no whose value goes into `owner`, the library's schema of the setting, as
 * true or false. An option that the command line leaves out takes the owner's default.
 */
export const yesNoInto = <Owner extends z.ZodType<boolean, boolean | undefined>>(owner: Owner) =>
  z.enum(YES_NO).optional().transform(yesNo).pipe(owner);
