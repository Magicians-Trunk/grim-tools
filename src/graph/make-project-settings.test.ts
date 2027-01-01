import { describe, expect, it } from 'vite-plus/test';
import { makeProjectSettings } from './make-project-settings.ts';

const PROJECT = '/books/Made.scriv';

/** What is wrong with these settings, a sentence for each fault. */
const faultsOf = (settings: Record<string, unknown>) =>
  makeProjectSettings.safeParse(settings).error?.issues.map(({ message }) => message);

describe("a Make Project node's settings", () => {
  it('need only the project, and take the files in again where it is there', () => {
    expect(makeProjectSettings.parse({ project: PROJECT })).toEqual({
      inputs: [],
      project: PROJECT,
      whenThere: 'ingest',
      ingest: { rules: {} },
      stopOnFailure: true,
    });
  });

  it.each(['Made.scriv', '/books/Made'])('refuse the project %s', (project) => {
    expect(faultsOf({ project })).toContain(
      'Give the full path of the project, with .scriv or .grimspec at its end.',
    );
  });

  it.each(['Pages.scrivtemplate', '/books/Pages.scriv'])('refuse the template %s', (template) => {
    expect(faultsOf({ project: PROJECT, template })).toContain(
      'Give the full path of the template, with .scrivtemplate at its end.',
    );
  });

  it.each([
    ['a folder, which the inputs give', { folder: 'docs' }],
    ['a destination, since a new project has new item IDs', { destination: 'PART' }],
  ])('refuse %s', (_what, given) => {
    expect(faultsOf({ project: PROJECT, ingest: { rules: {}, ...given } })).toHaveLength(1);
  });
});
