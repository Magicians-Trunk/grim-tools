/**
 * What the calls on a project's proposals need: the project as its caller holds it open, and what
 * only the caller can do with it, such as to save it.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import type {
  CompileWarning,
  DocumentText,
  FormatRequest,
  KeptDocuments,
  MemoryFiles,
  Project,
  ProjectChanges,
  ProjectDocuments,
  ProjectVersion,
  ScrivenerModel,
  WrittenParagraph,
} from 'scriv-tools';
import type { GrimSpecProject } from '../grimspec/grimspec-project.ts';
import type { ProposalToolWords } from './words.ts';

/** A version of the project, such as the one that a proposal makes, with where its own files are. */
export interface KeptVersion extends ProjectVersion {
  project: GrimSpecProject;
}

/** The project as a proposal would leave it, with its files. */
export interface Merged extends KeptVersion {
  /** The files of this version of the project, in memory. */
  files: MemoryFiles;
  /** The documents as the proposal leaves them. */
  documents: KeptDocuments;
}

/** A project that its caller holds open, whose proposals the calls read, mark and apply. */
export interface OpenProject extends KeptVersion {
  /** The project's files, in memory. */
  files: MemoryFiles;
  /** The documents as read, for reading only. */
  documents: ProjectDocuments;
  /** The same documents over a copy of the files, which shares each one whose files are the same. */
  documentsOver: KeptDocuments['over'];
  /** The language of this computer, for the compile of the check. */
  language?: string | undefined;
  /** The open project that this is a copy of, for what a call keeps for later calls. */
  copyOf?: OpenProject;
  /** What the caller does for the calls. */
  proposals: ProposalTools;
}

/** What the caller does for the calls on proposals. */
export interface ProposalTools {
  /** The words of each message, in the language of the person. */
  words: ProposalToolWords;
  /** Writes a file of the project, and makes the folders that it needs. */
  writeFile(files: FileCalls, file: string, bytes: Uint8Array): Promise<void>;
  /** Removes a file of the project, if it is there. */
  removeFile(files: FileCalls, file: string): Promise<void>;
  /** Lets other work go on between two long steps of a call. It throws once nobody waits for the call. */
  pause(open: OpenProject): Promise<void>;
  /** Whether nobody waits any more for the call that runs on the project. */
  isStopped(open: OpenProject): boolean;
  /** The files of a version, read as the call reads the project's own. */
  readable(open: OpenProject, files: MemoryFiles): MemoryFiles;
  /**
   * The documents of a version, for reading only, read as the call reads the project's own. It shares
   * each one whose files are the same with the open project, so nothing reads it again.
   */
  documentsOf(open: OpenProject, files: MemoryFiles): ProjectDocuments;
  /** Another version of the project, open for a call that only reads. */
  versionOpen(open: OpenProject, version: Merged): OpenProject;
  /** Where a save looks for the images that the text links to outside the project. */
  linkedImages(open: OpenProject): Pick<ProjectChanges, 'imageSource'>;
  /** What the project compiles to now. None where it has no format to compile with. */
  compileRequest(project: Project): Promise<FormatRequest | undefined>;
  /** A model with the files outside the project that its text names. `warnings` takes why one has none. */
  withOutsideFiles(
    model: ScrivenerModel,
    open: OpenProject,
    warnings: CompileWarning[],
  ): ScrivenerModel;
  /** What to say of the warnings of a compile of a version. */
  warned(
    warnings: CompileWarning[],
    version: ProjectVersion,
    open: OpenProject,
  ): Promise<CompileWarning[]>;
  /** Saves a changed copy of the project, which the open project then holds. */
  save(open: OpenProject, changed: Project, changes: ProjectChanges): Promise<void>;
  /** Saves a document's paragraphs. */
  saveParagraphs(open: OpenProject, id: string, paragraphs: WrittenParagraph[]): Promise<void>;
  /** A document's text with its paragraphs as given, which it saves nowhere. */
  textWith(open: OpenProject, id: string, paragraphs: WrittenParagraph[]): Promise<DocumentText>;
  /** A document's paragraphs, as a person edits them. */
  paragraphsOf(project: Project, document: DocumentText): WrittenParagraph[];
}

/** The open project that a call keeps what it makes for: the one that a copy is of, or the project. */
export const keptFor = <
  Open extends {
    /** The open project that this is a copy of. None for one that is no copy. */
    copyOf?: Open;
  },
>(
  open: Open,
): Open => open.copyOf ?? open;
