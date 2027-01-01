/**
 * The names that one run of a convert or an export gives to what it makes and to what it sets aside.
 * Each run has names of its own, so two runs at once never touch each other's.
 */

/**
 * What ends the name of a folder while it is made. A call that was killed leaves the folder there.
 */
export const STAGED = '.convert.grimspec-saving.tmp';

/** What names a run in the names that it gives. */
export const newRun = (): string => crypto.randomUUID();

/** The name that a run gives to what goes to a path, until it is whole. */
export const stagedName = (path: string, run: string) => `${path}.${run}${STAGED}`;

/** The name that a run gives to what is at a path, while it checks whether it can go. */
export const asideName = (path: string, run: string) => `${path}.${run}.aside${STAGED}`;

/** What ends the name of the mark that a `.grimspec` has until its convert is whole. */
export const CONVERT_MARK = '.mark.grimspec-saving.tmp';

/** The name of a run's own mark, so that no run takes away the mark of another. */
export const markName = (run: string) => `convert.${run}${CONVERT_MARK}`;

/** A text with the path that each name of a run stands for in its place. */
const asPlaces = (text: string, run: string) =>
  text.replaceAll(`.${run}.aside${STAGED}`, '').replaceAll(`.${run}${STAGED}`, '');

/** Puts the path that each name of a run stands for in the words and the paths of a failure. */
export function namesPlaces(failed: unknown, run: string): unknown {
  if (failed instanceof Error) {
    for (const key of ['message', 'path', 'dest']) {
      const text: unknown = Reflect.get(failed, key);
      if (typeof text === 'string') {
        Reflect.set(failed, key, asPlaces(text, run));
      }
    }
  }
  return failed;
}
