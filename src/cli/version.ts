/**
 * `grim-tools --version`: the version of the grim-tools that runs. A release's bundled command
 * line says the commit that its build came from too.
 */
import { tellVersionOf } from '@magicians/command-line/version';

/** Prints the version of this grim-tools, and gives back the exit code. */
export const tellVersion = () =>
  tellVersionOf('grim-tools', import.meta.dirname, '@magicians/grim-tools');
