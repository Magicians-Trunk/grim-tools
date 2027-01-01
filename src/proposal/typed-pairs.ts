/** Which typed paragraph each of some paragraphs became, where the person typed in several in a row. */
import { changedStretch } from './changed-stretch.ts';

/** The least that a pair scores, so that a paragraph typed over whole still pairs with one. */
const ANY_PAIR = 0.01;

/** How much of two paragraphs' words is the same at their start and their end, from 0 to 1. */
function alike(was: string, now: string): number {
  const longest = Math.max(was.length, now.length);
  if (longest === 0) {
    return 1;
  }
  const { from, to } = changedStretch(was, now);
  return (from + was.length - to) / longest + ANY_PAIR;
}

/** Which typed paragraph each of a run's paragraphs became: the pairs, in order, most alike. */
export function pairedInRun(was: string[], now: string[]): (number | undefined)[] {
  const best = Array.from({ length: was.length + 1 }, () => now.map(() => 0).concat(0));
  const pairing = (i: number, j: number) => alike(was[i]!, now[j]!) + best[i + 1]![j + 1]!;
  for (let i = was.length - 1; i >= 0; i -= 1) {
    for (let j = now.length - 1; j >= 0; j -= 1) {
      best[i]![j] = Math.max(pairing(i, j), best[i + 1]![j]!, best[i]![j + 1]!);
    }
  }
  const became: (number | undefined)[] = was.map(() => undefined);
  for (let i = 0, j = 0; i < was.length && j < now.length;) {
    if (best[i]![j] === pairing(i, j)) {
      became[i++] = j++;
    } else if (best[i]![j] === best[i + 1]![j]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return became;
}
