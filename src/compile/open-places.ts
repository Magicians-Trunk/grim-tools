/** The places of a node's files that read in two ways, with no reading chosen. */
import { placeWords } from 'scriv-tools';
import type { IngestedByRules, PlaceQuestion } from 'scriv-tools';

/** An open place in words, with the answers that the command line takes. */
const openPlace = (question: PlaceQuestion): string =>
  `${placeWords(question)} To choose, run grim-tools project compile with ${question.readings
    .map(({ reading }) => `--reading ${question.id}=${reading}`)
    .join(' or ')}.`;

/** Stops the run before its save, where a file has a place whose readings conflict and none is chosen. */
export function refuseOpen(dir: string, { questions }: IngestedByRules): void {
  if (questions.length > 0) {
    throw new Error(
      [
        `The node changes nothing in ${dir}, since these files have a place that reads in two ways, and no reading is chosen for it.`,
        ...questions.map(openPlace),
      ].join('\n'),
    );
  }
}
