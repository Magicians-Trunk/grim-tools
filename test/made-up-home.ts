/**
 * Gives each test file a home folder on the disk in memory, so that no test reads or writes the yes to
 * the tools of a project that the person at this computer gave.
 */
import * as path from 'node:path';
import { DISK_FOLDER } from './memory-node-fs.ts';

process.env.HOME = path.join(DISK_FOLDER, 'home');
process.env.XDG_CONFIG_HOME = '';
process.env.APPDATA = '';
