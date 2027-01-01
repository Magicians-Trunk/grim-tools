/** The file of this computer that keeps each yes to the tools of a project, which GrimSpec keeps too. */
import * as os from 'node:os';
import { disk } from '@magicians/filesystem/disk';
import * as path from 'pathe';
import { bytesIfThere, writeFileWholeAsync } from 'scriv-tools';
import { ALLOWED_TOOLS_FILE } from '../run/allowed-tools.ts';

/** GrimSpec's folder in the folder where a system keeps the data of its apps. */
const APP_FOLDER = 'GrimSpec';

/** The computer, as far as the place of an app's data goes. */
interface Computer {
  platform: NodeJS.Platform;
  /** The environment variables. */
  env: Readonly<Record<string, string | undefined>>;
  /** The person's home folder. */
  home: string;
}

/**
 * The folder where a system keeps the data of its apps. A variable that holds no full path does not
 * count, since it would lead into the folder that the command runs in, such as a project's.
 */
function appsFolder({ platform, env, home }: Computer): string {
  const named = (given: string | undefined, usual: string) =>
    given !== undefined && path.isAbsolute(given) ? given : path.join(home, usual);
  switch (platform) {
    case 'darwin':
      return path.join(home, 'Library', 'Application Support');
    case 'win32':
      return named(env.APPDATA, 'AppData/Roaming');
    default:
      return named(env.XDG_CONFIG_HOME, '.config');
  }
}

/**
 * The full path of the file, where GrimSpec has it on each system.
 *
 * @param computer - The computer, this one by default.
 */
export const allowedToolsFile = (
  computer: Computer = { platform: process.platform, env: process.env, home: os.homedir() },
): string => path.join(appsFolder(computer), APP_FOLDER, ALLOWED_TOOLS_FILE);

/**
 * The JSON of the file, or none where there is no file.
 *
 * @throws SyntaxError Where it is not JSON, and what the system says where it does not read.
 */
export async function readAllowed(file: string): Promise<unknown> {
  const bytes = await bytesIfThere(disk, file);
  return bytes && JSON.parse(new TextDecoder().decode(bytes));
}

/** Writes the file whole, and makes its folder where it is not there. */
export async function writeAllowed(file: string, held: unknown): Promise<void> {
  await disk.mkdir(path.dirname(file), { recursive: true });
  await writeFileWholeAsync(disk, file, JSON.stringify(held));
}
