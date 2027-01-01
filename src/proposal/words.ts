/** The words that the calls on proposals say to a person, which the caller gives in its own language. */

/** What a row says of a change that is not to a document's text. */
export interface ChangeWords {
  /** The names of an item's details, as a row gives each one before its values. */
  title: string;
  /** Names the label of an item. */
  label: string;
  /** Names the status of an item. */
  status: string;
  /** Names the Include in Compile switch of an item. */
  includeInCompile: string;
  /** Names the section type of an item. */
  sectionType: string;
  /** Names the custom metadata of an item. */
  customMetadata: string;
  /** Names the keywords of an item. */
  keywords: string;
  /** Names the notes of an item. */
  notes: string;
  /** Names the synopsis of an item. */
  synopsis: string;
  /** The values of a detail that has none of its own. */
  noLabel: string;
  /** Stands for an item with no status. */
  noStatus: string;
  /** Stands for a switch that is on. */
  yes: string;
  /** Stands for a switch that is off. */
  no: string;
  /** Stands for a section type that comes from the place of the item. */
  byStructure: string;
  /** Stands for a detail with nothing in it. */
  none: string;
  /** The top of the binder, for an item that is in no other. */
  top: string;
  /** Says that the item has a new place. */
  moved: string;
  /** Says that the item went to the Trash. */
  movedToTrash: string;
  /** Says that the item is gone. */
  removed: string;
  /** Says that the item changed places among its neighbors, each place counted from 1. */
  reordered(given: { was: number; now: number }): string;
}

/** The names of the project's own sections, which hold the changes that are to no item. */
export interface SectionWords {
  /** Names the section of the project's styles. */
  styles: string;
  /** Names the section of the compile settings. */
  compile: string;
  /** Names the section of the project's compile formats. */
  formats: string;
  /** Names the section of the other project settings. */
  settings: string;
}

/** What the check of a proposal says that the proposal breaks. */
export interface CheckWords {
  /** Names the project as a whole, where no one item is at fault. */
  theProject: string;
  /** Why the check compiles nothing where the compile group is the binder's selection. */
  selection: string;
  /** Why the check compiles nothing where the contents filter goes by the binder's selection. */
  filterSelection: string;
  /** Gives a warning of the compile with the proposal in the project. */
  warns(given: { message: string }): string;
  /** Says that the project no longer compiles, and why. */
  stops(given: { reason: string }): string;
  /** Says that a link in the item leads to a document that is not in the project. */
  linkDocument(given: { item: string }): string;
  /** Says that a link in the item leads to a comment that the item does not hold. */
  linkComment(given: { item: string }): string;
  /** Says that a bookmark leads to a document that is not in the project. */
  bookmark(given: { whose: string }): string;
  /** Says that the item loses a placeholder. */
  placeholder(given: { item: string; placeholder: string }): string;
}

/** A file of the project in words, and whether they are of more than one thing. */
export interface FileWords {
  /** What to call the file in a sentence. */
  file: string;
  /** Whether the words take a plural verb. */
  plural: boolean;
}

/** Why a patch can't be read, or doesn't fit the project. */
export interface PatchWords {
  /** Says that the patch changes a file as binary. */
  binary: string;
  /** Says that the patch changes files outside the project. */
  outsideFiles: string;
  /** Says that the project does not read with the patch in it. */
  damaged: string;
  /** Says that the file is no patch of git. */
  notAPatch: string;
  /** Says that one path of the patch is outside the folder of the project. */
  outside(given: { path: string; folder: string }): string;
  /** Says that a file changed since the patch was made. */
  changed(given: FileWords): string;
  /** Says that a file that the patch changes is not there. */
  missing(given: FileWords): string;
  /** What a file of the project is to the person. */
  binder: string;
  /** Names the project's settings files. */
  settings: string;
  /** Names the text of a document whose title nobody knows. */
  aDocument: string;
  /** Names the notes of a document. */
  notesOf(given: { named: string }): string;
  /** Names the synopsis of a document. */
  synopsisOf(given: { named: string }): string;
}

/** Every word that the calls on proposals say. */
export interface ProposalToolWords {
  /** An item's title, as a sentence names it. */
  quoted(given: { title: string }): string;
  /** Why no proposal comes of files that changed since a look read them. */
  changedSince: string;
  /** What the row of a change says. */
  change: ChangeWords;
  /** The names of the project's own sections. */
  section: SectionWords;
  /** What the check of a proposal says. */
  check: CheckWords;
  /** Why a patch does not read or fit. */
  patch: PatchWords;
}
