import { expect, it } from 'vite-plus/test';
import { ruleMatchCounts } from './rule-matches.ts';

it('counts the files that each rule matches, and those where it applies', () => {
  const counts = ruleMatchCounts([
    { rules: [{ rule: 'one', won: true }] },
    {
      rules: [
        { rule: 'one', won: false },
        { rule: 'two', won: false },
      ],
    },
    { rules: [] },
  ]);
  expect([...counts]).toEqual([
    ['one', { matched: 2, applied: 1 }],
    ['two', { matched: 1, applied: 0 }],
  ]);
});
