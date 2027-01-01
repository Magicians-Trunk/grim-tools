/** The section that holds a proposal's edit, and the mark on its change when it is not a document's. */
import type { ProjectEdit } from 'scriv-tools';
import type { SectionWords } from './words.ts';

/** The section that an edit changes: an item's ID, or the name of a section of the project's own. */
export function sectionOf(edit: ProjectEdit, sections: SectionWords): string {
  switch (edit.kind) {
    case 'add-item':
    case 'set-item':
      return edit.item.id;
    case 'move-item':
    case 'remove-item':
    case 'document':
    case 'synopsis':
      return edit.item;
    case 'settings':
      return sections.settings;
    case 'styles':
      return sections.styles;
    case 'compile':
      return sections.compile;
    default:
      return sections.formats;
  }
}
