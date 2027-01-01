import { describe, expect, it } from 'vite-plus/test';
import { carriesOn, SUCCESS_EXIT_CODE } from './branches.ts';

/** An exit code of a tool that fails. */
const FAILED = 3;

describe('a wire from a pre-process or post node', () => {
  it('with no branch, carries the chain on after a success, or a failure the node lets through', () => {
    expect(carriesOn({}, SUCCESS_EXIT_CODE, true)).toBe(true);
    expect(carriesOn({}, FAILED, true)).toBe(false);
    expect(carriesOn({}, FAILED, false)).toBe(true);
  });

  it('with a branch, carries it on only when the tool ends that way', () => {
    expect(carriesOn({ on: 'success' }, SUCCESS_EXIT_CODE, true)).toBe(true);
    expect(carriesOn({ on: 'success' }, FAILED, false)).toBe(false);
    expect(carriesOn({ on: 'failure' }, FAILED, true)).toBe(true);
    expect(carriesOn({ on: 'failure' }, SUCCESS_EXIT_CODE, false)).toBe(false);
    expect(carriesOn({ on: FAILED }, FAILED, true)).toBe(true);
    expect(carriesOn({ on: FAILED }, FAILED + 1, true)).toBe(false);
    expect(carriesOn({ on: SUCCESS_EXIT_CODE }, SUCCESS_EXIT_CODE, true)).toBe(true);
  });
});
