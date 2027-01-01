import { createVitestConfig } from '@magicians/config/vitest';

export default createVitestConfig({
  test: {
    setupFiles: ['./test/made-up-home.ts', './test/no-machine-locks.ts'],
    // A public repository installs the built packages. A test's mock of node:fs, or of a module of
    // theirs, does not reach them there, unless Vitest takes them in as its own.
    server: {
      deps: {
        inline: [
          '@magicians/command-line',
          '@magicians/filesystem',
          '@magicians/git-repository',
          '@magicians/test-utils',
          'scriv-tools',
        ],
      },
    },
  },
});
