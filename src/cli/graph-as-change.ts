/** Tells a change that the graph cannot take as the fault of a command's arguments. */
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import { GraphChangeError, MissingNodeError } from '../graph/graph-change-errors.ts';

/**
 * The graph that `change` reads and changes, with a change that the graph cannot take told as the
 * arguments' that `about` names.
 */
export async function asChange<Made>(
  about: readonly string[],
  change: () => Made | Promise<Made>,
): Promise<Made> {
  try {
    return await change();
  } catch (error) {
    if (!(error instanceof GraphChangeError)) {
      throw error;
    }
    const exit = error instanceof MissingNodeError ? EXIT.notFound : EXIT.usage;
    throw new UsageError(error.message, about, exit);
  }
}
