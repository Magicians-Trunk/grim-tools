import { pairedInRun } from './typed-pairs.ts';
import { expect, it } from 'vite-plus/test';

it('pairs a blank paragraph with a blank one, before one with text', () => {
  expect(pairedInRun([''], ['Words.', ''])).toEqual([1]);
  expect(pairedInRun(['', 'Words here.'], ['', 'Words there.'])).toEqual([0, 1]);
});
