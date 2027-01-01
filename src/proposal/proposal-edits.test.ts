import { memoryProject, openProject } from '../../test/open-project.ts';
import { sectionOf } from './proposal-edits.ts';
import { flatten, listFormats } from 'scriv-tools';
import type { ProjectEdit } from 'scriv-tools';
import { describe, expect, it } from 'vite-plus/test';

describe('the section an edit is shown in', () => {
  it("is the item's for an edit to an item, and the project's own section for the rest", async () => {
    const { dir, files } = await memoryProject({ items: [{ title: 'First', text: 'one words' }] });
    const { project, proposals } = await openProject(files, dir);
    const sections = proposals.words.section;
    const item = flatten(project.binder)[0]!;
    const format = (await listFormats(project))[0]!;
    const edits: [ProjectEdit, string][] = [
      [{ kind: 'add-item', item, parent: undefined, index: 0 }, item.id],
      [{ kind: 'set-item', item, was: item }, item.id],
      [{ kind: 'move-item', item: 'B', parent: undefined, index: 0 }, 'B'],
      [{ kind: 'remove-item', item: 'B' }, 'B'],
      [{ kind: 'document', item: 'B', part: 'notes', edits: [] }, 'B'],
      [{ kind: 'synopsis', item: 'B', text: '' }, 'B'],
      [{ kind: 'settings', settings: project, was: project }, sections.settings],
      [{ kind: 'styles', styles: [] }, sections.styles],
      [{ kind: 'compile', settings: project.compileSettings! }, sections.compile],
      [{ kind: 'format', format }, sections.formats],
      [{ kind: 'remove-format', format }, sections.formats],
    ];
    expect(edits.map(([edit]) => sectionOf(edit, sections))).toEqual(
      edits.map(([, section]) => section),
    );
  });
});
