/** How many files of a classified folder each rule of the Ingest stage matches, and applies to. */
import type { ClassifiedFile } from 'scriv-tools';

/** The files that one rule matches. */
export interface RuleMatchCount {
  /** How many files the rule matches. */
  matched: number;
  /** In how many of them the rule gave a section type or a style. */
  applied: number;
}

/**
 * Counts the files that each rule matches.
 *
 * @param files - The files of the classification.
 * @returns The count of each rule that matches a file, by the rule's ID. A rule that matches none
 *   has no count.
 */
export function ruleMatchCounts(
  files: readonly Pick<ClassifiedFile, 'rules'>[],
): Map<string, RuleMatchCount> {
  const counts = new Map<string, RuleMatchCount>();
  for (const { rule, won } of files.flatMap(({ rules }) => rules)) {
    const { matched, applied } = counts.get(rule) ?? { matched: 0, applied: 0 };
    counts.set(rule, { matched: matched + 1, applied: applied + (won ? 1 : 0) });
  }
  return counts;
}
