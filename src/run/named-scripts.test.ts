import { fileSystemOf } from '@magicians/filesystem/memory';
import { memoryFs } from '@magicians/test-utils/memory-fs';
import { describe, expect, it } from 'vite-plus/test';
import { refuseLinkedScripts } from './named-scripts.ts';

const NODES = [{ settings: { arguments: ['<$grimspecfolder>/scripts/4EF6'] } }];
const FOLDER = '/clone/p.grimspec/scripts';

describe('a run whose nodes take the .grimspec', () => {
  it('goes on with no scripts folder, or one of files, and stops at a link in it', async () => {
    const disk = memoryFs();
    const files = fileSystemOf(disk.syncCalls).promises;
    const refused = () => refuseLinkedScripts(NODES, '/clone/p.grimspec', files);
    disk.mkdir('/clone/p.grimspec');
    await expect(refused()).resolves.toBeUndefined();
    disk.mkdir(FOLDER);
    disk.write(`${FOLDER}/4EF6`, 'echo');
    await expect(refused()).resolves.toBeUndefined();
    disk.link('/clone/run.sh', `${FOLDER}/4EF7`);
    await expect(refused()).rejects.toThrow(`because ${FOLDER}/4EF7 is a link.`);
  });
});
