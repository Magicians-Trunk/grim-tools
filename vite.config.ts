import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';
import type { OxlintConfig } from 'vite-plus/lint';
import { buildFromEmptyDist, checkTasks } from '@magicians/config/check-tasks';
import { fmt } from '@magicians/config/format';
import { LIVE_CHECK_FILES, TEST_FILES, lint } from '@magicians/config/lint';
import { releasePack } from '@magicians/config/release';
import { characterNamesPlugin } from 'scriv-tools/character-names-plugin';
import { numberWordsPlugin } from 'scriv-tools/number-words-plugin';
import { zoneNamesPlugin } from 'scriv-tools/zone-names-plugin';
import { COMPARED_PRODUCTS } from './src/cli/compared-products.ts';

/** What every package's lint refuses to import, which an override's own options would replace. */
const [, baseImports] = lint.rules['no-restricted-imports'];

/** What this package refuses to import in every file, a test too: GrimSpec uses grim-tools, and never the reverse. */
const boundaryImports = {
  paths: baseImports.paths,
  patterns: [
    ...baseImports.patterns,
    {
      group: ['@*/grimspec', '@*/grimspec/**', '**/@*/grimspec/**'],
      message: 'GrimSpec uses grim-tools, and grim-tools never uses GrimSpec.',
    },
  ],
};

/** The files that run on Node alone, which the library's entry for a browser never imports. */
const NODE_FILES = [
  'src/cli.ts',
  'src/cli/**',
  'src/run/machine-tools.ts',
  'src/proposal/project-commit.ts',
];

/** Keeps Node out of the library's entry, which GrimSpec's browser build loads. A type loads nothing. */
const browserRule = {
  files: ['src/**/*.ts'],
  excludeFiles: [...TEST_FILES, ...LIVE_CHECK_FILES, ...NODE_FILES],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        paths: boundaryImports.paths,
        patterns: [
          ...boundaryImports.patterns,
          {
            group: ['node:*', 'node:*/**', '@magicians/git-repository/signing'],
            allowTypeImports: true,
            message: 'The library runs in a browser too, which has no Node.',
          },
          {
            group: ['**/project-commit.ts', '**/machine-tools.ts', '**/cli.ts', '**/cli/**'],
            message: 'This file runs on Node alone, and the library runs in a browser too.',
          },
        ],
      },
    ],
  },
} satisfies NonNullable<OxlintConfig['overrides']>[number];

/** This package's checks, as Vite Tasks cached on what they read, and its lint and format rules. */
export default defineConfig({
  lint: {
    ...lint,
    rules: { ...lint.rules, 'no-restricted-imports': ['error', boundaryImports] },
    overrides: [
      ...lint.overrides,
      browserRule,
      // The help and output of the command line say what a command does, and never compare it
      // with Scrivener or VS Code.
      {
        files: ['src/cli/**/*.ts'],
        excludeFiles: [...TEST_FILES, ...LIVE_CHECK_FILES],
        rules: { 'magicians/no-product-comparisons': ['error', COMPARED_PRODUCTS] },
      },
    ],
  },
  fmt,
  // The release's self-contained command line: `src/cli.ts` with every dependency bundled in, so it
  // runs on Node alone. `scripts/release.ts` builds it into the release folder it is given.
  pack: {
    ...releasePack('grim-tools'),
    // Unicode's character names, number words and names of time zones, which scriv-tools' compile reads, go into the bundle as text.
    plugins: [characterNamesPlugin(), numberWordsPlugin(), zoneNamesPlugin()],
    // Beside the command line goes the licence of Unicode's character names, number words and names
    // of time zones, which it holds.
    copy: (config) => [
      {
        from: fileURLToPath(import.meta.resolve('scriv-tools/LICENSE-UNICODE')),
        to: config.outDir,
      },
    ],
  },
  run: {
    tasks: {
      ...checkTasks(import.meta.dirname, {
        typecheck: 'tsc -p .',
        test: {},
        lint: 'vp lint',
      }),
      build: buildFromEmptyDist('tsc -p tsconfig.build.json'),
    },
  },
});
