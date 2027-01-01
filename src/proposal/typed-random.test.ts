/** Made-up texts, proposals and typing: what typing over a proposal makes of the project's file. */
import { faultIn, numbersFrom, typingCase, wordsIn } from '../../test/typing-cases.ts';
import { paragraphsOf, proposingOver, wordsOf } from '../../test/typing-over.ts';
import { describe, expect, it } from 'vite-plus/test';

/** How many cases each seed makes here. A run of thousands is the same, with another number. */
const CASES = 10;

describe('a made-up proposal, typed over', () => {
  it.each([1, 2, 3, 4, 5])('writes only what the person typed: seed %i', async (seed) => {
    const numbers = numbersFrom(seed);
    for (let at = 0; at < CASES; at += 1) {
      const made = typingCase(numbers);
      const over = await proposingOver(paragraphsOf(...made.ours), paragraphsOf(...made.proposed));
      await over.type(paragraphsOf(...made.typed));
      const file = await over.file();
      expect([made.steps, faultIn(made, file)]).toEqual([made.steps, undefined]);
      expect([made.steps, (await over.decided('denied')).file]).toEqual([made.steps, file]);
      const shown = wordsOf((await over.shown()).proposed);
      expect([made.steps, wordsIn(shown).toSorted()]).toEqual([
        made.steps,
        wordsIn(made.typed).toSorted(),
      ]);
    }
  });
});
