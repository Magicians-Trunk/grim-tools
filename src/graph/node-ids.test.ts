import { describe, expect, it } from 'vite-plus/test';
import { ruleOfNode } from '../index.ts';
import { styleNodeId, ruleNodeId } from './node-ids.ts';

describe('ruleOfNode', () => {
  it("gives the rule of a rule's box", () => {
    expect(ruleOfNode(ruleNodeId('reference'))).toBe('reference');
    expect(ruleOfNode(ruleNodeId('a:b'))).toBe('a:b');
  });

  it.each(['rules', 'by-path', styleNodeId('rule:Note')])('gives nothing for %s', (id) => {
    expect(ruleOfNode(id)).toBeUndefined();
  });
});
