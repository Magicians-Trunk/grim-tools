/** An ingest and an uncompile that take in no file that a compile found that no page writes any more. */
import * as path from 'pathe';
import { onlyFilePattern, orderedSteps } from 'scriv-tools';
import type { ScrivenerModel } from 'scriv-tools';
import type { OrderReader } from 'scriv-tools/cli';
import { oldFiles } from './left-files.ts';
import { namedFiles } from './named-files.ts';
import { lastTexts } from './page-texts.ts';
import type { WrittenPlace } from './written-record.ts';
import { WRITTEN_FILES } from '../grimspec/kept-files.ts';

/**
 * An order whose ingest and uncompile leave out each old file.
 *
 * @param order - The order that the graph gives.
 * @param place - The record, and the folder that the command reads.
 * @param leftOut - Takes the full path of each old file, each time that the model is ordered.
 */
export function withoutOld(
  order: OrderReader,
  place: WrittenPlace,
  leftOut: (file: string) => void,
): OrderReader {
  async function ordered(given: ScrivenerModel): Promise<ScrivenerModel> {
    const model = await order.ordered(given);
    const old = await oldFiles(place, () => namedFiles(model.project, model.documents.promises));
    if (old.length === 0) {
      return model;
    }
    old.forEach((file) => leftOut(path.join(place.folder, file)));
    // A model with no settings gets empty rules, so its files still come in by their names.
    const source = model.order?.source ?? { rules: {} };
    const ignore = [...(source.ignore ?? []), ...old.map(onlyFilePattern)];
    const steps = orderedSteps(model);
    return { ...model, order: { ...model.order, steps, source: { ...source, ignore } } };
  }
  // A look that keeps its last result reads the record as part of the project.
  const files = [...order.files, path.join(place.keeper, WRITTEN_FILES)];
  const { again } = order;
  return {
    ...order,
    files,
    ordered,
    lastTexts: () => lastTexts(place),
    ...(again && { again: (asked) => withoutOld(again(asked), place, leftOut) }),
  };
}
