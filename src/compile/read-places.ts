/** The readings that a run of a Make Project node is given, and the places of its files that they answer. */
import type { FolderClassification, ReadingAnswers } from 'scriv-tools';

/** What became of the readings that a run is given. */
export interface ReadPlaces {
  /** The ID of each one whose place is in the files. */
  placesRead: string[];
  /** Each one that the items of a file decide in its place, in words. */
  decided: string[];
}

/**
 * Finds the place of each reading that the run is given. It stops on a reading that the place does not
 * have. The items of a file that the project compiles already decide how its places read.
 */
export function readPlaces(
  { files }: FolderClassification,
  readings: ReadingAnswers,
  held: ReadonlySet<string>,
): ReadPlaces {
  const placesRead: string[] = [];
  const decided: string[] = [];
  for (const { file, unsure = [] } of files) {
    for (const { id, readings: both } of unsure.filter((place) => readings.has(place.id))) {
      const names = both.map(({ reading }) => reading);
      const given = readings.get(id)!;
      if (!names.includes(given)) {
        throw new Error(
          `The place ${id} in ${file} reads as ${names.join(' or ')}, not as ${given}.`,
        );
      }
      placesRead.push(id);
      if (held.has(file)) {
        decided.push(
          `The project compiles ${file} already, so the items of the file decide how the place ${id} reads.`,
        );
      }
    }
  }
  return { placesRead, decided };
}
