/** grim-tools' own errors, which its command line loads only when a command stops on an error. */
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ToolError } from '@magicians/command-line/tool';
import { toolErrors as scrivToolsErrors } from 'scriv-tools/cli';
import { RoundTripError } from './round-trip.ts';
import { CompileGraphError } from '../compile/compile-graph-error.ts';
import { ConvertError } from '../convert/convert-words.ts';
import { ProjectGitError } from '../git/git-error.ts';
import { KeptFileError } from '../grimspec/feature-files.ts';
import { NotAListError } from '../grimspec/track-scriv.ts';

/** Each error with its exit code: scriv-tools' errors, those of a compile graph, a list of a `.grimspec`
 * that is no list, a file of choices that is broken, a convert or an export that made nothing, and a project's git that stopped. */
export const toolErrors: readonly ToolError[] = [
  ...scrivToolsErrors,
  { type: RoundTripError, exit: EXIT.difference },
  { type: CompileGraphError, exit: EXIT.failed },
  { type: NotAListError, exit: EXIT.failed },
  { type: KeptFileError, exit: EXIT.failed },
  { type: ConvertError, exit: EXIT.failed },
  { type: ProjectGitError, exit: EXIT.failed },
];
