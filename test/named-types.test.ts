import { describe, expect, it } from 'vite-plus/test';
import { typesNotExported } from '../scripts/named-types.ts';

/** The types that the entry `index.d.ts` leaves out, of a package with these declaration files. */
const leftOut = (files: Record<string, string>) =>
  typesNotExported({
    files: new Map(Object.entries(files).map(([name, text]) => [`/${name}`, text])),
    entries: ['/index.d.ts'],
  });

const PLACE = `
export interface Place { at: string }
export type Kind = 'one' | 'two';
`;

describe('typesNotExported', () => {
  it('names a type that a function gives, one that an interface extends, and one in a property', () => {
    const move = `
import type { Kind, Place } from './place.ts';
export declare function move(from: string): Place[];
export interface Moved extends Place { kinds: Kind[] }
`;
    const files = { 'place.d.ts': PLACE, 'move.d.ts': move };
    expect(
      leftOut({ ...files, 'index.d.ts': `export { move, type Moved } from './move.ts';` }),
    ).toEqual(['Place, in move and Moved', 'Kind, in Moved']);
    expect(
      leftOut({
        ...files,
        'index.d.ts': `export { move, type Moved } from './move.ts';\nexport type { Kind, Place } from './place.ts';`,
      }),
    ).toEqual([]);
  });

  it('names a type that a signature imports in its own place', () => {
    const index = `export declare const here: import('./place.ts').Place;`;
    expect(leftOut({ 'place.d.ts': PLACE, 'index.d.ts': index })).toEqual(['Place, in here']);
  });

  it('passes a type parameter, the type of a constant, and a type of another package', () => {
    const index = `
import type { Model } from 'other';
declare const WIDTH: 4;
export declare function same<T>(value: T, width: typeof WIDTH, model: Model): T;
export type Whole = typeof import('./place.ts');
`;
    expect(leftOut({ 'place.d.ts': PLACE, 'index.d.ts': index })).toEqual([]);
  });
});
