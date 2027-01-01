/** Which files the Document suffix ends, as a command's options and the `.grimspec` choose them. */
import { disk } from '@magicians/filesystem/disk';
import { targetFileField } from 'scriv-tools';
import type { SuffixFiles } from 'scriv-tools';
import { projectAt } from 'scriv-tools/cli';
import type { runProjectCompile } from 'scriv-tools/cli';
import type { ProjectPlace } from '../grimspec/project-place.ts';
import { suffixIn } from '../run/uncompile-order.ts';

/**
 * Which files of a compile to many files end with the Document suffix, as the `.grimspec` keeps it on
 * the disk now. There is none for a `.scriv` with no `.grimspec`.
 */
export const keptSuffix = async ({
  scriv,
  grimspec,
}: ProjectPlace): Promise<SuffixFiles | undefined> =>
  grimspec === undefined ? undefined : await suffixIn(disk, { scriv, grimspec });

/**
 * Which files of a compile to many files end with the Document suffix: as `--suffix-files` says, else
 * as the `.grimspec` keeps it. The kept choice says nothing of a compile to one file, so that gets none.
 */
export async function compileSuffix(
  args: Pick<Parameters<typeof runProjectCompile>[0], 'suffix-files' | 'one-file' | 'field'>,
  place: ProjectPlace,
): Promise<SuffixFiles | undefined> {
  if (args['suffix-files'] !== undefined || args['one-file']) {
    return args['suffix-files'];
  }
  const field = args.field ?? targetFileField(await projectAt(place.scriv));
  return field === undefined ? undefined : await keptSuffix(place);
}
