/**
 * Where the compile's preview writes its files for the post nodes that run with it. Three layers
 * choose it. By default it is the `.grimspec`'s own `preview/` folder, which its `.gitignore`
 * lists. The project can choose one of the three places in its committed `grimspec.compile.json`,
 * such as `{"preview":{"to":"folder","folder":"../site"}}`, where a folder is relative to the
 * `.grimspec`, so no machine's path is committed. This computer's choice, which the gitignored
 * `grimspec.preview.json` keeps with a folder's full path, wins over the project's. The window and
 * the main process read each layer the same way.
 */
import { featureFile } from './grimspec-format.ts';
import type { WindowView } from './kept-files.ts';

/** The file at the top of a `.grimspec` that keeps the project's choices for the compile. */
export const COMPILE_CHOICES_FILE = featureFile('compile');

/** The part of how a window shows its project that keeps this computer's place for the preview. */
export const PREVIEW_VIEW = 'preview' satisfies WindowView;

/**
 * Where the preview's files go: the `.grimspec`'s own `preview/` folder, which holds only the
 * latest preview, a folder the person chose, or the folder of the window's last compile save,
 * whose files each preview writes over.
 */
export type PreviewPlace =
  | {
      /** The files go to the `preview/` folder of the `.grimspec`. */
      to: 'grimspec';
    }
  | {
      /** The files go to a folder that the person chose. */
      to: 'folder';
      /** That folder. */
      folder: string;
    }
  | {
      /** The files go where the window last saved a compile. */
      to: 'last-save';
    };

/** Where the preview's files go when no layer keeps a choice: the `.grimspec`'s own folder. */
export const IN_GRIMSPEC: PreviewPlace = { to: 'grimspec' };

/** The layer that the place in use comes from. */
export type PlaceLayer = 'computer' | 'project' | 'default';

/** A layer a person sets: the project's, which git keeps, or this computer's own. */
export type SetLayer = Exclude<PlaceLayer, 'default'>;

/** The place the preview uses, and the layer it comes from. */
export interface PlaceInUse {
  /** Where the preview's files go. */
  place: PreviewPlace;
  /** The layer whose choice decides: this computer, the project or the default. */
  from: PlaceLayer;
}

/**
 * The place one layer keeps, from what it holds. What makes no sense, or a folder with no name,
 * counts as none. Only the main process can tell a full path on its system, so it checks the
 * folder before a run.
 *
 * @param kept - What the layer holds, parsed from its JSON, or nothing where it keeps nothing.
 */
export function readPreviewPlace(kept: unknown): PreviewPlace | undefined {
  const to: unknown = Reflect.get(Object(kept), 'to');
  const folder: unknown = Reflect.get(Object(kept), 'folder');
  if (to === 'grimspec' || to === 'last-save') {
    return { to };
  }
  if (to === 'folder' && typeof folder === 'string' && folder !== '') {
    return { to, folder };
  }
  return undefined;
}

/**
 * The project's place, from what `grimspec.compile.json` holds.
 *
 * @param kept - What the file holds, parsed from its JSON, or nothing where there is no file.
 */
export const projectPreviewPlace = (kept: unknown) =>
  readPreviewPlace(Reflect.get(Object(kept), 'preview'));

/**
 * The place the preview uses: this computer's, else the project's, else the default.
 *
 * @param project - The project's place, if it keeps one.
 * @param computer - This computer's place, if it keeps one.
 */
export function placeInUse(
  project: PreviewPlace | undefined,
  computer: PreviewPlace | undefined,
): PlaceInUse {
  if (computer !== undefined) {
    return { place: computer, from: 'computer' };
  }
  if (project !== undefined) {
    return { place: project, from: 'project' };
  }
  return { place: IN_GRIMSPEC, from: 'default' };
}
