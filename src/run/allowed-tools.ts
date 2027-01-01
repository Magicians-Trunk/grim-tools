/**
 * The file of a computer that keeps a person's yes to the tools of each project, which GrimSpec and the
 * command line share. It is in GrimSpec's data folder, outside each project and its git folder, so
 * nothing in a project can give a yes.
 */
import { readYes } from './tool-yes.ts';
import type { ToolsYes } from './tool-yes.ts';

/** The name of the file in GrimSpec's data folder. */
export const ALLOWED_TOOLS_FILE = 'allowed-tools.json';

/**
 * Each yes that the file holds, by the real path of its project's `.grimspec`, or of a `.scriv` on its
 * own. One that is not in the form of a yes is none.
 *
 * @param held - The JSON of the file, or none where there is no file.
 */
export function allowedIn(held: unknown): Map<string, ToolsYes> {
  const { projects } = Object(held);
  const yeses = new Map<string, ToolsYes>();
  for (const [project, kept] of Object.entries(Object(projects))) {
    const yes = readYes(kept);
    if (yes !== undefined) {
      yeses.set(project, yes);
    }
  }
  return yeses;
}

/**
 * The JSON of the file with the yes to one project's tools put in, and each other yes as it was.
 *
 * @param held - The JSON of the file as it is now, or none where there is no file.
 * @param project - The real path that the yes goes by.
 * @param yes - The yes.
 */
export const withAllowed = (held: unknown, project: string, yes: ToolsYes) => ({
  /** Each yes, by the real path that it goes by. */
  projects: Object.fromEntries(allowedIn(held).set(project, yes)),
});
