import { memoryProject, openProject } from '../../test/open-project.ts';
import { PatchError } from './patch-types.ts';
import { versionMade } from './proposal-reading.ts';
import { memoryFiles, textBytes } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';

describe('the project as a proposal makes it', () => {
  it('is damaged where its files make no project', async () => {
    const { dir, files } = await memoryProject({
      items: [{ key: 'A', title: 'First', text: 'one' }],
    });
    const opened = await openProject(files, dir);
    const made = versionMade(opened, new Map([['Fixture.scrivx', textBytes('no project')]]));
    await expect(made).rejects.toThrow(PatchError);
    await expect(made).rejects.toMatchObject({ trouble: { kind: 'damaged' } });
  });

  it("is not damaged by a read of the project's own files that fails, which names its file", async () => {
    const { dir, files } = await memoryProject({
      items: [{ key: 'A', title: 'First', text: 'one' }],
    });
    const styles = `${dir}/Files/styles.xml`;
    const refused = new Error(`EACCES: permission denied, open '${styles}'`);
    const read = [...files.all()].filter(([file]) => file !== styles);
    const opened = {
      ...(await openProject(files, dir)),
      files: memoryFiles(read, [styles], { read: () => Promise.reject(refused) }),
    };
    await expect(versionMade(opened, new Map())).rejects.toBe(refused);
  });
});
