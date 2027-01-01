import { describe, expect, it } from 'vite-plus/test';
import { allowedToolsFile } from './kept-yes.ts';

describe('allowedToolsFile', () => {
  it.each([
    ['darwin', { XDG_CONFIG_HOME: '/config' }, '/people/ada/Library/Application Support'],
    ['linux', {}, '/people/ada/.config'],
    ['linux', { XDG_CONFIG_HOME: '/config' }, '/config'],
    ['win32', { APPDATA: 'C:/Data' }, 'C:/Data'],
    ['win32', {}, '/people/ada/AppData/Roaming'],
  ] as const)('is in the data folder of GrimSpec on %s, with %j', (platform, env, folder) => {
    expect(allowedToolsFile({ platform, env, home: '/people/ada' })).toBe(
      `${folder}/GrimSpec/allowed-tools.json`,
    );
  });

  it('takes no path that starts from the current folder, which a project could hold', () => {
    const env = { XDG_CONFIG_HOME: 'config' };
    expect(allowedToolsFile({ platform: 'linux', env, home: '/people/ada' })).toBe(
      '/people/ada/.config/GrimSpec/allowed-tools.json',
    );
  });
});
