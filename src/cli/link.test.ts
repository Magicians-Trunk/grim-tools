import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { guardHost } from '@magicians/test-utils/host-guard';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { ran } from '../../test/cli-streams.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

// The command loads as this file loads, and not in the time of the first test.
await import('./link.ts');

let bin: string;
let target: string;
const running = process.argv[1];

beforeAll(() => {
  guardHost(() => undefined);
});

beforeEach(() => {
  const root = fs.mkdtempSync(path.join(DISK_FOLDER, 'grim-link-'));
  bin = path.join(root, 'bin');
  target = path.join(root, 'release', 'grim-tools.mjs');
  fs.mkdirSync(path.dirname(target));
  fs.writeFileSync(target, '#!/usr/bin/env node\n');
  process.argv[1] = target;
  vi.stubEnv('PATH', bin);
});

afterEach(() => {
  process.argv[1] = running!;
  vi.unstubAllEnvs();
});

describe('grim-tools link', () => {
  it('links the grim-tools that runs into the folder given, by the name grim-tools', async () => {
    const linked = path.join(bin, 'grim-tools');
    expect(await ran('link', '--dir', bin, '--yes')).toEqual({
      stdout: `Makes the folder ${bin}\nLinks ${linked} -> ${target}\nLinked ${linked}\n`,
      stderr: '',
      exit: EXIT.done,
    });
    expect(fs.readlinkSync(linked)).toBe(target);
  });

  it('refuses a word after link, which takes no argument, before it changes anything', async () => {
    expect(await ran('link', 'extra', '--dir', bin, '--yes')).toEqual({
      stdout: '',
      stderr:
        'grim-tools link takes no argument, so it does not take extra. Leave out that word.\n\n' +
        'Run grim-tools link --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
    expect(fs.existsSync(bin)).toBe(false);
  });
});
