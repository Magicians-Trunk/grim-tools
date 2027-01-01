/**
 * `grim-tools link`: puts a link to this command line in a bin folder, so `grim-tools` runs from
 * any shell, and `--remove` takes it away.
 */
import { linkCommandParts } from '@magicians/command-line/link';
import { defineInputCommand } from 'scriv-tools/cli';

export const linkCommands = {
  link: defineInputCommand({ name: 'grim-tools link', ...linkCommandParts('grim-tools') }),
};
