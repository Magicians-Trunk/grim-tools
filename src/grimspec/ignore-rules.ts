/** The `.gitignore` line that a repository needs for what GrimSpec leaves beside a `.scriv`. */
import type { IgnoreRule } from 'scriv-tools/cli';

/** The line for the temporary files of a save. */
export const savingIgnoreRule: IgnoreRule = {
  line: '**/*.scriv.*.grimspec-saving.tmp',
  sample: 'a.scriv.0f1e2d3c4b5a6978.grimspec-saving.tmp',
  what: 'Keeps out of commits the temporary files GrimSpec writes beside a project while it saves it. A save cut short leaves them behind until GrimSpec next opens the project and clears them.',
};
