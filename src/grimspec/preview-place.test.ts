import { describe, expect, it } from 'vite-plus/test';
import { isWindowView } from './kept-files.ts';
import {
  COMPILE_CHOICES_FILE,
  IN_GRIMSPEC,
  placeInUse,
  PREVIEW_VIEW,
  projectPreviewPlace,
  readPreviewPlace,
} from './preview-place.ts';

describe('the place one layer keeps for the preview', () => {
  it('is its own preview folder, a folder, or the last save, whose path the main process checks', () => {
    expect(COMPILE_CHOICES_FILE).toBe('grimspec.compile.json');
    expect(readPreviewPlace({ to: 'grimspec' })).toEqual(IN_GRIMSPEC);
    expect(readPreviewPlace({ to: 'last-save' })).toEqual({ to: 'last-save' });
    for (const folder of ['/out', '../site', 'C:\\out']) {
      expect(readPreviewPlace({ to: 'folder', folder })).toEqual({ to: 'folder', folder });
    }
  });

  it('is none where it keeps nothing, makes no sense, or names a folder with no name', () => {
    for (const kept of [
      undefined,
      7,
      'last-save',
      { to: 'elsewhere' },
      { to: 'folder' },
      { to: 'folder', folder: '' },
    ]) {
      expect(readPreviewPlace(kept)).toBeUndefined();
    }
  });

  it("is the project's under the preview key of grimspec.compile.json", () => {
    expect(projectPreviewPlace({ preview: { to: 'last-save' } })).toEqual({ to: 'last-save' });
    expect(projectPreviewPlace(undefined)).toBeUndefined();
    expect(projectPreviewPlace({ preview: 'last-save' })).toBeUndefined();
  });

  it("is this computer's in a part of how a window shows its project", () => {
    expect(isWindowView(PREVIEW_VIEW)).toBe(true);
  });
});

describe('the place the preview uses', () => {
  const folder = { to: 'folder', folder: '/work/site' } as const;
  it("is this computer's, else the project's, else the .grimspec's own folder", () => {
    expect(placeInUse({ to: 'last-save' }, folder)).toEqual({ place: folder, from: 'computer' });
    expect(placeInUse({ to: 'last-save' }, undefined)).toEqual({
      place: { to: 'last-save' },
      from: 'project',
    });
    expect(placeInUse(undefined, undefined)).toEqual({ place: IN_GRIMSPEC, from: 'default' });
  });
});
